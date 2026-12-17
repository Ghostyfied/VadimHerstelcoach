import { describe, expect, it } from 'vitest';
import {
  inHostContext,
  inOrganisation,
  ownerRows,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, makeSession, twoOrganisations } from '../../test-support/factories.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import {
  addFailedCheck,
  endOpenSession,
  endOpenSessionsOfAccount,
  endOpenSessionsOfKind,
  insertSession,
  lockSession,
  recordSecondStep,
  sessionStanding,
} from './sessions.data.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');

/** The end of each session of an organisation, by the session's id, read through the owner role. */
async function endsOf(organisation: { readonly id: string }): Promise<Record<string, unknown>> {
  const rows = await ownerRows('sessions', organisation);
  return Object.fromEntries(rows.map((row) => [row.id, row.ended_at]));
}

describe('insertSession', () => {
  it("stores a session in the context's organisation and refuses one for the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const values = (accountId: string) => ({
      accountId,
      tokenHash: tokenHash(newToken()),
      kind: 'full' as const,
      expiresAt: inAWeek,
      secondStepAt: null,
    });

    const inserted = await inOrganisation(first, (ctx) =>
      insertSession(ctx, first.id, values(own.id)),
    );
    const refused = inOrganisation(first, (ctx) => insertSession(ctx, second.id, values(other.id)));

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('sessions', second)).toEqual([]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ id: inserted.id, account_id: own.id, organisation_id: first.id }),
    ]);
  });
});

describe('endOpenSession', () => {
  it("ends nothing of the other organisation's, by the same call that ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeSession(await makeAccount(first), { expiresAt: inAWeek });
    const other = await makeSession(await makeAccount(second), { expiresAt: inAWeek });
    const before = await ownerRows('sessions', second);

    const ended = await inOrganisation(first, async (ctx) => ({
      other: await endOpenSession(ctx, other.id, moment),
      own: await endOpenSession(ctx, own.id, moment),
    }));

    expect(ended).toEqual({ other: false, own: true });
    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await endsOf(first)).toEqual({ [own.id]: moment });
  });

  it('ends an open session once: a second call answers false and keeps the first end', async () => {
    const [first] = await twoOrganisations();
    const session = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const firstCall = await inOrganisation(first, (ctx) => endOpenSession(ctx, session.id, moment));
    const secondCall = await inOrganisation(first, (ctx) => endOpenSession(ctx, session.id, later));

    expect([firstCall, secondCall]).toEqual([true, false]);
    expect(await endsOf(first)).toEqual({ [session.id]: moment });
  });
});

describe('endOpenSessionsOfAccount', () => {
  it("ends nothing of the other organisation's account, by the same call that ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first);
    const otherAccount = await makeAccount(second);
    const own = await makeSession(ownAccount, { expiresAt: inAWeek });
    await makeSession(otherAccount, { expiresAt: inAWeek });
    await makeSession(otherAccount, { expiresAt: inAWeek, kind: 'second_step' });
    const before = await ownerRows('sessions', second);

    const ended = await inOrganisation(first, async (ctx) => ({
      other: await endOpenSessionsOfAccount(ctx, otherAccount.id, moment),
      own: await endOpenSessionsOfAccount(ctx, ownAccount.id, moment),
    }));

    expect(ended).toEqual({ other: 0, own: 1 });
    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await endsOf(first)).toEqual({ [own.id]: moment });
  });

  it("ends under a host context the sessions of the one account named, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first);
    const own = await makeSession(ownAccount, { expiresAt: inAWeek });
    await makeSession(await makeAccount(second), { expiresAt: inAWeek });
    const before = await ownerRows('sessions', second);

    const count = await inHostContext((ctx) =>
      endOpenSessionsOfAccount(ctx, ownAccount.id, moment),
    );

    expect(count).toBe(1);
    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await endsOf(first)).toEqual({ [own.id]: moment });
  });

  it("ends the account's open sessions of every kind; one already ended keeps its first end, and another account's stays open", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const full = await makeSession(account, { expiresAt: inAWeek });
    const pending = await makeSession(account, { expiresAt: inAWeek, kind: 'second_step' });
    const done = await makeSession(account, { expiresAt: inAWeek, endedAt: earlier });
    const someoneElses = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSessionsOfAccount(ctx, account.id, moment),
    );

    expect(count).toBe(2);
    expect(await endsOf(first)).toEqual({
      [full.id]: moment,
      [pending.id]: moment,
      [done.id]: earlier,
      [someoneElses.id]: null,
    });
  });

  it('leaves the session named by except open, and counts only the others', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const current = await makeSession(account, { expiresAt: inAWeek });
    const elsewhere = await makeSession(account, { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSessionsOfAccount(ctx, account.id, moment, current.id),
    );

    expect(count).toBe(1);
    expect(await endsOf(first)).toEqual({ [current.id]: null, [elsewhere.id]: moment });
  });

  it("excepts none of the account's sessions when except names another account's session, which stays open", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const one = await makeSession(account, { expiresAt: inAWeek });
    const two = await makeSession(account, { expiresAt: inAWeek });
    const someoneElses = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSessionsOfAccount(ctx, account.id, moment, someoneElses.id),
    );

    expect(count).toBe(2);
    expect(await endsOf(first)).toEqual({
      [one.id]: moment,
      [two.id]: moment,
      [someoneElses.id]: null,
    });
  });

  it('ends every session when except is null, as untyped code could hand it, rather than none', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const one = await makeSession(account, { expiresAt: inAWeek });
    const two = await makeSession(account, { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSessionsOfAccount(ctx, account.id, moment, null as unknown as string),
    );

    expect(count).toBe(2);
    expect(await endsOf(first)).toEqual({ [one.id]: moment, [two.id]: moment });
  });
});

