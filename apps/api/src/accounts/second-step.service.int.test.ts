import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  organisationSource,
  ownerRows,
  untilALockIsAwaited,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeSecondStepLink,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Database } from '../db/database.ts';
import { createIdentity } from '../db/identity.ts';
import { LinkInvalidError, SignInFailedError } from '../errors.ts';
import { openSetupLink, sendSetupLink } from './second-step.service.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:30:00.000Z');
const anHour = 60 * 60_000;
const fiveMinutes = 5 * 60_000;
const inAnHour = new Date(moment.getTime() + anHour);
const confirmedSecondStep = {
  secret: 'JBSWY3DPEHPK3PXP',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
};

const deps = () => ({ db: workerDatabase(), identity: createIdentity(workerAppPool()) });

/** Every account, setup link and session of an organisation, every column, as the owner sees them. */
async function rowsOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/** `sendSetupLink` for `account`, in its organisation's context. */
function send(organisation: Organisation, account: Account, clock: TestClock) {
  return inOrganisation(organisation, (ctx) =>
    sendSetupLink(ctx, { ...organisationSource(organisation), account: { id: account.id } }, clock),
  );
}

/** An active practitioner without a second step, in the first of two organisations. */
async function practitionerWithout(fields: AccountOptions = {}) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, { role: 'practitioner', ...fields });
  // The second organisation's practitioner and open link, which nothing here may reach.
  const other = await makeAccount(second, { role: 'practitioner' });
  await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });
  return { first, second, account };
}

describe('sendSetupLink', () => {
  it("makes a link that lasts one hour from the clock's time, stores only its hash, and returns its token", async () => {
    const { first, second, account } = await practitionerWithout();
    const before = await rowsOf(second);

    const sent = await send(first, account, testClock(moment));

    expect(sent).toEqual({ token: expect.any(String) });
    expect(isTokenText(sent?.token ?? '')).toBe(true);
    expect(await ownerRows('second_step_links', first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: first.id,
        account_id: account.id,
        token_hash: tokenHash(sent?.token ?? ''),
        created_at: moment,
        expires_at: inAnHour,
        used_at: null,
        ended_at: null,
      },
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('makes none while the last link was made less than 5 minutes before, one at 5 minutes, and ends no earlier link', async () => {
    const { first, account } = await practitionerWithout();
    const clock = testClock(moment);
    const firstLink = await send(first, account, clock);
    const afterFirst = await rowsOf(first);

    clock.advance(fiveMinutes - 1);
    const tooSoon = await send(first, account, clock);
    expect(tooSoon).toBeNull();
    expect(await rowsOf(first)).toEqual(afterFirst);

    clock.advance(1);
    const second = await send(first, account, clock);
    expect(second).not.toBeNull();
    const links = await ownerRows('second_step_links', first);
    expect(links).toHaveLength(2);
    expect(links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ token_hash: tokenHash(firstLink?.token ?? ''), ended_at: null }),
        expect.objectContaining({
          token_hash: tokenHash(second?.token ?? ''),
          created_at: new Date(moment.getTime() + fiveMinutes),
          ended_at: null,
        }),
      ]),
    );
  });

  it("makes one link for two sends at once: the second waits for the account's row and then finds the first", async () => {
    const { first, account } = await practitionerWithout();

    const sent = await Promise.all([
      send(first, account, testClock(moment)),
      send(first, account, testClock(moment)),
    ]);

    expect(sent.filter((link) => link !== null)).toHaveLength(1);
    expect(await ownerRows('second_step_links', first)).toHaveLength(1);
  });

  it.each([
    ['a client', { role: 'client' }],
    ['a practitioner with a confirmed second step', { secondStep: confirmedSecondStep }],
    ['a deactivated practitioner', { state: 'deactivated' }],
    ['an invited practitioner', { state: 'invited' }],
  ] as const)('refuses %s with sign_in_failed and makes no link', async (_who, fields) => {
    const { first, account } = await practitionerWithout(fields);
    const before = await rowsOf(first);

    await expect(send(first, account, testClock(moment))).rejects.toBeInstanceOf(SignInFailedError);
    expect(await rowsOf(first)).toEqual(before);
  });
});

/** A practitioner without a second step and an open setup link, valid until `expiresAt`. */
async function withLink(
  fields: AccountOptions = {},
  link: Partial<Parameters<typeof makeSecondStepLink>[1]> = {},
) {
  const made = await practitionerWithout(fields);
  const setupLink = await makeSecondStepLink(made.account, {
    createdAt: earlier,
    expiresAt: inAnHour,
    ...link,
  });
  return { ...made, link: setupLink };
}

