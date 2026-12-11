import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  organisationSource,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeOrganisation,
  makeSession,
  type Organisation,
} from '../../test-support/factories.ts';
import { isUsable } from '../access/session.rules.ts';
import type { OrganisationContext } from '../db/database.ts';
import { createIdentity } from '../db/identity.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { tokenHash } from './hashing.ts';
import {
  createSession,
  deactivateAccount,
  endAllSessions,
  endSession,
  type SessionHolder,
} from './sessions.service.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:00:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');

function inOrganisation<T>(
  organisation: Organisation,
  fn: (ctx: OrganisationContext) => Promise<T>,
): Promise<T> {
  return workerDatabase().inOrganisation(organisationSource(organisation), fn);
}

async function twoOrganisations(): Promise<[Organisation, Organisation]> {
  return [
    await makeOrganisation({ name: 'Praktijk Een' }),
    await makeOrganisation({ name: 'Praktijk Twee' }),
  ];
}

/** An account as a lookup returns it: its organisation beside it. */
function holderOf(organisation: Organisation, account: Account): SessionHolder {
  return { ...organisationSource(organisation), account: { id: account.id, role: account.role } };
}

/** One session, every column, read through the owner role. */
async function ownerSession(id: string): Promise<Record<string, unknown>> {
  const { rows } = await workerOwnerPool().query('select * from sessions where id = $1', [id]);
  if (rows[0] === undefined) {
    throw new Error('No such session.');
  }
  return rows[0];
}

/** Every session and account of an organisation, every column, read through the owner role. */
async function rowsOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  const read = async (table: string) =>
    (
      await workerOwnerPool().query(
        `select * from ${table} where organisation_id = $1 order by id`,
        [organisation.id],
      )
    ).rows;
  return { accounts: await read('accounts'), sessions: await read('sessions') };
}

describe('createSession', () => {
  it.each([
    ['full', { role: 'client' }, '2027-03-11T09:00:00.000Z'],
    ['full', { role: 'practitioner' }, '2027-01-10T09:00:00.000Z'],
    ['second_step', { role: 'practitioner' }, '2026-12-11T09:10:00.000Z'],
    ['setup', { role: 'practitioner' }, '2026-12-11T09:30:00.000Z'],
  ] as const)('makes a %s session of a %o expire at %s', async (kind, fields, expiry) => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, fields as AccountOptions);

    const made = await inOrganisation(first, (ctx) =>
      createSession(ctx, holderOf(first, account), kind, {}, testClock(moment)),
    );

    expect(made.expiresAt).toEqual(new Date(expiry));
    expect(await ownerSession(made.id)).toMatchObject({
      organisation_id: first.id,
      account_id: account.id,
      kind,
      expires_at: new Date(expiry),
      ended_at: null,
      second_step_at: null,
      failed_checks: 0,
    });
  });

  it("stores the token's hash and nowhere the token's text", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);

    const made = await inOrganisation(first, (ctx) =>
      createSession(ctx, holderOf(first, account), 'full', {}, testClock(moment)),
    );

    const row = await ownerSession(made.id);
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(row.token_hash).toEqual(tokenHash(made.token));
    const tokenBytes = Buffer.from(made.token, 'base64url');
    for (const value of Object.values(row)) {
      const forms = Buffer.isBuffer(value)
        ? [value.toString('utf8'), value.toString('base64url'), value.toString('hex')]
        : [String(value)];
      for (const form of forms) {
        expect(form).not.toContain(made.token);
      }
      expect(Buffer.isBuffer(value) && value.equals(tokenBytes)).toBe(false);
    }
  });

  it('gives each session a token of its own', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const make = () =>
      inOrganisation(first, (ctx) =>
        createSession(ctx, holderOf(first, account), 'full', {}, testClock(moment)),
      );

    const [one, two] = [await make(), await make()];

    expect(one.token).not.toBe(two.token);
  });

  it('writes the time a second-step code was accepted only when it is given', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const holder = holderOf(first, account);

    const made = await inOrganisation(first, async (ctx) => ({
      given: await createSession(ctx, holder, 'full', { secondStepAt: earlier }, testClock(moment)),
      notGiven: await createSession(ctx, holder, 'full', {}, testClock(moment)),
    }));

    expect(await ownerSession(made.given.id)).toMatchObject({ second_step_at: earlier });
    expect(await ownerSession(made.notGiven.id)).toMatchObject({ second_step_at: null });
  });

  it('makes a session its lookup finds usable until one millisecond before its expiry, and not at it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    const made = await inOrganisation(first, (ctx) =>
      createSession(ctx, holderOf(first, account), 'second_step', {}, testClock(moment)),
    );

    const lookup = await createIdentity(workerAppPool()).sessionByTokenHash(tokenHash(made.token));
    if (lookup === null) {
      throw new Error('The session was not found by its token.');
    }
    const usableAt = (time: string) => isUsable(lookup.session, lookup.account, new Date(time));
    expect(usableAt('2026-12-11T09:09:59.999Z')).toBe(true);
    expect(usableAt('2026-12-11T09:10:00.000Z')).toBe(false);
  });

  it.each(['second_step', 'setup'] as const)(
    'refuses a %s session for a client and stores nothing',
    async (kind) => {
      const [first] = await twoOrganisations();
      const client = await makeAccount(first, { role: 'client' });

      const refused = inOrganisation(first, (ctx) =>
        createSession(ctx, holderOf(first, client), kind, {}, testClock(moment)),
      );

      await expect(refused).rejects.toThrow('A client has only full sessions.');
      expect((await rowsOf(first)).sessions).toEqual([]);
    },
  );

  it("refuses, by the table's policy, a session for an account of another organisation than the context's", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second);
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) =>
      createSession(ctx, holderOf(second, other), 'full', {}, testClock(moment)),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await rowsOf(second)).toEqual(before);
  });
});