describe('endOpenSessionsOfKind', () => {
  it("ends the account's open sessions of that kind and no other, keeps a first end, leaves another account's, and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const setup = await makeSession(account, { expiresAt: inAWeek, kind: 'setup' });
    const another = await makeSession(account, { expiresAt: inAWeek, kind: 'setup' });
    const done = await makeSession(account, {
      expiresAt: inAWeek,
      kind: 'setup',
      endedAt: earlier,
    });
    const pending = await makeSession(account, { expiresAt: inAWeek, kind: 'second_step' });
    const full = await makeSession(account, { expiresAt: inAWeek });
    const sibling = await makeAccount(first, { role: 'practitioner' });
    const siblings = await makeSession(sibling, { expiresAt: inAWeek, kind: 'setup' });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSessionsOfKind(ctx, account.id, 'setup', moment),
    );

    expect(count).toBe(2);
    expect(await endsOf(first)).toEqual({
      [setup.id]: moment,
      [another.id]: moment,
      [done.id]: earlier,
      [pending.id]: null,
      [full.id]: null,
      [siblings.id]: null,
    });
  });

  it("ends nothing of the other organisation's account, by the same call that ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first, { role: 'practitioner' });
    const otherAccount = await makeAccount(second, { role: 'practitioner' });
    const own = await makeSession(ownAccount, { expiresAt: inAWeek, kind: 'setup' });
    await makeSession(otherAccount, { expiresAt: inAWeek, kind: 'setup' });
    const before = await ownerRows('sessions', second);

    const ended = await inOrganisation(first, async (ctx) => ({
      other: await endOpenSessionsOfKind(ctx, otherAccount.id, 'setup', later),
      own: await endOpenSessionsOfKind(ctx, ownAccount.id, 'setup', later),
    }));

    expect(ended).toEqual({ other: 0, own: 1 });
    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await endsOf(first)).toEqual({ [own.id]: later });
  });
});

describe('lockSession', () => {
  it("reads its own organisation's session of the account named, ended or not, with its count, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const open = await makeSession(own, { expiresAt: inAWeek, failedChecks: 3 });
    const ended = await makeSession(own, { expiresAt: inAWeek, endedAt: earlier, failedChecks: 5 });
    const others = await makeSession(other, { expiresAt: inAWeek });
    const before = await ownerRows('sessions', second);

    const read = await inOrganisation(first, async (ctx) => ({
      open: await lockSession(ctx, own.id, open.id),
      ended: await lockSession(ctx, own.id, ended.id),
      others: await lockSession(ctx, other.id, others.id),
    }));

    expect(read).toEqual({
      open: { open: true, failedChecks: 3 },
      ended: { open: false, failedChecks: 5 },
      others: null,
    });
    expect(await ownerRows('sessions', second)).toEqual(before);
  });

  it("reads nothing for a session of another account of the organisation, though named by the session's id", async () => {
    const [first] = await twoOrganisations();
    const own = await makeAccount(first);
    const someoneElses = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const read = await inOrganisation(first, (ctx) => lockSession(ctx, own.id, someoneElses.id));

    expect(read).toBeNull();
  });

  it('holds the session until its transaction ends, so that an end from elsewhere waits', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const session = await makeSession(account, { expiresAt: inAWeek });
    const client = await workerOwnerPool().connect();
    try {
      const ended = await inOrganisation(first, async (ctx) => {
        await lockSession(ctx, account.id, session.id);
        await client.query("set lock_timeout = '200ms'");
        return client.query('update sessions set ended_at = $2 where id = $1', [
          session.id,
          moment,
        ]);
      }).catch((error: unknown) => error);

      expect(ended).toMatchObject({ code: '55P03' });
    } finally {
      await client.query('reset lock_timeout');
      client.release();
    }
    expect(await endsOf(first)).toEqual({ [session.id]: null });
  });
});

