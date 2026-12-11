import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { type Actor, isActor, makeActor } from '../access/actor.ts';
import { isUsable } from '../access/session.rules.ts';
import { isTokenText, tokenHash } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import type { Identity, SessionLookup } from '../db/identity.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';
import { NotSignedInError } from '../errors.ts';
import type { AppEnv } from './routes.ts';

type PendingKind = 'second_step' | 'setup';

/**
 * A usable second-step or setup session: what its route needs to go on, with the account and its
 * organisation in the shape `createSession` takes as its holder. Never the token or a hash.
 */
export type PendingSession = {
  readonly organisation: OrganisationRef;
  readonly account: { readonly id: string; readonly email: string };
  readonly session: { readonly id: string; readonly kind: PendingKind; readonly expiresAt: Date };
};

/** What resolution made of the request's cookie: nothing, a signed-in person, or a pending session. */
export type ResolvedSession = Actor | PendingSession | null;

// Written and read with Hono's `host` prefix: `__Host-session`, Secure, Path=/ and no Domain.
const cookieName = 'session';
const cookieOptions = { prefix: 'host', httpOnly: true, sameSite: 'Lax' } as const;

const notSignedInMessage = 'This route needs a session of another kind.';

/**
 * Sets the session cookie for `session`, to last its remaining life by the clock in whole seconds,
 * rounded down so that the cookie never outlives the session; 0 when nothing is left.
 */
export function setSessionCookie(
  c: Context,
  session: { readonly token: string; readonly expiresAt: Date },
  clock: Clock,
): void {
  const seconds = Math.floor((session.expiresAt.getTime() - clock.now().getTime()) / 1000);
  // An expiry that is no time gives NaN, and a cookie without Max-Age would last until the
  // browser closes: it gets 0 too.
  const maxAge = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  setCookie(c, cookieName, session.token, { ...cookieOptions, maxAge });
}

/** Sends the session cookie empty with Max-Age=0, under the same name and attributes. */
export function clearSessionCookie(c: Context): void {
  deleteCookie(c, cookieName, cookieOptions);
}

function actorFromSession({ organisation, session, account }: SessionLookup): Actor {
  return makeActor({
    organisation,
    account: {
      id: account.id,
      role: account.role,
      isOwner: account.isOwner,
      name: account.name,
      language: account.language,
    },
    session: { id: session.id, secondStepAt: session.secondStepAt },
  });
}

function pendingFromSession(
  { organisation, session, account }: SessionLookup,
  kind: PendingKind,
): PendingSession {
  return {
    organisation,
    account: { id: account.id, email: account.email },
    session: { id: session.id, kind, expiresAt: session.expiresAt },
  };
}

async function resolve(
  token: string | undefined,
  identity: Identity,
  clock: Clock,
): Promise<ResolvedSession> {
  // A value that is not a token's shape is not looked up, nor hashed.
  if (token === undefined || !isTokenText(token)) {
    return null;
  }
  const found = await identity.sessionByTokenHash(tokenHash(token));
  if (found === null || !isUsable(found.session, found.account, clock.now())) {
    return null;
  }
  const { kind } = found.session;
  if (kind === 'full') {
    return actorFromSession(found);
  }
  return kind === 'second_step' || kind === 'setup' ? pendingFromSession(found, kind) : null;
}

/**
 * Resolves the session the request's cookie names, for the gate of the route: a usable full
 * session as an `Actor`, a usable second-step or setup session as a `PendingSession`, and
 * anything else — no cookie, a value of another shape, a session that is unknown, ended or
 * expired, or an account that is not active — as none. A failure of the lookup is thrown, so the
 * request is answered as an unexpected error and never as signed in. No cookie is cleared here.
 */
export function sessionResolution(identity: Identity, clock: Clock): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set(
      'session',
      await resolve(getCookie(c, cookieName, cookieOptions.prefix), identity, clock),
    );
    await next();
  };
}

/** The gate of a full route: the request's `Actor`, or `not_signed_in`. */
export function fullSession(c: Context<AppEnv>): Actor {
  const session = c.get('session');
  if (!isActor(session)) {
    throw new NotSignedInError(notSignedInMessage);
  }
  return session;
}

/** The gate of a second-step or a setup route: the request's pending session of that kind. */
export function pendingSession(c: Context<AppEnv>, kind: PendingKind): PendingSession {
  const session = c.get('session');
  if (!session || isActor(session) || session.session.kind !== kind) {
    throw new NotSignedInError(notSignedInMessage);
  }
  return session;
}

/** The gate of a route for any session: the request's `Actor` or pending session. */
export function anySession(c: Context<AppEnv>): Actor | PendingSession {
  const session = c.get('session');
  if (isActor(session)) {
    return session;
  }
  if (!session || (session.session.kind !== 'second_step' && session.session.kind !== 'setup')) {
    throw new NotSignedInError(notSignedInMessage);
  }
  return session;
}