describe('endSession', () => {
  it("ends the session at the clock's time and only that one, and says it was the one that ended it", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const session = await makeSession(account, { expiresAt: inAWeek });
    const sibling = await makeSession(account, { expiresAt: inAWeek });

    const ended = await inOrganisation(first, (ctx) =>
      endSession(ctx, session.id, testClock(moment)),
    );

    expect(ended).toBe(true);
    expect(await ownerSession(session.id)).toMatchObject({ ended_at: moment });
    expect(await ownerSession(sibling.id)).toMatchObject({ ended_at: null });
  });

  it('answers false for a session already ended, and keeps its first end', async () => {
    const [first] = await twoOrganisations();
    const session = await makeSession(await makeAccount(first), {
      expiresAt: inAWeek,
      endedAt: earlier,
    });

    const ended = await inOrganisation(first, (ctx) =>
      endSession(ctx, session.id, testClock(moment)),
    );

    expect(ended).toBe(false);
    expect(await ownerSession(session.id)).toMatchObject({ ended_at: earlier });
  });

  it("answers false for another organisation's session and leaves it as it was", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeSession(await makeAccount(second), { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const ended = await inOrganisation(first, (ctx) =>
      endSession(ctx, other.id, testClock(moment)),
    );

    expect(ended).toBe(false);
    expect(await rowsOf(second)).toEqual(before);
  });
});

