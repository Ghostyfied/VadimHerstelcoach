import {
  errorEnvelopeSchema,
  invitationAcceptResponseSchema,
  invitationInspectResponseSchema,
  setupLinkOpenResponseSchema,
} from '@herstelcoach/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  attemptsFor,
  closeImpatientAttemptStores,
  impatientAttemptStore,
} from '../../test-support/attempts.ts';
import { testClock } from '../../test-support/clock.ts';
import {
  failingLastDatabase,
  ownerRows,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import {
  type AccountOptions,
  makeAccount,
  makeInvitation,
  makeSecondStepLink,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { cookieTokenOf, errorCodeOf } from '../../test-support/responses.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { createIdentity, type Identity } from '../db/identity.ts';
import type { HandlerSettings, RouteDependencies } from '../http/routes.ts';
import { addressHash } from './hashing.ts';
import { verify } from './passwords.ts';

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:30:00.000Z');
const inAnHour = new Date('2026-12-11T10:00:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const password = 'paars-konijn-zingt-41';
const ninetyDaysInSeconds = 90 * 24 * 60 * 60;
const thirtyMinutesInSeconds = 30 * 60;

afterEach(closeImpatientAttemptStores);

type Parts = Partial<Pick<RouteDependencies, 'db' | 'identity' | 'attempts'>>;

/**
 * The app on this worker's database, with real identity lookups and a real attempt store unless
 * the test names its own parts, and the routes of this file.
 */
function build(parts: Parts = {}) {
  const capture = captureLog();
  const clock = testClock(moment);
  const { app } = buildApp(
    testDependencies({
      config,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      attempts: createAttemptStore(workerAppPool()),
      clock,
      log: capture.log,
      ...parts,
    }),
  );
  const post =
    (path: string) =>
    (body: unknown, headers: Record<string, string> = fromOwnApp, query = '') =>
      app.request(`${path}${query}`, {
        method: 'POST',
        headers,
        ...(body === undefined
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
  return {
    capture,
    open: post('/api/links/setup/open'),
    inspect: post('/api/links/invitation/inspect'),
    accept: post('/api/links/invitation/accept'),
    session: (cookie: string) => app.request('/api/auth/session', { headers: { Cookie: cookie } }),
  };
}

/** A practitioner without a second step, and an open setup link of theirs. */
async function withLink(fields: AccountOptions = {}) {
  const [first] = await twoOrganisations();
  const account = await makeAccount(first, { role: 'practitioner', ...fields });
  const link = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
  return { first, account, link };
}

describe('POST /api/links/setup/open', () => {
  it('answers next: setup and sets the cookie of a setup session of 30 minutes', async () => {
    const { first, account, link } = await withLink();
    const routes = build();

    const response = await routes.open({ token: link.token });

    expect(response.status).toBe(200);
    expect(setupLinkOpenResponseSchema.parse(await response.json())).toEqual({ next: 'setup' });
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=1800; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        account_id: account.id,
        kind: 'setup',
        token_hash: tokenHash(token),
      }),
    ]);
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: moment }),
    ]);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'setup',
    });
  });

  it.each([
    ['a used link', () => withLink(), { used: true }],
    [
      'a link of a practitioner with a confirmed second step',
      () =>
        withLink({
          secondStep: {
            secret: 'JBSWY3DPEHPK3PXP',
            confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
          },
        }),
      { used: false },
    ],
    [
      'a link of a deactivated practitioner',
      () => withLink({ state: 'deactivated' }),
      { used: false },
    ],
  ])('answers link_invalid for %s, with no cookie', async (_what, make, { used }) => {
    const { link } = await make();
    const routes = build();
    if (used) {
      expect((await routes.open({ token: link.token })).status).toBe(200);
    }

    const response = await routes.open({ token: link.token });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('link_invalid');
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it.each([
    ['without a token', {}],
    ['with a field too many', { token: 'x'.repeat(43), next: 'setup' }],
    ['with a token that is not a text', { token: 43 }],
  ])('answers invalid_input %s, and shows what was sent nowhere', async (_what, body) => {
    const routes = build();

    const response = await routes.open(body);

    expect(response.status).toBe(400);
    const answer = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
    expect(`${answer}\n${JSON.stringify(routes.capture.entries)}`).not.toContain('x'.repeat(43));
  });

  it('takes the token from the body only: one in the address is not read, and the link stays unused', async () => {
    const { first, link } = await withLink();
    const routes = build();

    const response = await routes.open(undefined, fromOwnApp, `?token=${link.token}`);

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([]);
  });

  it('is refused from another site, and uses nothing', async () => {
    const { first, link } = await withLink();
    const before = await ownerRows('second_step_links', first);

    const response = await build().open(
      { token: link.token },
      { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' },
    );

    expect(response.status).toBe(403);
    expect(await ownerRows('second_step_links', first)).toEqual(before);
  });

  it('sets no cookie and keeps no session when something fails after the session was made', async () => {
    const { first, link } = await withLink();
    // The real database, failing a statement inside the transaction after the session's insert.
    const failingLast = failingLastDatabase();

    const response = await build({ db: failingLast }).open({ token: link.token });

    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await ownerRows('sessions', first)).toEqual([]);
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null }),
    ]);
  });

  it('writes neither the link token nor the session token to the log', async () => {
    const { link } = await withLink();
    const routes = build();

    const response = await routes.open({ token: link.token });
    await routes.open({ token: link.token });

    const logged = JSON.stringify(routes.capture.entries);
    expect(logged).not.toContain(link.token);
    expect(logged).not.toContain(cookieTokenOf(response));
    expect(routes.capture.entries).toEqual([
      expect.objectContaining({ method: 'POST', route: '/api/links/setup/open', status: 200 }),
      expect.objectContaining({ method: 'POST', route: '/api/links/setup/open', status: 400 }),
    ]);
  });
});

