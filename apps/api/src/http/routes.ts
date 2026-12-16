import type { Context } from 'hono';
import type { Actor } from '../access/actor.ts';
import { authorise, type OwnerChangeScope, type OwnerScope } from '../access/authorise.ts';
import type { Background } from '../background.ts';
import type { Clock } from '../clock.ts';
import type { Config } from '../config.ts';
import type { AttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import type { Identity } from '../db/identity.ts';
import type { Log } from '../log.ts';
import type { Mailer } from '../mail/mailer.ts';
import { acceptsContentType, isMediaType, isMediaTypePrefix } from './cross-site-check.ts';
import type { PendingSession, ResolvedSession } from './session.ts';

export type AppEnv = { Variables: { requestId: string; session: ResolvedSession } };

const changeMethods = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** The methods an owner change may be registered for: every one but GET. */
export type ChangeMethod = (typeof changeMethods)[number];

export type HttpMethod = 'GET' | ChangeMethod;

/** An owner-only route, for reading (`read`) or for a change that needs a fresh code (`change`). */
export type OwnerMark = 'read' | 'change';

/**
 * The session a route accepts: none needed (`public`), a full one (`full`), only a second-step
 * or only a setup session (`secondStep`, `setup`), or any of the three (`anySession`).
 */
export type RouteKind = 'public' | 'full' | 'secondStep' | 'setup' | 'anySession';

/**
 * The settings a handler is given: what a rule or a link needs. Not the database's address or
 * the mail server's password, which only `server.ts` uses.
 */
export type HandlerSettings = Pick<
  Config,
  'appEnv' | 'publicBaseUrl' | 'secondStepKey' | 'addressHashKey'
>;

/**
 * What a public handler is given: made once, in `server.ts`, and passed through `buildApp`. The
 * handlers of the other kinds are given a part of it.
 */
export type RouteDependencies = {
  readonly db: Database;
  readonly identity: Identity;
  readonly attempts: AttemptStore;
  readonly clock: Clock;
  readonly mailer: Mailer;
  readonly background: Background;
  readonly config: HandlerSettings;
  readonly log: Log;
};

/**
 * What a handler of a second-step or setup route is given: no identity lookups, which only the
 * routes before sign-in need; the attempt store stays, for the codes those routes count.
 */
export type PendingDependencies = Omit<RouteDependencies, 'identity'>;

/** What a handler of a full or any-session route is given: no identity lookups, no attempt store. */
export type SignedInDependencies = Omit<RouteDependencies, 'identity' | 'attempts'>;

/**
 * What a stream route takes in place of a JSON body of at most 100 kilobytes: a body of a content
 * type whose media type starts with `prefix` or is one of `exact`, of at most `maxBytes`, which
 * the handler counts as it reads.
 */
export type StreamBody = {
  readonly contentTypes: { readonly prefix: string; readonly exact: readonly string[] };
  readonly maxBytes: number;
};

type Answer = Response | Promise<Response>;

export type RouteHandler = (c: Context<AppEnv>, deps: RouteDependencies) => Answer;
export type FullHandler = (c: Context<AppEnv>, deps: SignedInDependencies, actor: Actor) => Answer;
export type PendingHandler = (
  c: Context<AppEnv>,
  deps: PendingDependencies,
  pending: PendingSession,
) => Answer;
export type OwnerReadHandler = (
  c: Context<AppEnv>,
  deps: SignedInDependencies,
  actor: Actor,
  owner: OwnerScope,
) => Answer;
export type OwnerChangeHandler = (
  c: Context<AppEnv>,
  deps: SignedInDependencies,
  actor: Actor,
  owner: OwnerChangeScope,
) => Answer;
export type AnySessionHandler = (
  c: Context<AppEnv>,
  deps: SignedInDependencies,
  session: Actor | PendingSession,
) => Answer;

type Route<Kind extends RouteKind, Handler> = {
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly kind: Kind;
  readonly handler: Handler;
};

export type RouteDefinition =
  | Route<'public', RouteHandler>
  | Route<'full', FullHandler>
  | (Route<'full', FullHandler> & { readonly owner: OwnerMark })
  | (Route<'full', FullHandler> & { readonly streamBody: StreamBody })
  | Route<'secondStep' | 'setup', PendingHandler>
  | Route<'anySession', AnySessionHandler>;

/**
 * A route as `createApp` registered it, with its full path under `/api`; an owner route marked, a
 * stream route with its stream body.
 */
export type RegisteredRoute = {
  readonly method: HttpMethod;
  readonly path: string;
  readonly kind: RouteKind;
  readonly owner?: OwnerMark;
  readonly streamBody?: StreamBody;
};

type Path = `/${string}`;

export type RouteSet = {
  readonly routes: readonly RouteDefinition[];
  public(method: HttpMethod, path: Path, handler: RouteHandler): RouteSet;
  full(method: HttpMethod, path: Path, handler: FullHandler): RouteSet;
  secondStep(method: HttpMethod, path: Path, handler: PendingHandler): RouteSet;
  setup(method: HttpMethod, path: Path, handler: PendingHandler): RouteSet;
  anySession(method: HttpMethod, path: Path, handler: AnySessionHandler): RouteSet;
  ownerRead(method: 'GET', path: Path, handler: OwnerReadHandler): RouteSet;
  ownerChange(method: ChangeMethod, path: Path, handler: OwnerChangeHandler): RouteSet;
  fullStream(
    method: ChangeMethod,
    path: Path,
    handler: FullHandler,
    streamBody: StreamBody,
  ): RouteSet;
};

// The content types a form on another site can send without the browser asking first.
const formContentTypes = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

/**
 * The stream body of a stream route, checked and copied, the copy frozen: a caller that changed
 * the object it passed would otherwise change what the route accepts. Throws, and so refuses the
 * route, unless the route is of a full session and of a method the cross-site request check holds
 * — POST, PUT, PATCH or DELETE — and its stream body declares a prefix that is a whole lower-case
 * type and its slash, exact values that are each a whole lower-case `type/subtype`, and no content
 * type a form can send. `fullStream` and `createApp` both call it: a route set built by hand is
 * held to the same rules.
 */
export function checkedStreamBody(
  method: string,
  kind: string,
  { contentTypes: { prefix, exact }, maxBytes }: StreamBody,
): StreamBody {
  if (kind !== 'full') {
    throw new Error('A stream route is a route of a full session.');
  }
  if (!(changeMethods as readonly string[]).includes(method)) {
    throw new Error('A stream route is registered for POST, PUT, PATCH or DELETE only.');
  }
  // Each value read once, into the copy, and the copy checked: what was checked is what is kept.
  const copy: StreamBody = Object.freeze({
    contentTypes: Object.freeze({
      prefix,
      exact: Object.freeze(Array.isArray(exact) ? [...exact] : []),
    }),
    maxBytes,
  });
  if (!isMediaTypePrefix(copy.contentTypes.prefix)) {
    throw new Error('A stream route declares its prefix as a lower-case type and a slash.');
  }
  if (!Array.isArray(exact) || !copy.contentTypes.exact.every(isMediaType)) {
    throw new Error(
      'A stream route declares each exact content type as a lower-case type/subtype.',
    );
  }
  if (formContentTypes.some((type) => acceptsContentType(copy.contentTypes, type))) {
    throw new Error('A stream route accepts no content type a form can send.');
  }
  return copy;
}

/**
 * A set of routes, each recorded with the kind of session it accepts. `createApp` mounts the set
 * under `/api`; a route reaches the app no other way, and a route that is not public is answered
 * `not_signed_in` before its handler runs unless the request's session is of its kind.
 *
 * A GET route changes nothing: the cross-site request check lets GET and HEAD through and holds
 * every other method to its rule, so a GET that changed something could be called from any site.
 *
 * An owner route is a route of a full session whose handler runs only for the owner, and is handed
 * the owner's scope beside the actor: `ownerRead` registers a GET behind `authorise.owner`, and
 * `ownerChange` any other method behind `authorise.ownerChange`, which also asks for a fresh code.
 * Either refuses, when it is registered, a method it does not take.
 *
 * A stream route (`fullStream`) is a route of a full session whose body is not held to the
 * 100-kilobyte limit nor to the JSON content type, but to the content types of its stream body;
 * its handler receives the body unread. It is refused, when it is registered, for GET, which the
 * cross-site request check does not hold, for content types of the wrong shape and for content
 * types a form can send; the set keeps a frozen copy of its stream body (`checkedStreamBody`).
 */
export function defineRoutes(): RouteSet {
  const routes: RouteDefinition[] = [];
  const set: RouteSet = {
    routes,
    public(method, path, handler) {
      routes.push({ method, path, kind: 'public', handler });
      return set;
    },
    full(method, path, handler) {
      routes.push({ method, path, kind: 'full', handler });
      return set;
    },
    secondStep(method, path, handler) {
      routes.push({ method, path, kind: 'secondStep', handler });
      return set;
    },
    setup(method, path, handler) {
      routes.push({ method, path, kind: 'setup', handler });
      return set;
    },
    anySession(method, path, handler) {
      routes.push({ method, path, kind: 'anySession', handler });
      return set;
    },
    ownerRead(method, path, handler) {
      if (method !== 'GET') {
        throw new Error('An owner read is registered for GET only.');
      }
      routes.push({
        method,
        path,
        kind: 'full',
        owner: 'read',
        handler: (c, deps, actor) => handler(c, deps, actor, authorise.owner(actor)),
      });
      return set;
    },
    ownerChange(method, path, handler) {
      if (!changeMethods.includes(method)) {
        throw new Error('An owner change is registered for POST, PUT, PATCH or DELETE only.');
      }
      routes.push({
        method,
        path,
        kind: 'full',
        owner: 'change',
        handler: (c, deps, actor) =>
          handler(c, deps, actor, authorise.ownerChange(actor, deps.clock)),
      });
      return set;
    },
    fullStream(method, path, handler, streamBody) {
      const checked = checkedStreamBody(method, 'full', streamBody);
      routes.push({ method, path, kind: 'full', streamBody: checked, handler });
      return set;
    },
  };
  return set;
}