describe('sessionStanding', () => {
  it("reads its own organisation's session of the account named — its end, its expiry and the account's state — and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { role: 'practitioner' });
    const deactivated = await makeAccount(first, { role: 'practitioner', state: 'deactivated' });
    const other = await makeAccount(second);
    const open = await makeSession(own, { expiresAt: inAWeek });
    const ended = await makeSession(own, { expiresAt: later, endedAt: earlier });
    const ofDeactivated = await makeSession(deactivated, { expiresAt: inAWeek });
    const others = await makeSession(other, { expiresAt: inAWeek });

    const read = await inOrganisation(first, async (ctx) => ({
      open: await sessionStanding(ctx, own.id, open.id),
      ended: await sessionStanding(ctx, own.id, ended.id),
      ofDeactivated: await sessionStanding(ctx, deactivated.id, ofDeactivated.id),
      others: await sessionStanding(ctx, other.id, others.id),
    }));

    expect(read).toEqual({
      open: { session: { endedAt: null, expiresAt: inAWeek }, account: { state: 'active' } },
      ended: { session: { endedAt: earlier, expiresAt: later }, account: { state: 'active' } },
      ofDeactivated: {
        session: { endedAt: null, expiresAt: inAWeek },
        account: { state: 'deactivated' },
      },
      others: null,
    });
  });

  it("reads nothing for a session of another account of the organisation, though named by the session's id", async () => {
    const [first] = await twoOrganisations();
    const own = await makeAccount(first);
    const someoneElses = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const read = await inOrganisation(first, (ctx) =>
      sessionStanding(ctx, own.id, someoneElses.id),
    );

    expect(read).toBeNull();
  });

  it('takes no lock: an end from elsewhere goes through while its transaction is open', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const session = await makeSession(account, { expiresAt: inAWeek });
    const client = await workerOwnerPool().connect();
    try {
      await inOrganisation(first, async (ctx) => {
        await sessionStanding(ctx, account.id, session.id);
        await client.query("set lock_timeout = '200ms'");
        await client.query('update sessions set ended_at = $2 where id = $1', [session.id, moment]);
        // The account's row stays free too, for a deactivation that locks it first.
        await client.query("update accounts set state = 'deactivated' where id = $1", [account.id]);
      });
    } finally {
      await client.query('reset lock_timeout');
      client.release();
    }
    expect(await endsOf(first)).toEqual({ [session.id]: moment });
  });
});

describe('addFailedCheck', () => {
  it('raises the count of its own session by one and answers the new count, changing nothing else of it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const session = await makeSession(account, { expiresAt: inAWeek, failedChecks: 3 });
    const [before] = await ownerRows('sessions', first);

    const counts = await inOrganisation(first, async (ctx) => [
      await addFailedCheck(ctx, account.id, session.id),
      await addFailedCheck(ctx, account.id, session.id),
    ]);

    expect(counts).toEqual([4, 5]);
    expect(await ownerRows('sessions', first)).toEqual([{ ...before, failed_checks: 5 }]);
  });

  it("raises nothing of another account's session of its own organisation, refusing it", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const sibling = await makeSession(await makeAccount(first), { expiresAt: inAWeek });
    const before = await ownerRows('sessions', first);

    const refused = inOrganisation(first, (ctx) => addFailedCheck(ctx, account.id, sibling.id));

    await expect(refused).rejects.toThrow('No count was raised: the session was not found.');
    expect(await ownerRows('sessions', first)).toEqual(before);
  });

  it("raises nothing of the other organisation's session, refusing it, and raises its own", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first);
    const otherAccount = await makeAccount(second);
    const own = await makeSession(ownAccount, { expiresAt: inAWeek });
    const other = await makeSession(otherAccount, { expiresAt: inAWeek });
    const before = await ownerRows('sessions', second);

    const refused = inOrganisation(first, (ctx) => addFailedCheck(ctx, otherAccount.id, other.id));
    await expect(refused).rejects.toThrow('No count was raised: the session was not found.');
    const raised = await inOrganisation(first, (ctx) => addFailedCheck(ctx, ownAccount.id, own.id));

    expect(raised).toBe(1);
    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ id: own.id, failed_checks: 1 }),
    ]);
  });
});

describe('recordSecondStep', () => {
  it("sets the time of the second step on its own session and its count to zero, and changes nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first, { role: 'practitioner' });
    const otherAccount = await makeAccount(second, { role: 'practitioner' });
    const own = await makeSession(ownAccount, {
      expiresAt: inAWeek,
      secondStepAt: earlier,
      failedChecks: 4,
    });
    const other = await makeSession(otherAccount, {
      expiresAt: inAWeek,
      secondStepAt: earlier,
      failedChecks: 4,
    });
    const before = await ownerRows('sessions', second);
    const [ownBefore] = await ownerRows('sessions', first);

    await inOrganisation(first, async (ctx) => {
      await recordSecondStep(ctx, otherAccount.id, other.id, moment);
      await recordSecondStep(ctx, ownAccount.id, own.id, moment);
    });

    expect(await ownerRows('sessions', second)).toEqual(before);
    expect(await ownerRows('sessions', first)).toEqual([
      { ...ownBefore, second_step_at: moment, failed_checks: 0 },
    ]);
  });

  it("changes nothing of another account's session of its own organisation", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const sibling = await makeSession(await makeAccount(first, { role: 'practitioner' }), {
      expiresAt: inAWeek,
      secondStepAt: earlier,
      failedChecks: 4,
    });
    const before = await ownerRows('sessions', first);

    await inOrganisation(first, (ctx) => recordSecondStep(ctx, account.id, sibling.id, moment));

    expect(await ownerRows('sessions', first)).toEqual(before);
  });
});
