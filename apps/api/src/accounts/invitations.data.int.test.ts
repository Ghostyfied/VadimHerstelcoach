import { describe, expect, it } from 'vitest';
import { inHostContext, inOrganisation, ownerRows } from '../../test-support/databases.ts';
import { makeAccount, makeInvitation, twoOrganisations } from '../../test-support/factories.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import { consumeInvitation, endOpenInvitations, insertInvitation } from './invitations.data.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');

type Row = { readonly id: string };

describe('insertInvitation', () => {
  it("stores an invitation in the context's organisation and refuses one for the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second, { state: 'invited' });
    const values = (account: Row) => ({
      accountId: account.id,
      tokenHash: tokenHash(newToken()),
      expiresAt: inAWeek,
    });
    const ownValues = values(own);

    const inserted = await inOrganisation(first, (ctx) =>
      insertInvitation(ctx, first.id, ownValues),
    );
    const refused = inOrganisation(first, (ctx) => insertInvitation(ctx, second.id, values(other)));

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('invitations', second)).toEqual([]);
    expect(await ownerRows('invitations', first)).toEqual([
      {
        id: inserted.id,
        organisation_id: first.id,
        account_id: own.id,
        token_hash: ownValues.tokenHash,
        expires_at: inAWeek,
        used_at: null,
        ended_at: null,
      },
    ]);
  });

  it('stores under a host context, with two organisations present, in the organisation whose id it was given', async () => {
    const [first, second] = await twoOrganisations();
    await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second, { state: 'invited' });

    const inserted = await inHostContext((ctx) =>
      insertInvitation(ctx, second.id, {
        accountId: other.id,
        tokenHash: tokenHash(newToken()),
        expiresAt: inAWeek,
      }),
    );

    expect(await ownerRows('invitations', first)).toEqual([]);
    expect(await ownerRows('invitations', second)).toEqual([
      expect.objectContaining({
        id: inserted.id,
        organisation_id: second.id,
        account_id: other.id,
      }),
    ]);
  });
});

describe('endOpenInvitations', () => {
  it("ends the account's links that are neither used nor ended, expired or not, and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });
    const expired = await makeInvitation(account, { expiresAt: earlier });
    const used = await makeInvitation(account, { expiresAt: inAWeek, usedAt: earlier });
    const ended = await makeInvitation(account, { expiresAt: inAWeek, endedAt: earlier });
    const sibling = await makeAccount(first, { state: 'invited' });
    const siblings = await makeInvitation(sibling, { expiresAt: inAWeek });

    const count = await inOrganisation(first, (ctx) => endOpenInvitations(ctx, account.id, later));

    expect(count).toBe(2);
    const ends = Object.fromEntries(
      (await ownerRows('invitations', first)).map((row) => [row.id, row.ended_at]),
    );
    expect(ends).toEqual({
      [open.id]: later,
      [expired.id]: later,
      [used.id]: null,
      [ended.id]: earlier,
      [siblings.id]: null,
    });
  });

  it("ends nothing of the other organisation's account through the organisation context", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = await ownerRows('invitations', second);

    const count = await inOrganisation(first, (ctx) => endOpenInvitations(ctx, other.id, later));

    expect(count).toBe(0);
    expect(await ownerRows('invitations', second)).toEqual(before);
  });

  it("ends under a host context the links of the one account named, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    const link = await makeInvitation(own, { expiresAt: inAWeek });
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = await ownerRows('invitations', second);

    const count = await inHostContext((ctx) => endOpenInvitations(ctx, own.id, later));

    expect(count).toBe(1);
    expect(await ownerRows('invitations', second)).toEqual(before);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({ id: link.id, ended_at: later }),
    ]);
  });
});

describe('consumeInvitation', () => {
  it('marks a link used at the time given, once, and answers whether this call used it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const link = await makeInvitation(account, { expiresAt: inAWeek });

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumeInvitation(ctx, link.id, moment),
      await consumeInvitation(ctx, link.id, later),
    ]);

    expect(consumed).toEqual([true, false]);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: moment, ended_at: null }),
    ]);
  });

  it.each([
    ['used', { usedAt: earlier }],
    ['ended', { endedAt: earlier }],
    ['expired at that very time', { expiresAt: moment }],
    ['expired before it', { expiresAt: earlier }],
  ])('uses nothing of a link that is %s', async (_kind, fields) => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    await makeInvitation(account, { expiresAt: inAWeek, ...fields });
    const before = await ownerRows('invitations', first);
    const [link] = before;

    const consumed = await inOrganisation(first, (ctx) =>
      consumeInvitation(ctx, String(link?.id), moment),
    );

    expect(consumed).toBe(false);
    expect(await ownerRows('invitations', first)).toEqual(before);
  });

  it('uses a link one millisecond before its expiry', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const link = await makeInvitation(account, { expiresAt: new Date(moment.getTime() + 1) });

    const consumed = await inOrganisation(first, (ctx) => consumeInvitation(ctx, link.id, moment));

    expect(consumed).toBe(true);
  });

  it("uses nothing of the other organisation's link through the organisation context", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, { state: 'invited' });
    const link = await makeInvitation(other, { expiresAt: inAWeek });
    const before = await ownerRows('invitations', second);

    const consumed = await inOrganisation(first, (ctx) => consumeInvitation(ctx, link.id, moment));

    expect(consumed).toBe(false);
    expect(await ownerRows('invitations', second)).toEqual(before);
  });
});