// The invitation routes.

const invitedEmail = 'robin@example.test';
const invitedName = 'Robin Proef';

/** Every account, invitation and session of an organisation, every column, as the owner sees them. */
async function rowsOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/**
 * An invited account of the first of two organisations, a client unless told otherwise, with an
 * open invitation valid for a week; the second organisation has an invited account and an open
 * invitation of its own, which nothing here may reach.
 */
async function invited(
  fields: AccountOptions = {},
  link: Partial<Parameters<typeof makeInvitation>[1]> = {},
) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, {
    state: 'invited',
    role: 'client',
    email: invitedEmail,
    name: invitedName,
    language: 'en',
    ...fields,
  });
  const invitation = await makeInvitation(account, { expiresAt: inAWeek, ...link });
  await makeInvitation(await makeAccount(second, { state: 'invited' }), { expiresAt: inAWeek });
  return { first, second, account, invitation };
}

/** Counts one failed attempt for `email`, through the real store, at the test's moment. */
async function oneFailedAttempt(email: string): Promise<void> {
  await createAttemptStore(workerAppPool()).recordFirst(
    addressHash(email, config.addressHashKey),
    moment,
  );
}

const attemptsOf = (email: string) => attemptsFor(email, config.addressHashKey);

/** The real identity lookups, counting how often an invitation is looked up. */
function countingIdentity() {
  const real = createIdentity(workerAppPool());
  let count = 0;
  const identity: Identity = {
    ...real,
    invitationByTokenHash: (hash) => {
      count += 1;
      return real.invitationByTokenHash(hash);
    },
  };
  return { identity, lookups: () => count };
}

describe('POST /api/links/invitation/inspect', () => {
  it("answers the account's name and language and nothing else, and uses nothing up: inspected twice, the link is still accepted", async () => {
    const { first, second, account, invitation } = await invited({ role: 'practitioner' });
    const before = { first: await rowsOf(first), second: await rowsOf(second) };
    const routes = build();

    for (let time = 0; time < 2; time += 1) {
      const response = await routes.inspect({ token: invitation.token });

      expect(response.status).toBe(200);
      const answer = await response.text();
      expect(invitationInspectResponseSchema.parse(JSON.parse(answer))).toEqual({
        name: invitedName,
        language: 'en',
      });
      for (const left of [invitedEmail, 'practitioner', first.id, account.id]) {
        expect(answer).not.toContain(left);
      }
      expect(response.headers.get('Set-Cookie')).toBeNull();
    }

    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    expect((await routes.accept({ token: invitation.token, password })).status).toBe(200);
  });
});

