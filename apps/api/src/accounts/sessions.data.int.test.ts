import { describe, expect, it } from 'vitest';
import {
  organisationSource,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeOrganisation,
  makeSession,
  type Organisation,
} from '../../test-support/factories.ts';
import type { OrganisationContext } from '../db/database.ts';
import { newToken, tokenHash } from './hashing.ts';
import { endOpenSession, endOpenSessionsOfAccount, insertSession } from './sessions.data.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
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

/** Every session of an organisation, every column, read through the owner role. */
async function sessionsOf(organisation: Organisation): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query(
    'select * from sessions where organisation_id = $1 order by id',
    [organisation.id],
  );
  return rows;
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
    expect(await sessionsOf(second)).toEqual([]);
    expect(await sessionsOf(first)).toEqual([
      expect.objectContaining({ id: inserted.id, account_id: own.id, organisation_id: first.id }),
    ]);
  });
});

describe('endOpenSession', () => {
  it("ends nothing of the other organisation's, by the same call that ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeSession(await makeAccount(first), { expiresAt: inAWeek });
    const other = await makeSession(await makeAccount(second), { expiresAt: inAWeek });
    const before = await sessionsOf(second);

    const ended = await inOrganisation(first, async (ctx) => ({
      other: await endOpenSession(ctx, other.id, moment),
      own: await endOpenSession(ctx, own.id, moment),
    }));

    expect(ended).toEqual({ other: false, own: true });
    expect(await sessionsOf(second)).toEqual(before);
    expect(await sessionsOf(first)).toEqual([
      expect.objectContaining({ id: own.id, ended_at: moment }),
    ]);
  });

  it('ends an open session once: a second call answers false and keeps the first end', async () => {
    const [first] = await twoOrganisations();
    const session = await makeSession(await makeAccount(first), { expiresAt: inAWeek });

    const firstCall = await inOrganisation(first, (ctx) => endOpenSession(ctx, session.id, moment));
    const secondCall = await inOrganisation(first, (ctx) => endOpenSession(ctx, session.id, later));

    expect([firstCall, secondCall]).toEqual([true, false]);
    expect(await sessionsOf(first)).toEqual([expect.objectContaining({ ended_at: moment })]);
  });
});

describe('endOpenSessionsOfAccount', () => {
  it("ends nothing of the other organisation's account, by the same call that ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const ownAccount = await makeAccount(first);
    const otherAccount = await makeAccount(second);
    await makeSession(ownAccount, { expiresAt: inAWeek });
    await makeSession(otherAccount, { expiresAt: inAWeek });
    await makeSession(otherAccount, { expiresAt: inAWeek, kind: 'second_step' });
    const before = await sessionsOf(second);

    const ended = await inOrganisation(first, async (ctx) => ({
      other: await endOpenSessionsOfAccount(ctx, otherAccount.id, moment),
      own: await endOpenSessionsOfAccount(ctx, ownAccount.id, moment),
    }));

    expect(ended).toEqual({ other: 0, own: 1 });
    expect(await sessionsOf(second)).toEqual(before);
    expect(await sessionsOf(first)).toEqual([expect.objectContaining({ ended_at: moment })]);
  });
});
