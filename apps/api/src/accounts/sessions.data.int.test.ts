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
  endOpenSession,
  endOpenSessionsOfAccount,
  endOpenSessionsOfKind,
  insertSession,
  sessionIsOpen,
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

describe('sessionIsOpen', () => {
  it("is true for its own organisation's session that has not ended, false for one that has, and false for the other organisation's open session", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const open = await makeSession(own, { expiresAt: inAWeek });
    const ended = await makeSession(own, { expiresAt: inAWeek, endedAt: earlier });
    const others = await makeSession(other, { expiresAt: inAWeek });
    const before = await ownerRows('sessions', second);

    const read = await inOrganisation(first, async (ctx) => ({
      open: await sessionIsOpen(ctx, open.id),
      ended: await sessionIsOpen(ctx, ended.id),
      others: await sessionIsOpen(ctx, others.id),
    }));

    expect(read).toEqual({ open: true, ended: false, others: false });
    expect(await ownerRows('sessions', second)).toEqual(before);
  });

  it('holds the session until its transaction ends, so that an end from elsewhere waits', async () => {
    const [first] = await twoOrganisations();
    const session = await makeSession(await makeAccount(first), { expiresAt: inAWeek });
    const client = await workerOwnerPool().connect();
    try {
      const ended = await inOrganisation(first, async (ctx) => {
        await sessionIsOpen(ctx, session.id);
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