describe('POST /api/links/invitation/accept', () => {
  it("for a client: sets the password, uses the link, makes the account active, answers next: home with the cookie of a full session of 90 days, clears the address's failed attempts, and leaves the other organisation as it was", async () => {
    const { first, second, account, invitation } = await invited();
    await oneFailedAttempt(invitedEmail);
    expect(await attemptsOf(invitedEmail)).toHaveLength(1);
    const before = await rowsOf(second);
    const routes = build();

    const response = await routes.accept({ token: invitation.token, password });

    expect(response.status).toBe(200);
    expect(invitationAcceptResponseSchema.parse(await response.json())).toEqual({ next: 'home' });
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=${ninetyDaysInSeconds}; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    const accounts = await ownerRows('accounts', first);
    expect(accounts).toEqual([expect.objectContaining({ id: account.id, state: 'active' })]);
    // The stored hash is of the password that was typed, and of nothing else the request held.
    const stored = accounts[0]?.password_hash as string;
    expect(await verify(stored, password)).toBe(true);
    expect(await verify(stored, invitation.token)).toBe(false);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({ id: invitation.id, used_at: moment, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        account_id: account.id,
        kind: 'full',
        token_hash: tokenHash(token),
      }),
    ]);
    expect(await attemptsOf(invitedEmail)).toEqual([]);
    expect(await rowsOf(second)).toEqual(before);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'full',
    });
  });

  it('judges the link before the password: a common password with a link that cannot be used is link_invalid, and nothing is changed', async () => {
    const { first, invitation } = await invited({}, { usedAt: earlier });
    const before = await rowsOf(first);

    const response = await build().accept({ token: invitation.token, password: 'Password1234' });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('link_invalid');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await rowsOf(first)).toEqual(before);
  });

  it("for a practitioner: answers next: setup with the cookie of a setup session of 30 minutes, and leaves the address's failed attempts counted", async () => {
    const { first, second, account, invitation } = await invited({ role: 'practitioner' });
    await oneFailedAttempt(invitedEmail);
    const attemptsBefore = await attemptsOf(invitedEmail);
    expect(attemptsBefore).toHaveLength(1);
    const before = await rowsOf(second);
    const routes = build();

    const response = await routes.accept({ token: invitation.token, password });

    expect(response.status).toBe(200);
    expect(invitationAcceptResponseSchema.parse(await response.json())).toEqual({ next: 'setup' });
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=${thirtyMinutesInSeconds}; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    const accounts = await ownerRows('accounts', first);
    expect(accounts).toEqual([expect.objectContaining({ id: account.id, state: 'active' })]);
    expect(await verify(accounts[0]?.password_hash as string, password)).toBe(true);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        account_id: account.id,
        kind: 'setup',
        token_hash: tokenHash(token),
      }),
    ]);
    expect(await attemptsOf(invitedEmail)).toEqual(attemptsBefore);
    expect(await rowsOf(second)).toEqual(before);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'setup',
    });
  });

  it.each([
    ['too short, by the schema', 'kort-wachtw', 'invalid_input'],
    ['longer than 128 characters, by the schema', 'lang-'.repeat(26), 'invalid_input'],
    ['not well-formed Unicode: a lone surrogate', `${password}\ud800`, 'invalid_input'],
    ['on the common-password list', 'Password1234', 'password_too_common'],
  ])(
    'refuses a new password %s, sets no cookie, changes nothing, and logs nothing of it; the link stays usable',
    async (_what, refused, code) => {
      const { first, second, invitation } = await invited();
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const routes = build();

      const response = await routes.accept({ token: invitation.token, password: refused });

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe(code);
      expect(response.headers.get('Set-Cookie')).toBeNull();
      for (const typed of [refused, invitation.token]) {
        expect(answer).not.toContain(typed);
        expect(JSON.stringify(routes.capture.entries)).not.toContain(typed);
      }
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
      expect((await routes.accept({ token: invitation.token, password })).status).toBe(200);
    },
  );

  it.each([
    ['without a password', (token: string) => ({ token })],
    ['without a token', (_token: string) => ({ password })],
    ['with a field too many', (token: string) => ({ token, password, role: 'practitioner' })],
    ['with a password that is not a text', (token: string) => ({ token, password: 42 })],
    ['that is not JSON', (token: string) => `token=${token}&password=${password}`],
  ])(
    'answers invalid_input for a body %s, and shows what was sent nowhere',
    async (_what, body) => {
      const { first, invitation } = await invited();
      const before = await rowsOf(first);
      const routes = build();

      const response = await routes.accept(body(invitation.token));

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      expect(shown).not.toContain(invitation.token);
      expect(shown).not.toContain(password);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it('sets no cookie and keeps nothing when something fails after the session was made', async () => {
    const { first, invitation } = await invited();
    await oneFailedAttempt(invitedEmail);
    const before = await rowsOf(first);
    const attemptsBefore = await attemptsOf(invitedEmail);

    // The real database, failing a statement inside the transaction after the session's insert.
    const response = await build({ db: failingLastDatabase() }).accept({
      token: invitation.token,
      password,
    });

    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await rowsOf(first)).toEqual(before);
    expect(await attemptsOf(invitedEmail)).toEqual(attemptsBefore);
  });

  it("logs a failed clearing of the address by class and code, and the client's accept stands with its cookie", async () => {
    const { first, account, invitation } = await invited();
    const routes = build({ attempts: impatientAttemptStore() });
    // Another transaction holds the attempts table, which the accept itself never touches.
    const holder = await workerOwnerPool().connect();
    let response: Response;
    try {
      await holder.query('begin');
      await holder.query('lock table sign_in_attempts in access exclusive mode');
      response = await routes.accept({ token: invitation.token, password });
    } finally {
      await holder.query('rollback');
      holder.release();
    }

    expect(response.status).toBe(200);
    expect(invitationAcceptResponseSchema.parse(await response.json())).toEqual({ next: 'home' });
    const token = cookieTokenOf(response);
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempts not cleared',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, state: 'active' }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ kind: 'full', token_hash: tokenHash(token) }),
    ]);
  });

  it('does not end the session the browser held before: its cookie is replaced, and that session stays as it was', async () => {
    const { first, invitation } = await invited();
    const clock = testClock(moment);
    const earlierHolder = await signInAs(first, 'client', { clock });
    const routes = build();

    const response = await routes.accept(
      { token: invitation.token, password },
      { ...fromOwnApp, Cookie: earlierHolder.cookie },
    );

    expect(response.status).toBe(200);
    expect(cookieTokenOf(response)).not.toBe(earlierHolder.session.token);
    expect(
      (await ownerRows('sessions', first)).find((row) => row.id === earlierHolder.session.id),
    ).toMatchObject({ ended_at: null });
  });
});

