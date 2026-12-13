import { describe, expect, it } from 'vitest';
import { inHostContext, inOrganisation, ownerRows } from '../../test-support/databases.ts';
import { makeAccount, makeSecondStepLink, twoOrganisations } from '../../test-support/factories.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import {
  consumeSecondStepLink,
  endOpenSecondStepLinks,
  insertSecondStepLink,
  secondStepLinkMadeAfter,
} from './second-step-links.data.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');
const inAnHour = new Date('2026-12-11T10:00:00.000Z');

const practitioner = { role: 'practitioner' } as const;

describe('insertSecondStepLink', () => {
  it("stores a link in the context's organisation and refuses one for the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    const other = await makeAccount(second, practitioner);
    const ownValues = {
      accountId: own.id,
      tokenHash: tokenHash(newToken()),
      createdAt: moment,
      expiresAt: inAnHour,
    };

    const inserted = await inOrganisation(first, (ctx) =>
      insertSecondStepLink(ctx, first.id, ownValues),
    );
    const refused = inOrganisation(first, (ctx) =>
      insertSecondStepLink(ctx, second.id, { ...ownValues, accountId: other.id }),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('second_step_links', second)).toEqual([]);
    expect(await ownerRows('second_step_links', first)).toEqual([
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

describe('secondStepLinkMadeAfter', () => {
  it('answers whether a link of the account, in whatever state, was made after the time given', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    await makeSecondStepLink(account, {
      createdAt: moment,
      expiresAt: inAnHour,
      usedAt: later,
      endedAt: later,
    });
    const sibling = await makeAccount(first, practitioner);
    await makeSecondStepLink(sibling, { createdAt: later, expiresAt: inAnHour });

    const answers = await inOrganisation(first, async (ctx) => [
      await secondStepLinkMadeAfter(ctx, account.id, earlier),
      await secondStepLinkMadeAfter(ctx, account.id, new Date(moment.getTime() - 1)),
      await secondStepLinkMadeAfter(ctx, account.id, moment),
    ]);

    expect(answers).toEqual([true, true, false]);
  });

  it("reads nothing of the other organisation's account through the organisation context", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    await makeSecondStepLink(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second, practitioner);
    await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });

    const answers = await inOrganisation(first, async (ctx) => ({
      other: await secondStepLinkMadeAfter(ctx, other.id, earlier),
      own: await secondStepLinkMadeAfter(ctx, own.id, earlier),
    }));

    expect(answers).toEqual({ other: false, own: true });
  });
});

describe('endOpenSecondStepLinks', () => {
  it("ends the account's links that are neither used nor ended, expired or not, and answers how many", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const open = await makeSecondStepLink(account, { createdAt: moment, expiresAt: inAnHour });
    const expired = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: earlier });
    const used = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: moment,
    });
    const ended = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      endedAt: earlier,
    });
    const sibling = await makeAccount(first, practitioner);
    const siblings = await makeSecondStepLink(sibling, { createdAt: moment, expiresAt: inAnHour });

    const count = await inOrganisation(first, (ctx) =>
      endOpenSecondStepLinks(ctx, account.id, later),
    );

    expect(count).toBe(2);
    const ends = Object.fromEntries(
      (await ownerRows('second_step_links', first)).map((row) => [row.id, row.ended_at]),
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
    const own = await makeAccount(first, practitioner);
    const ownLink = await makeSecondStepLink(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second, practitioner);
    await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });
    const before = await ownerRows('second_step_links', second);

    const counts = await inOrganisation(first, async (ctx) => [
      await endOpenSecondStepLinks(ctx, other.id, later),
      await endOpenSecondStepLinks(ctx, own.id, later),
    ]);

    expect(counts).toEqual([0, 1]);
    expect(await ownerRows('second_step_links', second)).toEqual(before);
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: ownLink.id, ended_at: later }),
    ]);
  });

  it("ends under a host context the open links of the one account named, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    const ownLink = await makeSecondStepLink(own, { createdAt: moment, expiresAt: inAnHour });
    const sibling = await makeAccount(first, practitioner);
    const siblings = await makeSecondStepLink(sibling, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second, practitioner);
    await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });
    const before = await ownerRows('second_step_links', second);

    const count = await inHostContext((ctx) => endOpenSecondStepLinks(ctx, own.id, later));

    expect(count).toBe(1);
    expect(await ownerRows('second_step_links', second)).toEqual(before);
    const ends = Object.fromEntries(
      (await ownerRows('second_step_links', first)).map((row) => [row.id, row.ended_at]),
    );
    expect(ends).toEqual({ [ownLink.id]: later, [siblings.id]: null });
  });
});

describe('consumeSecondStepLink', () => {
  it('marks a link used at the time given, once, and answers whether this call used it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const link = await makeSecondStepLink(account, { createdAt: moment, expiresAt: inAnHour });

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumeSecondStepLink(ctx, link.id, moment),
      await consumeSecondStepLink(ctx, link.id, later),
    ]);

    expect(consumed).toEqual([true, false]);
    expect(await ownerRows('second_step_links', first)).toEqual([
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
    const account = await makeAccount(first, practitioner);
    const link = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      ...fields,
    });
    const before = await ownerRows('second_step_links', first);

    const consumed = await inOrganisation(first, (ctx) =>
      consumeSecondStepLink(ctx, link.id, moment),
    );

    expect(consumed).toBe(false);
    expect(await ownerRows('second_step_links', first)).toEqual(before);
  });

  it('uses a link one millisecond before its expiry', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const link = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: new Date(moment.getTime() + 1),
    });

    const consumed = await inOrganisation(first, (ctx) =>
      consumeSecondStepLink(ctx, link.id, moment),
    );

    expect(consumed).toBe(true);
  });

  it("uses nothing of the other organisation's link through the organisation context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    const ownLink = await makeSecondStepLink(own, { createdAt: moment, expiresAt: inAnHour });
    const other = await makeAccount(second, practitioner);
    const otherLink = await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });
    const before = await ownerRows('second_step_links', second);

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumeSecondStepLink(ctx, otherLink.id, moment),
      await consumeSecondStepLink(ctx, ownLink.id, moment),
    ]);

    expect(consumed).toEqual([false, true]);
    expect(await ownerRows('second_step_links', second)).toEqual(before);
  });
});
