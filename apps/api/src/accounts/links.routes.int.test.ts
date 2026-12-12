import { errorEnvelopeSchema, setupLinkOpenResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  failingLastDatabase,
  ownerRows,
  workerAppPool,
  workerDatabase,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import {
  type AccountOptions,
  makeAccount,
  makeSecondStepLink,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import type { Database } from '../db/database.ts';
import { createIdentity } from '../db/identity.ts';
import type { HandlerSettings } from '../http/routes.ts';

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:30:00.000Z');
const inAnHour = new Date('2026-12-11T10:00:00.000Z');
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };

function build(db: Database = workerDatabase()) {
  const capture = captureLog();
  const clock = testClock(moment);
  const { app } = buildApp(
    testDependencies({
      config,
      db,
      identity: createIdentity(workerAppPool()),
      clock,
      log: capture.log,
    }),
  );
  return {
    capture,
    open: (body: unknown, headers: Record<string, string> = fromOwnApp, query = '') =>
      app.request(`/api/links/setup/open${query}`, {
        method: 'POST',
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    session: (cookie: string) => app.request('/api/auth/session', { headers: { Cookie: cookie } }),
  };
}

async function codeOf(response: Response): Promise<string> {
  return errorEnvelopeSchema.parse(await response.json()).error.code;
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
    const cookie = response.headers.get('Set-Cookie') ?? '';
    const token = /^__Host-session=([^;]+);/.exec(cookie)?.[1] ?? '';
    expect(cookie).toBe(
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
    expect(await codeOf(response)).toBe('link_invalid');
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
    expect(await codeOf(response)).toBe('invalid_input');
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

    const response = await build(failingLast).open({ token: link.token });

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
    expect(logged).not.toContain(
      /^__Host-session=([^;]+);/.exec(response.headers.get('Set-Cookie') ?? '')?.[1],
    );
    expect(routes.capture.entries).toEqual([
      expect.objectContaining({ method: 'POST', route: '/api/links/setup/open', status: 200 }),
      expect.objectContaining({ method: 'POST', route: '/api/links/setup/open', status: 400 }),
    ]);
  });
});