describe('openSetupLink', () => {
  it("uses the link, ends the account's other open links, and gives a setup session of 30 minutes, leaving the other organisation as it was", async () => {
    const { first, second, account, link } = await withLink();
    const other = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const used = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: earlier,
    });
    const before = await rowsOf(second);

    const session = await openSetupLink(deps(), link.token, testClock(moment));

    expect(session).toEqual({
      id: expect.any(String),
      token: expect.any(String),
      expiresAt: new Date('2026-12-11T09:30:00.000Z'),
    });
    const links = Object.fromEntries(
      (await ownerRows('second_step_links', first)).map((row) => [
        row.id,
        { used: row.used_at, ended: row.ended_at },
      ]),
    );
    expect(links).toEqual({
      [link.id]: { used: moment, ended: null },
      [other.id]: { used: null, ended: moment },
      [used.id]: { used: earlier, ended: null },
    });
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        id: session.id,
        account_id: account.id,
        kind: 'setup',
        token_hash: tokenHash(session.token),
        ended_at: null,
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('opens a link one millisecond before its hour is over', async () => {
    const { link } = await withLink({}, { expiresAt: inAnHour });

    const session = await openSetupLink(
      deps(),
      link.token,
      testClock(new Date(inAnHour.getTime() - 1)),
    );

    expect(isTokenText(session.token)).toBe(true);
  });

  it('answers link_invalid for a link at its hour, and changes nothing', async () => {
    const { first, link } = await withLink({}, { expiresAt: inAnHour });
    const before = await rowsOf(first);

    await expect(openSetupLink(deps(), link.token, testClock(inAnHour))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
    expect(await rowsOf(first)).toEqual(before);
  });

  it.each([
    ['used', {}, { usedAt: earlier }],
    ['ended', {}, { endedAt: earlier }],
    ['expired', {}, { expiresAt: earlier }],
    ['of a practitioner with a confirmed second step', { secondStep: confirmedSecondStep }, {}],
    ['of a deactivated practitioner', { state: 'deactivated' }, {}],
    ['of a withdrawn practitioner', { state: 'withdrawn' }, {}],
    ['of an invited practitioner', { state: 'invited' }, {}],
    ['of a client', { role: 'client' }, {}],
  ] as const)(
    'answers link_invalid for a link %s, and changes nothing',
    async (_kind, fields, link) => {
      const { first, link: setupLink } = await withLink(fields, link);
      const before = await rowsOf(first);

      await expect(
        openSetupLink(deps(), setupLink.token, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each([
    ['a token no link has', newToken()],
    ['a token a character short', newToken().slice(1)],
    ['a text that is no token', 'not a token'],
  ])('answers link_invalid for %s', async (_kind, token) => {
    await expect(openSetupLink(deps(), token, testClock(moment))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
  });

  it('succeeds once when the same link is opened twice at once', async () => {
    const { first, link } = await withLink();

    const outcomes = await Promise.allSettled([
      openSetupLink(deps(), link.token, testClock(moment)),
      openSetupLink(deps(), link.token, testClock(moment)),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const [refusal] = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refusal?.reason).toBeInstanceOf(LinkInvalidError);
    expect(await ownerRows('sessions', first)).toHaveLength(1);
  });

  it("answers link_invalid, using nothing, when the account is deactivated while the open waits for the account's row", async () => {
    const { first, account, link } = await withLink();
    const elsewhere = await workerOwnerPool().connect();
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);

      const opening = openSetupLink(deps(), link.token, testClock(moment))
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      // The open has found the link usable; now it waits for the account's row.
      await untilALockIsAwaited(() => settled);
      await elsewhere.query("update accounts set state = 'deactivated' where id = $1", [
        account.id,
      ]);
      await elsewhere.query('commit');

      expect(await opening).toBeInstanceOf(LinkInvalidError);
    } finally {
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([]);
  });

  it('changes nothing when its last step fails: the link, the other links and the session are one transaction', async () => {
    const { first, account, link } = await withLink();
    await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const before = await rowsOf(first);
    // The real database, giving up a wait for a lock after 200 ms instead of waiting on.
    const impatient: Database = {
      ...workerDatabase(),
      inOrganisation: (source, fn) =>
        workerDatabase().inOrganisation(source, async (ctx) => {
          await ctx.tx.execute(sql`set local lock_timeout = '200ms'`);
          return fn(ctx);
        }),
    };
    // Another transaction holds the sessions table, so that the session — the last step — waits.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('lock table sessions in share row exclusive mode');

      const failed = openSetupLink(
        { db: impatient, identity: createIdentity(workerAppPool()) },
        link.token,
        testClock(moment),
      );

      await expect(failed).rejects.toMatchObject({ cause: { code: '55P03' } });
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await rowsOf(first)).toEqual(before);
  });
});