describe('endAllSessions', () => {
  it("ends every open session of the account at the clock's time and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const full = await makeSession(account, { expiresAt: inAWeek });
    const pending = await makeSession(account, { expiresAt: inAWeek, kind: 'second_step' });
    const done = await makeSession(account, { expiresAt: inAWeek, endedAt: earlier });
    const someoneElses = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endAllSessions(ctx, account.id, {}, testClock(moment)),
    );

    expect(count).toBe(2);
    expect(await ownerSession(full.id)).toMatchObject({ ended_at: moment });
    expect(await ownerSession(pending.id)).toMatchObject({ ended_at: moment });
    expect(await ownerSession(done.id)).toMatchObject({ ended_at: earlier });
    expect(await ownerSession(someoneElses.id)).toMatchObject({ ended_at: null });
  });

  it('leaves the session named by except open, and counts only the others', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const current = await makeSession(account, { expiresAt: inAWeek });
    const elsewhere = await makeSession(account, { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endAllSessions(ctx, account.id, { except: current.id }, testClock(moment)),
    );

    expect(count).toBe(1);
    expect(await ownerSession(current.id)).toMatchObject({ ended_at: null });
    expect(await ownerSession(elsewhere.id)).toMatchObject({ ended_at: moment });
  });

  it("ends nothing for another organisation's account", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second);
    await makeSession(other, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const count = await inOrganisation(first, (ctx) =>
      endAllSessions(ctx, other.id, {}, testClock(moment)),
    );

    expect(count).toBe(0);
    expect(await rowsOf(second)).toEqual(before);
  });
});

describe('deactivateAccount', () => {
  it('deactivates an active account and ends its open sessions, which then stop working at once', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const open = await makeSession(account, { expiresAt: inAWeek });
    const done = await makeSession(account, { expiresAt: inAWeek, endedAt: earlier });

    await inOrganisation(first, (ctx) => deactivateAccount(ctx, account.id, testClock(moment)));

    const { accounts, sessions } = await rowsOf(first);
    expect(accounts).toEqual([expect.objectContaining({ id: account.id, state: 'deactivated' })]);
    expect(sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: open.id, ended_at: moment }),
        expect.objectContaining({ id: done.id, ended_at: earlier }),
      ]),
    );
    const lookup = await createIdentity(workerAppPool()).sessionByTokenHash(tokenHash(open.token));
    expect(lookup && isUsable(lookup.session, lookup.account, moment)).toBe(false);
  });

  it.each([
    ['invited', { state: 'invited' }],
    ['withdrawn', { state: 'withdrawn' }],
    ['already deactivated', { state: 'deactivated' }],
    ['the owner', { isOwner: true }],
  ] as const)(
    'refuses an account that is %s with a conflict and changes nothing',
    async (_what, fields) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, { role: 'practitioner', ...fields });
      await makeSession(account, { expiresAt: inAWeek });
      const before = await rowsOf(first);

      const refused = inOrganisation(first, (ctx) =>
        deactivateAccount(ctx, account.id, testClock(moment)),
      );

      await expect(refused).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it("answers not found for another organisation's account and changes nothing there, where its own is deactivated", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { role: 'practitioner' });
    const other = await makeAccount(second, { role: 'practitioner' });
    await makeSession(other, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) =>
      deactivateAccount(ctx, other.id, testClock(moment)),
    );
    await expect(refused).rejects.toBeInstanceOf(NotFoundError);
    await inOrganisation(first, (ctx) => deactivateAccount(ctx, own.id, testClock(moment)));

    expect(await rowsOf(second)).toEqual(before);
    expect((await rowsOf(first)).accounts).toEqual([
      expect.objectContaining({ id: own.id, state: 'deactivated' }),
    ]);
  });

  it('leaves the state as it was when ending the sessions fails, since both are one transaction', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const session = await makeSession(account, { expiresAt: inAWeek });
    const before = await rowsOf(first);
    // Another transaction holds the session's row, so the statement that ends it cannot run.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('select id from sessions where id = $1 for update', [session.id]);

      const failed = inOrganisation(first, async (ctx) => {
        await ctx.tx.execute(sql`set local lock_timeout = '200ms'`);
        await deactivateAccount(ctx, account.id, testClock(moment));
      });

      await expect(failed).rejects.toMatchObject({ cause: { code: '55P03' } });
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await rowsOf(first)).toEqual(before);
  });
});