describe('both invitation routes', () => {
  const routeOf = {
    inspect: (routes: ReturnType<typeof build>) => routes.inspect,
    accept: (routes: ReturnType<typeof build>) => routes.accept,
  };
  const bothRoutes = ['inspect', 'accept'] as const;
  /** The body each route takes: inspect the token alone, accept the token and a password. */
  const bodyFor = (route: (typeof bothRoutes)[number], token: string) =>
    route === 'accept' ? { token, password } : { token };

  it.each(
    bothRoutes.flatMap((route) =>
      (
        [
          ['used', {}, { usedAt: earlier }],
          ['ended', {}, { endedAt: earlier }],
          ['expired at this very moment', {}, { expiresAt: moment }],
          ['expired before', {}, { expiresAt: earlier }],
          ['of an account that is active', { state: 'active' }, {}],
          ['of an account that is withdrawn', { state: 'withdrawn' }, {}],
          ['of an account that is deactivated', { state: 'deactivated' }, {}],
        ] as const
      ).map(([what, fields, link]) => [route, what, fields, link] as const),
    ),
  )(
    '%s answers link_invalid for a link %s, sets no cookie and changes nothing',
    async (route, _what, fields, link) => {
      const { first, second, invitation } = await invited(fields, link);
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const routes = build();

      const response = await routeOf[route](routes)(bodyFor(route, invitation.token));

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it.each(
    bothRoutes.flatMap((route) =>
      (
        [
          ['a token no link has', newToken(), 1],
          ['a token a character short', newToken().slice(1), 0],
          ['a text that is not a token', 'not-a-token', 0],
          ['an empty text', '', 0],
        ] as const
      ).map(([what, token, lookups]) => [route, what, token, lookups] as const),
    ),
  )(
    "%s answers link_invalid for %s, looking it up only when it has a token's shape",
    async (route, _what, token, lookups) => {
      const { first, second } = await invited();
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const counting = countingIdentity();

      const response = await routeOf[route](build({ identity: counting.identity }))(
        bodyFor(route, token),
      );

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(counting.lookups()).toBe(lookups);
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it.each(
    bothRoutes.flatMap((route) =>
      (
        [
          [
            'in the address',
            (token: string) => ({ query: `?token=${token}`, headers: fromOwnApp }),
          ],
          [
            'in a header',
            (token: string) => ({ query: '', headers: { ...fromOwnApp, 'X-Token': token } }),
          ],
        ] as const
      ).map(([where, place]) => [route, where, place] as const),
    ),
  )(
    '%s takes the token from the body only: one %s is not read, and the link stays unused',
    async (route, _where, place) => {
      const { first, invitation } = await invited();
      const before = await rowsOf(first);
      const { query, headers } = place(invitation.token);

      const response = await routeOf[route](build())(undefined, headers, query);

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('invalid_input');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each(bothRoutes)(
    '%s answers invalid_input for a body with a field too many, and shows what was sent nowhere',
    async (route) => {
      const { invitation } = await invited();
      const routes = build();

      const response = await routeOf[route](routes)({
        token: invitation.token,
        ...(route === 'accept' ? { password } : {}),
        email: invitedEmail,
      });

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      for (const typed of [invitation.token, password, invitedEmail]) {
        expect(shown).not.toContain(typed);
      }
    },
  );

  it.each(bothRoutes)('%s is refused from another site, and uses nothing', async (route) => {
    const { first, invitation } = await invited();
    const before = await rowsOf(first);

    const response = await routeOf[route](build())(bodyFor(route, invitation.token), {
      'Content-Type': 'application/json',
      Origin: 'https://elsewhere.example',
    });

    expect(response.status).toBe(403);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await rowsOf(first)).toEqual(before);
  });

  it('write no token, password, address or name to the log: an inspect, a refused accept and an accept', async () => {
    const { invitation } = await invited();
    const routes = build();

    expect((await routes.inspect({ token: invitation.token })).status).toBe(200);
    expect(
      (await routes.accept({ token: invitation.token, password: 'Password1234' })).status,
    ).toBe(400);
    const accepted = await routes.accept({ token: invitation.token, password });
    expect(accepted.status).toBe(200);

    const logged = JSON.stringify(routes.capture.entries);
    for (const secret of [
      invitation.token,
      password,
      'Password1234',
      invitedEmail,
      invitedName,
      cookieTokenOf(accepted),
    ]) {
      expect(logged).not.toContain(secret);
    }
    expect(routes.capture.entries).toEqual([
      expect.objectContaining({
        method: 'POST',
        route: '/api/links/invitation/inspect',
        status: 200,
      }),
      expect.objectContaining({
        method: 'POST',
        route: '/api/links/invitation/accept',
        status: 400,
      }),
      expect.objectContaining({
        method: 'POST',
        route: '/api/links/invitation/accept',
        status: 200,
      }),
    ]);
  });
});
