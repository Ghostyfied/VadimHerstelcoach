import { describe, expect, it } from 'vitest';
import { inHostContext, inOrganisation, ownerRows } from '../../test-support/databases.ts';
import { makeAccount, makeRecoveryCode, twoOrganisations } from '../../test-support/factories.ts';
import { newRecoveryCode, recoveryCodeHash } from './hashing.ts';
import {
  consumeRecoveryCode,
  deleteRecoveryCodes,
  insertRecoveryCodes,
} from './recovery-codes.data.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const later = new Date('2026-12-11T09:05:00.000Z');

const practitioner = { role: 'practitioner' } as const;

/** The recovery codes of an organisation, by id: account, hash and use. */
async function codesOf(organisation: { readonly id: string }) {
  const rows = await ownerRows('recovery_codes', organisation);
  return Object.fromEntries(
    rows.map((row) => [row.id, { account: row.account_id, used: row.used_at }]),
  );
}

describe('insertRecoveryCodes', () => {
  it("stores the hashes given as unused codes of the account in the context's organisation, and answers how many", async () => {
    const [first, second] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const hashes = [newRecoveryCode(), newRecoveryCode()].map(recoveryCodeHash);

    const count = await inOrganisation(first, (ctx) =>
      insertRecoveryCodes(ctx, first.id, account.id, hashes),
    );

    expect(count).toBe(2);
    const rows = await ownerRows('recovery_codes', first);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining(
        hashes.map((codeHash) => ({
          id: expect.any(String),
          organisation_id: first.id,
          account_id: account.id,
          code_hash: codeHash,
          used_at: null,
        })),
      ),
    );
    expect(await ownerRows('recovery_codes', second)).toEqual([]);
  });

  it('refuses codes for the other organisation from this context, and stores none of them', async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, practitioner);

    const refused = inOrganisation(first, (ctx) =>
      insertRecoveryCodes(ctx, second.id, other.id, [recoveryCodeHash(newRecoveryCode())]),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('recovery_codes', second)).toEqual([]);
  });

  it('stores nothing, and sends no statement that could fail, for no hashes', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);

    const count = await inOrganisation(first, (ctx) =>
      insertRecoveryCodes(ctx, first.id, account.id, []),
    );

    expect(count).toBe(0);
    expect(await ownerRows('recovery_codes', first)).toEqual([]);
  });
});

describe('deleteRecoveryCodes', () => {
  it("removes every code of the account, used or not, and answers how many; another account's stay", async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    await makeRecoveryCode(account);
    await makeRecoveryCode(account, { usedAt: earlier });
    const sibling = await makeAccount(first, practitioner);
    const siblings = await makeRecoveryCode(sibling);

    const count = await inOrganisation(first, (ctx) => deleteRecoveryCodes(ctx, account.id));

    expect(count).toBe(2);
    expect(await codesOf(first)).toEqual({ [siblings.id]: { account: sibling.id, used: null } });
  });

  it("removes nothing of the other organisation's account from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    await makeRecoveryCode(own);
    const other = await makeAccount(second, practitioner);
    await makeRecoveryCode(other);
    const before = await ownerRows('recovery_codes', second);

    const counts = await inOrganisation(first, async (ctx) => [
      await deleteRecoveryCodes(ctx, other.id),
      await deleteRecoveryCodes(ctx, own.id),
    ]);

    expect(counts).toEqual([0, 1]);
    expect(await ownerRows('recovery_codes', second)).toEqual(before);
    expect(await ownerRows('recovery_codes', first)).toEqual([]);
  });

  it("removes under a host context the codes of the one account named, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    await makeRecoveryCode(own);
    const sibling = await makeAccount(first, practitioner);
    const siblings = await makeRecoveryCode(sibling);
    await makeRecoveryCode(await makeAccount(second, practitioner));
    const before = await ownerRows('recovery_codes', second);

    const count = await inHostContext((ctx) => deleteRecoveryCodes(ctx, own.id));

    expect(count).toBe(1);
    expect(await ownerRows('recovery_codes', second)).toEqual(before);
    expect(await codesOf(first)).toEqual({ [siblings.id]: { account: sibling.id, used: null } });
  });
});

describe('consumeRecoveryCode', () => {
  it('marks an unused code of the account used at the time given, once, and answers whether this call used it', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const code = await makeRecoveryCode(account);

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumeRecoveryCode(ctx, account.id, recoveryCodeHash(code.code), moment),
      await consumeRecoveryCode(ctx, account.id, recoveryCodeHash(code.code), later),
    ]);

    expect(consumed).toEqual([true, false]);
    expect(await codesOf(first)).toEqual({ [code.id]: { account: account.id, used: moment } });
  });

  it('finds a code typed in lower case with the separators the screen shows', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const code = await makeRecoveryCode(account, { code: 'ABCDEFGHJKMNPQRS' });

    const consumed = await inOrganisation(first, (ctx) =>
      consumeRecoveryCode(ctx, account.id, recoveryCodeHash('abcd-efgh jkmn-pqrs'), moment),
    );

    expect(consumed).toBe(true);
    expect(await codesOf(first)).toEqual({ [code.id]: { account: account.id, used: moment } });
  });

  it.each([
    ['a code already used', { usedAt: earlier }, 'own'],
    ["another account's code", {}, 'sibling'],
  ] as const)('uses nothing for %s', async (_what, fields, whose) => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, practitioner);
    const sibling = await makeAccount(first, practitioner);
    const code = await makeRecoveryCode(whose === 'own' ? account : sibling, fields);
    const before = await ownerRows('recovery_codes', first);

    const consumed = await inOrganisation(first, (ctx) =>
      consumeRecoveryCode(ctx, account.id, recoveryCodeHash(code.code), moment),
    );

    expect(consumed).toBe(false);
    expect(await ownerRows('recovery_codes', first)).toEqual(before);
  });

  it("uses nothing of the other organisation's code from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, practitioner);
    const ownCode = await makeRecoveryCode(own);
    const other = await makeAccount(second, practitioner);
    const otherCode = await makeRecoveryCode(other);
    const before = await ownerRows('recovery_codes', second);

    const consumed = await inOrganisation(first, async (ctx) => [
      await consumeRecoveryCode(ctx, other.id, recoveryCodeHash(otherCode.code), moment),
      await consumeRecoveryCode(ctx, own.id, recoveryCodeHash(ownCode.code), moment),
    ]);

    expect(consumed).toEqual([false, true]);
    expect(await ownerRows('recovery_codes', second)).toEqual(before);
  });
});
