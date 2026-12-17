import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inHostContext,
  inOrganisation,
  organisationSource,
  ownerRows,
  untilALockIsAwaited,
  workerAppPool,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type AccountOptions,
  makeAccount,
  makeSession,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { isUsable } from '../access/session.rules.ts';
import { tokenHash } from '../access/tokens.ts';
import type { HostContext } from '../db/host-context.ts';
import { createIdentity } from '../db/identity.ts';
import { ConflictError, NotFoundError, SignInFailedError } from '../errors.ts';
import {
  createSession,
  deactivateAccount,
  endAllSessions,
  endSession,
  type SessionHolder,
  sessionStillUsable,
} from './sessions.service.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');

type Row = { readonly id: string };

/** An account as a lookup returns it: its organisation beside it. */
function holderOf(organisation: Row, account: Row): SessionHolder {
  return { ...organisationSource(organisation), account: { id: account.id } };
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
async function rowsOf(organisation: Row): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

describe('createSession', () => {
  it.each([
    ['full', { role: 'client' }, '2027-03-11T09:00:00.000Z'],
    ['full', { role: 'practitioner' }, '2027-01-10T09:00:00.000Z'],
    ['second_step', { role: 'practitioner' }, '2026-12-11T09:10:00.000Z'],
    ['setup', { role: 'practitioner' }, '2026-12-11T09:30:00.000Z'],
  ] as const)(
    'makes a %s session expire, by the role its account has (%o), at %s',
    async (kind, fields, expiry) => {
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
    },
  );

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

  it("writes the time a second-step code was accepted only when it is given: an earlier time, or the clock's own", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const holder = holderOf(first, account);
    const make = (ctx: Parameters<typeof createSession>[0], secondStepAt?: Date) =>
      createSession(ctx, holder, 'full', { secondStepAt }, testClock(moment));

    const made = await inOrganisation(first, async (ctx) => ({
      before: await make(ctx, earlier),
      now: await make(ctx, moment),
      notGiven: await make(ctx),
    }));

    expect(await ownerSession(made.before.id)).toMatchObject({ second_step_at: earlier });
    expect(await ownerSession(made.now.id)).toMatchObject({ second_step_at: moment });
    expect(await ownerSession(made.notGiven.id)).toMatchObject({ second_step_at: null });
  });

  it.each([
    ['on a second-step session', { role: 'practitioner' }, 'second_step', earlier],
    ['on a setup session', { role: 'practitioner' }, 'setup', earlier],
    ["on a client's session", { role: 'client' }, 'full', earlier],
    [
      "one millisecond later than the clock's time",
      { role: 'practitioner' },
      'full',
      new Date(moment.getTime() + 1),
    ],
    ['that is no time at all', { role: 'practitioner' }, 'full', new Date(Number.NaN)],
  ] as const)(
    'refuses a second-step time %s and stores nothing',
    async (_what, fields, kind, secondStepAt) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, fields as AccountOptions);

      const refused = inOrganisation(first, (ctx) =>
        createSession(ctx, holderOf(first, account), kind, { secondStepAt }, testClock(moment)),
      );

      await expect(refused).rejects.toThrow('A second-step time goes only on');
      expect((await rowsOf(first)).sessions).toEqual([]);
    },
  );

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

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'refuses an account that is %s as a failed sign-in and stores nothing',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, { state });

      const refused = inOrganisation(first, (ctx) =>
        createSession(ctx, holderOf(first, account), 'full', {}, testClock(moment)),
      );

      await expect(refused).rejects.toBeInstanceOf(SignInFailedError);
      expect((await rowsOf(first)).sessions).toEqual([]);
    },
  );

  it("refuses an account of another organisation than the context's and leaves that organisation as it was", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second);
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) =>
      createSession(ctx, holderOf(second, other), 'full', {}, testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(SignInFailedError);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('waits for a deactivation under way elsewhere and, once that is committed, refuses', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const elsewhere = await workerOwnerPool().connect();
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query("update accounts set state = 'deactivated' where id = $1", [
        account.id,
      ]);

      const made = inOrganisation(first, (ctx) =>
        createSession(ctx, holderOf(first, account), 'full', {}, testClock(moment)),
      )
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      await untilALockIsAwaited(() => settled);
      await elsewhere.query('commit');

      expect(await made).toBeInstanceOf(SignInFailedError);
    } finally {
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect((await rowsOf(first)).sessions).toEqual([]);
  });
});

describe('a host context', () => {
  it('is refused by the compiler where a service takes the organisation context alone', () => {
    // Never run: under the owner role no policy would keep these inside one organisation.
    const misuse = (host: HostContext, holder: SessionHolder) => [
      // @ts-expect-error -- a host context is not an organisation context
      () => createSession(host, holder, 'full', {}, testClock(moment)),
      // @ts-expect-error -- a host context is not an organisation context
      () => deactivateAccount(host, holder.account.id, testClock(moment)),
      // @ts-expect-error -- a host context is not an organisation context
      () => endSession(host, holder.account.id, testClock(moment)),
    ];

    expect(misuse).toBeTypeOf('function');
  });
});

