import { describe, expect, it } from 'vitest';
import { inOrganisation, ownerRows } from '../../test-support/databases.ts';
import { makeAccount, makePasswordReset, twoOrganisations } from '../../test-support/factories.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import {
  consumePasswordReset,
  endOpenPasswordResets,
  insertPasswordReset,
  passwordResetMadeAfter,
} from './password-resets.data.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
const inAnHour = new Date('2026-12-11T10:00:00.000Z');

describe('insertPasswordReset', () => {
  it("stores a link in the context's organisation and refuses one for the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const ownValues = {
      accountId: own.id,
      tokenHash: tokenHash(newToken()),
      createdAt: moment,
      expiresAt: inAnHour,
    };

    const inserted = await inOrganisation(first, (ctx) =>
      insertPasswordReset(ctx, first.id, ownValues),
    );
    const refused = inOrganisation(first, (ctx) =>
      insertPasswordReset(ctx, second.id, { ...ownValues, accountId: other.id }),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('password_resets', second)).toEqual([]);
    expect(await ownerRows('password_resets', first)).toEqual([
      {
        id: inserted.id,
        organisation_id: first.id,
        account_id: own.id,
        token_hash: ownValues.tokenHash,
        created_at: moment,
        expires_at: inAnHour,
        used_at: null,
        ended_at: null,
      },
    ]);
  });
});

describe('passwordResetMadeAfter', () => {
  it('answers whether a link of the account, in whatever state, was made after the time given', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    await makePasswordReset(account, {
      createdAt: moment,
      expiresAt: inAnHour,
      usedAt: later,
      endedAt: later,
    });
    const sibling = await makeAccount(first);
    await makePasswordReset(sibling, { createdAt: later, expiresAt: inAnHour });

    const answers = await inOrganisation(first, async (ctx) => [
      await passwordResetMadeAfter(ctx, account.id, earlier),
      await passwordResetMadeAfter(ctx, account.id, new Date(moment.getTime() - 1)),
      await passwordResetMadeAfter(ctx, account.id, moment),
    ]);

    expect(answers).toEqual([true, true, false]);
  });

  it("reads nothing of the other organisation's account through the organisation context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    await makePasswordReset(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second);
    await makePasswordReset(other, { createdAt: moment, expiresAt: inAnHour });

    const answers = await inOrganisation(first, async (ctx) => ({
      other: await passwordResetMadeAfter(ctx, other.id, earlier),
      own: await passwordResetMadeAfter(ctx, own.id, earlier),
    }));

    expect(answers).toEqual({ other: false, own: true });
  });
});

describe('endOpenPasswordResets', () => {
  it("ends the account's links that are neither used nor ended, expired or not, and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const open = await makePasswordReset(account, { createdAt: moment, expiresAt: inAnHour });
    const expired = await makePasswordReset(account, { createdAt: earlier, expiresAt: earlier });
    const used = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: moment,
    });
    const ended = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      endedAt: earlier,
    });
    const sibling = await makeAccount(first);
    const siblings = await makePasswordReset(sibling, { createdAt: moment, expiresAt: inAnHour });

    const count = await inOrganisation(first, (ctx) =>
      endOpenPasswordResets(ctx, account.id, later),
    );

    expect(count).toBe(2);
    const ends = Object.fromEntries(
      (await ownerRows('password_resets', first)).map((row) => [row.id, row.ended_at]),
    );
    expect(ends).toEqual({
      [open.id]: later,
      [expired.id]: later,
      [used.id]: null,
      [ended.id]: earlier,
      [siblings.id]: null,
    });
  });

  it("ends nothing of the other organisation's account through the organisation context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const ownLink = await makePasswordReset(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second);
    await makePasswordReset(other, { createdAt: moment, expiresAt: inAnHour });
    const before = await ownerRows('password_resets', second);

    const counts = await inOrganisation(first, async (ctx) => [
      await endOpenPasswordResets(ctx, other.id, later),
      await endOpenPasswordResets(ctx, own.id, later),
    ]);

    expect(counts).toEqual([0, 1]);
    expect(await ownerRows('password_resets', second)).toEqual(before);
    expect(await ownerRows('password_resets', first)).toEqual([
      expect.objectContaining({ id: ownLink.id, ended_at: later }),
    ]);
  });
});

describe('consumePasswordReset', () => {
  it('marks a link used at the time given, once, and answers whether this call used it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const link = await makePasswordReset(account, { createdAt: moment, expiresAt: inAnHour });

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumePasswordReset(ctx, link.id, moment),
      await consumePasswordReset(ctx, link.id, later),
    ]);

    expect(consumed).toEqual([true, false]);
    expect(await ownerRows('password_resets', first)).toEqual([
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
    const account = await makeAccount(first);
    const link = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      ...fields,
    });
    const before = await ownerRows('password_resets', first);

    const consumed = await inOrganisation(first, (ctx) =>
      consumePasswordReset(ctx, link.id, moment),
    );

    expect(consumed).toBe(false);
    expect(await ownerRows('password_resets', first)).toEqual(before);
  });

  it('uses a link one millisecond before its expiry', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);
    const link = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: new Date(moment.getTime() + 1),
    });

    const consumed = await inOrganisation(first, (ctx) =>
      consumePasswordReset(ctx, link.id, moment),
    );

    expect(consumed).toBe(true);
  });

  it("uses nothing of the other organisation's link through the organisation context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const ownLink = await makePasswordReset(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second);
    const otherLink = await makePasswordReset(other, { createdAt: moment, expiresAt: inAnHour });
    const before = await ownerRows('password_resets', second);

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumePasswordReset(ctx, otherLink.id, moment),
      await consumePasswordReset(ctx, ownLink.id, moment),
    ]);

    expect(consumed).toEqual([false, true]);
    expect(await ownerRows('password_resets', second)).toEqual(before);
    expect(await ownerRows('password_resets', first)).toEqual([
      expect.objectContaining({ id: ownLink.id, used_at: moment }),
    ]);
  });
});
