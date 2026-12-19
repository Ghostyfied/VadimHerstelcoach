import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, onTestFinished } from 'vitest';
import { tokenHash } from '../src/access/tokens.ts';
import { buildApp } from '../src/app.ts';
import { createAttemptStore } from '../src/db/attempts.ts';
import type { Database } from '../src/db/database.ts';
import { createIdentity } from '../src/db/identity.ts';
import type { HandlerSettings } from '../src/http/routes.ts';
import type { VideoParts } from '../src/library/exercises.routes.ts';
import { type EmailRequest, fileMailer, type Mailer } from '../src/mail/mailer.ts';
import type { TestClock } from './clock.ts';
import {
  heldDatabase,
  ownerRow,
  ownerRows,
  untilALockIsAwaited,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from './databases.ts';
import { fromOwnApp, testDependencies, testSettings } from './dependencies.ts';
import type { Account, Organisation } from './factories.ts';
import { captureLog, type LogCapture } from './log-capture.ts';
import { errorCodeOf } from './responses.ts';
import { signInAs } from './sign-in.ts';

const invitationLink = new RegExp(
  `^${testSettings.publicBaseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/invitation#([A-Za-z0-9_-]{43})$`,
);

/** The token an invitation link carries; empty for anything that is not one. */
export const tokenOf = (link: string | undefined): string =>
  invitationLink.exec(link ?? '')?.[1] ?? '';

/** Whether the invitation whose token `link` carries is stored and committed: the owner role sees it. */
async function isCommitted(link: string): Promise<boolean> {
  const { rows } = await workerOwnerPool().query(
    'select id from invitations where token_hash = $1',
    [tokenHash(tokenOf(link))],
  );
  return rows.length === 1;
}

/** An email the app asked to send, and whether its invitation had been committed at that moment. */
export type Sent = EmailRequest & { readonly committed: boolean };

/**
 * The server's app for a test of routes that send an invitation: on this worker's database — or on
 * `db` — with the real identity lookups and attempt store, a real queue, and a mailer that records
 * each request and whether its invitation was committed when the request was made. The `Mailer`
 * contract (`apps/api/src/mail/mailer.ts`): `send` answers whether the email was handed on and
 * never throws. `working` hands it to the file mailer, whose outbox holds the email as built;
 * `failing` answers false and hands it to nothing — no source, implementation-derived from that
 * contract. The public base address of `config` is the one of `testSettings`: `tokenOf` reads
 * links made from it. The outbox is removed when the test that asked for the app has finished.
 * With `videoParts`, the library's routes use the parts it gives; a part not given stays one that
 * fails when called.
 */
export async function appWithRecordingMailer(
  clock: TestClock,
  {
    config = testSettings,
    mail = 'working',
    db = workerDatabase(),
    videoParts,
  }: {
    readonly config?: HandlerSettings;
    readonly mail?: 'working' | 'failing';
    readonly db?: Database;
    readonly videoParts?: Partial<VideoParts>;
  } = {},
) {
  const capture = captureLog();
  const outbox = await mkdtemp(join(tmpdir(), 'route-tests-'));
  onTestFinished(() => rm(outbox, { recursive: true, force: true }));
  const file = fileMailer(outbox, capture.log);
  const sent: Sent[] = [];
  const mailer: Mailer = {
    async send(request) {
      sent.push({ ...request, committed: await isCommitted(request.link) });
      return mail === 'working' ? file.send(request) : false;
    },
  };
  const given = testDependencies({
    config,
    db,
    log: capture.log,
    clock,
    identity: createIdentity(workerAppPool()),
    attempts: createAttemptStore(workerAppPool()),
    mailer,
  });
  const deps = { ...given, videoParts: { ...given.videoParts, ...videoParts } };
  const { app } = buildApp(deps);
  return {
    capture,
    deps,
    outbox,
    sent,
    /**
     * A request to the app. A POST and a PUT carry a body: one that is a text is sent as it is, any
     * other as JSON. A GET and a DELETE carry none.
     */
    call: (
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      path: string,
      cookie?: string,
      body: unknown = {},
    ) =>
      app.request(path, {
        method,
        headers: {
          ...(method === 'GET' ? {} : fromOwnApp),
          ...(cookie === undefined ? {} : { Cookie: cookie }),
        },
        ...(method === 'POST' || method === 'PUT'
          ? { body: typeof body === 'string' ? body : JSON.stringify(body) }
          : {}),
      }),
  };
}

/** A request to an app `appWithRecordingMailer` made. */
export type Call = Awaited<ReturnType<typeof appWithRecordingMailer>>['call'];

/**
 * Sends `first` through an app whose transaction is held once its work has run, then `second`
 * through an app of its own; once `second` waits for a lock — or has settled, which the test's
 * `waited` then shows — commits `first`, and answers both responses.
 */
export async function oneThenTheOther(
  clock: TestClock,
  first: (call: Call) => ReturnType<Call>,
  second: (call: Call) => ReturnType<Call>,
) {
  const held = heldDatabase();
  const holding = await appWithRecordingMailer(clock, { db: held.db });
  const plain = await appWithRecordingMailer(clock);
  const firstAnswer = Promise.resolve(first(holding.call));
  // A send that fails is reported where it is awaited below, not as an unhandled rejection.
  firstAnswer.catch(() => {});
  await held.reached;
  let settled = false;
  const secondAnswer = Promise.resolve(second(plain.call)).finally(() => {
    settled = true;
  });
  secondAnswer.catch(() => {});
  await untilALockIsAwaited(() => settled);
  const waited = !settled;
  held.release();
  return { first: await firstAnswer, second: await secondAnswer, waited };
}

/**
 * Every row of an organisation that a route about accounts, teams, the exercise library, schemas,
 * trainings, trajectories, "handled" marks or inactivity days could change, and the organisation's
 * own row, which holds the practice's inactivity days, as the owner role sees them.
 */
export async function stateOf(organisation: { readonly id: string }) {
  return {
    organisation: await ownerRow('organisations', organisation.id),
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    password_resets: await ownerRows('password_resets', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
    team_memberships: await ownerRows('team_memberships', organisation),
    audit_log: await ownerRows('audit_log', organisation),
    exercises: await ownerRows('exercises', organisation),
    exercise_favourites: await ownerRows('exercise_favourites', organisation),
    schema_versions: await ownerRows('schema_versions', organisation),
    trainings: await ownerRows('trainings', organisation),
    training_lines: await ownerRows('training_lines', organisation),
    training_sets: await ownerRows('training_sets', organisation),
    client_updates_seen: await ownerRows('client_updates_seen', organisation),
    trajectories: await ownerRows('trajectories', organisation),
    trajectory_changes: await ownerRows('trajectory_changes', organisation),
    handled_marks: await ownerRows('handled_marks', organisation),
    client_inactivity_days: await ownerRows('client_inactivity_days', organisation),
  };
}

/** Both organisations' rows, for a comparison before and after. */
export async function bothOf(first: Organisation, second: Organisation) {
  return { first: await stateOf(first), second: await stateOf(second) };
}

/** The lines the app logged beside the request log's own, which every request writes. */
export const linesBesideRequests = ({ capture }: { readonly capture: LogCapture }) =>
  capture.entries.filter((entry) => !('durationMs' in entry));

/** That the response is a refusal with this status and this error code. */
export async function expectRefused(
  response: Response,
  status: number,
  code: string,
): Promise<void> {
  expect(response.status).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
}

/** Each caller of an owner-only route who is not the owner, with the refusal they are answered. */
export const notOwners = [
  ['a practitioner without the owner mark, their last code fresh', 403, 'not_allowed'],
  ['a client', 403, 'not_allowed'],
  ['nobody signed in', 401, 'not_signed_in'],
] as const;

/**
 * Each caller a practitioner route refuses whatever it is asked, with the refusal they are answered:
 * kind C's callers 10, and the two pending kinds of session, which no practitioner route takes.
 */
export const notPractitioners = [
  ['a client', 403, 'not_allowed'],
  ['nobody signed in', 401, 'not_signed_in'],
  ['a practitioner with a second-step session', 401, 'not_signed_in'],
  ['a practitioner with a setup session', 401, 'not_signed_in'],
] as const;

/**
 * Each caller a route of the client's own action (kind E) refuses, about a client, with the
 * refusal they are answered: every practitioner of the organisation — on the client's team or not,
 * the owner included — and nobody signed in.
 */
export const notClients = [
  ["a practitioner on the client's team", 403, 'not_allowed'],
  ["a practitioner not on the client's team", 403, 'not_allowed'],
  ["the owner, on the client's team, their last code fresh", 403, 'not_allowed'],
  ['nobody signed in', 401, 'not_signed_in'],
] as const;

/**
 * The cookie of a caller of `notClients` about `client`: someone new, signed in to the client's
 * organisation with a full session, their last code entered at the clock's time; none for nobody.
 */
export async function cookieOfNotClient(
  who: (typeof notClients)[number][0],
  client: Pick<Account, 'id' | 'organisationId'>,
  clock: TestClock,
): Promise<string | undefined> {
  const organisation = { id: client.organisationId };
  const options = { clock, secondStepAt: clock.now() };
  switch (who) {
    case 'nobody signed in':
      return undefined;
    case "a practitioner on the client's team":
      return (await signInAs(organisation, 'practitioner', { ...options, memberOf: client }))
        .cookie;
    case "a practitioner not on the client's team":
      return (await signInAs(organisation, 'practitioner', options)).cookie;
    case "the owner, on the client's team, their last code fresh":
      return (await signInAs(organisation, 'owner', { ...options, memberOf: client })).cookie;
  }
}

/** A new account of `organisation` signed in with a session of `kind`, pending its second step or its setup. */
export async function pendingCookie(
  organisation: Organisation,
  kind: 'second_step' | 'setup',
  clock: TestClock,
): Promise<string> {
  return (await signInAs(organisation, 'practitioner', { clock, kind })).cookie;
}

/**
 * The cookie of a caller of `notOwners` or `notPractitioners`: someone new, signed in to
 * `organisation` — with a full session, their last code entered at the clock's time, unless the
 * caller's session is a pending one; none for nobody.
 */
export async function cookieOf(
  who: (typeof notOwners)[number][0] | (typeof notPractitioners)[number][0],
  organisation: Organisation,
  clock: TestClock,
): Promise<string | undefined> {
  switch (who) {
    case 'nobody signed in':
      return undefined;
    case 'a practitioner with a second-step session':
      return pendingCookie(organisation, 'second_step', clock);
    case 'a practitioner with a setup session':
      return pendingCookie(organisation, 'setup', clock);
    default: {
      const person = who === 'a client' ? 'client' : 'practitioner';
      return (await signInAs(organisation, person, { clock, secondStepAt: clock.now() })).cookie;
    }
  }
}

/**
 * Fails every test of the calling file after which the audit log holds an entry, in either
 * organisation or any other: for the tests of routes that write none. The tables are emptied before
 * each test, so what the log holds after one is what that test's requests wrote.
 */
export function expectNoAuditEntryAfterEachTest(): void {
  afterEach(async () => {
    const { rows } = await workerOwnerPool().query<{ entries: number }>(
      'select count(*)::int as entries from audit_log',
    );
    expect(rows[0]?.entries, 'entries in the audit log after the test').toBe(0);
  });
}