describe('sessionStillUsable', () => {
  /** A practitioner of the first of two organisations signed in at `moment`, as an actor. */
  async function signedIn() {
    const [first, second] = await twoOrganisations();
    const signed = await signInAs(first, 'practitioner', { clock: testClock(moment) });
    return { first, second, signed, actor: actorOf(signed) };
  }

  it('answers true for a full session that has not ended, before its expiry, of an active account', async () => {
    const { first, actor } = await signedIn();

    expect(await inOrganisation(first, (ctx) => sessionStillUsable(ctx, actor, moment))).toBe(true);
  });

  it('answers true one millisecond before the expiry, and false at it and after it', async () => {
    const { first, signed, actor } = await signedIn();
    const expiry = signed.session.expiresAt.getTime();

    const at = (time: number) =>
      inOrganisation(first, (ctx) => sessionStillUsable(ctx, actor, new Date(time)));

    expect([await at(expiry - 1), await at(expiry), await at(expiry + 1)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('answers false once the session has ended, whatever time the end was written at', async () => {
    const { first, signed, actor } = await signedIn();
    await inOrganisation(first, (ctx) => endSession(ctx, signed.session.id, testClock(later)));

    expect(await inOrganisation(first, (ctx) => sessionStillUsable(ctx, actor, moment))).toBe(
      false,
    );
  });

  it.each(['deactivated', 'withdrawn', 'invited'] as const)(
    'answers false once the account is %s, its session left open',
    async (state) => {
      const { first, signed, actor } = await signedIn();
      await workerOwnerPool().query('update accounts set state = $2 where id = $1', [
        signed.account.id,
        state,
      ]);

      expect(await ownerSession(signed.session.id)).toMatchObject({ ended_at: null });
      expect(await inOrganisation(first, (ctx) => sessionStillUsable(ctx, actor, moment))).toBe(
        false,
      );
    },
  );

  it('answers false after the owner deactivates the account, which ends its sessions too', async () => {
    const { first, signed, actor } = await signedIn();
    await inOrganisation(first, (ctx) =>
      deactivateAccount(ctx, signed.account.id, testClock(moment)),
    );

    expect(await inOrganisation(first, (ctx) => sessionStillUsable(ctx, actor, moment))).toBe(
      false,
    );
  });

  it("answers false in another organisation's context, which cannot read the session", async () => {
    const { second, actor } = await signedIn();

    expect(await inOrganisation(second, (ctx) => sessionStillUsable(ctx, actor, moment))).toBe(
      false,
    );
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
});

describe('endAllSessions', () => {
  it("ends the account's open sessions at the clock's time and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const one = await makeSession(account, { expiresAt: inAWeek });
    const two = await makeSession(account, { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endAllSessions(ctx, account.id, {}, testClock(moment)),
    );

    expect(count).toBe(2);
    expect(await ownerSession(one.id)).toMatchObject({ ended_at: moment });
    expect(await ownerSession(two.id)).toMatchObject({ ended_at: moment });
  });

  it('leaves the session named by except open', async () => {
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

  it("ends under a host context the one account's sessions, and nothing of the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const account = await makeAccount(first);
    const own = await makeSession(account, { expiresAt: inAWeek });
    await makeSession(await makeAccount(second), { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const count = await inHostContext((ctx) =>
      endAllSessions(ctx, account.id, {}, testClock(moment)),
    );

    expect(count).toBe(1);
    expect(await ownerSession(own.id)).toMatchObject({ ended_at: moment });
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

  it('waits for a session being made for the account elsewhere and then ends that one too', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    let sessionMade = (): void => {};
    const made = new Promise<void>((resolve) => {
      sessionMade = resolve;
    });
    let commitTheSession = (): void => {};
    const mayCommit = new Promise<void>((resolve) => {
      commitTheSession = resolve;
    });
    let settled = false;

    const making = inOrganisation(first, async (ctx) => {
      const session = await createSession(
        ctx,
        holderOf(first, account),
        'second_step',
        {},
        testClock(moment),
      );
      sessionMade();
      await mayCommit;
      return session;
    });
    await made;
    const deactivating = inOrganisation(first, (ctx) =>
      deactivateAccount(ctx, account.id, testClock(later)),
    ).finally(() => {
      settled = true;
    });
    await untilALockIsAwaited(() => settled);
    commitTheSession();
    const session = await making;
    await deactivating;

    expect(await rowsOf(first)).toEqual({
      accounts: [expect.objectContaining({ id: account.id, state: 'deactivated' })],
      sessions: [expect.objectContaining({ id: session.id, ended_at: later })],
    });
  });
});
