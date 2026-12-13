import { describe, expect, it } from 'vitest';
import {
  inHostContext,
  inOrganisation,
  ownerRows,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, twoOrganisations } from '../../test-support/factories.ts';
import type { OrganisationContext } from '../db/database.ts';
import {
  acceptAuthenticatorStep,
  activateInvitedAccount,
  clearSecondStep,
  confirmSecondStep,
  findOwner,
  insertInvitedAccount,
  lockAccount,
  lockAccountWithPasswordHash,
  lockAccountWithSecondStep,
  type NewAccountRow,
  setAccountEmail,
  setAccountLanguage,
  setAccountState,
  setActiveAccountPassword,
  storeSecondStepSecret,
} from './accounts.data.ts';

const newAccount = (email: string): NewAccountRow => ({
  email,
  name: 'Kim Proef',
  role: 'practitioner',
  roleLabel: 'strength_trainer',
  language: 'en',
  isOwner: false,
});

/**
 * What a change to the account's row from another connection meets while `lock` holds the row
 * in a transaction: the error it gives up with after 200 ms.
 */
async function changeMeanwhile(
  organisation: { readonly id: string },
  accountId: string,
  lock: (ctx: OrganisationContext) => Promise<unknown>,
): Promise<unknown> {
  const client = await workerOwnerPool().connect();
  try {
    return await inOrganisation(organisation, async (ctx) => {
      await lock(ctx);
      await client.query("set lock_timeout = '200ms'");
      return client.query("update accounts set state = 'withdrawn' where id = $1", [accountId]);
    }).catch((error: unknown) => error);
  } finally {
    await client.query('reset lock_timeout');
    client.release();
  }
}

describe('lockAccount', () => {
  it("reads the organisation, state, role, owner mark and second step of its own organisation's account, without its password hash, and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, {
      role: 'practitioner',
      isOwner: true,
      state: 'active',
      passwordHash: '$argon2id$stand-in',
    });
    const other = await makeAccount(second, { role: 'practitioner' });

    const read = await inOrganisation(first, async (ctx) => ({
      other: await lockAccount(ctx, other.id),
      own: await lockAccount(ctx, own.id),
    }));

    expect(read).toEqual({
      other: null,
      own: {
        organisationId: first.id,
        state: 'active',
        role: 'practitioner',
        isOwner: true,
        secondStepConfirmed: false,
      },
    });
  });

  it('reads a confirmed second step as confirmed', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, {
      role: 'practitioner',
      secondStep: { secret: 'JBSWY3DPEHPK3PXP', confirmedAt: new Date('2026-12-01T09:00:00Z') },
    });

    const read = await inOrganisation(first, (ctx) => lockAccount(ctx, account.id));

    expect(read).toMatchObject({ secondStepConfirmed: true });
  });

  it("reads under a host context the account of the id given, with its own organisation's id", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second);

    const read = await inHostContext(async (ctx) => [
      await lockAccount(ctx, own.id),
      await lockAccount(ctx, other.id),
    ]);

    const unset = { isOwner: false, secondStepConfirmed: false };
    expect(read).toEqual([
      { organisationId: first.id, state: 'invited', role: 'client', ...unset },
      { organisationId: second.id, state: 'active', role: 'client', ...unset },
    ]);
  });

  it('holds the row until its transaction ends, so a change from elsewhere waits', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);

    const changed = await changeMeanwhile(first, account.id, (ctx) => lockAccount(ctx, account.id));

    expect(changed).toMatchObject({ code: '55P03' });
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, state: 'active' }),
    ]);
  });
});

describe('lockAccountWithPasswordHash', () => {
  it("reads what lockAccount reads and the stored password hash beside it, for its own organisation's account and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { passwordHash: '$argon2id$stand-in' });
    const without = await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second, { passwordHash: '$argon2id$elsewhere' });

    const read = await inOrganisation(first, async (ctx) => ({
      other: await lockAccountWithPasswordHash(ctx, other.id),
      own: await lockAccountWithPasswordHash(ctx, own.id),
      without: await lockAccountWithPasswordHash(ctx, without.id),
    }));

    const shared = {
      organisationId: first.id,
      role: 'client',
      isOwner: false,
      secondStepConfirmed: false,
    };
    expect(read).toEqual({
      other: null,
      own: { ...shared, state: 'active', passwordHash: '$argon2id$stand-in' },
      without: { ...shared, state: 'invited', passwordHash: null },
    });
  });

  it('holds the row until its transaction ends, as lockAccount does', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);

    const changed = await changeMeanwhile(first, account.id, (ctx) =>
      lockAccountWithPasswordHash(ctx, account.id),
    );

    expect(changed).toMatchObject({ code: '55P03' });
  });
});

describe('setAccountState', () => {
  it("changes nothing of the other organisation's account, by the same call that changes its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const before = await ownerRows('accounts', second);

    await inOrganisation(first, async (ctx) => {
      await setAccountState(ctx, other.id, 'deactivated');
      await setAccountState(ctx, own.id, 'deactivated');
    });

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: own.id, state: 'deactivated' }),
    ]);
  });
});

describe('insertInvitedAccount', () => {
  it("stores an invited account in the context's organisation and refuses one for the other organisation", async () => {
    const [first, second] = await twoOrganisations();

    const inserted = await inOrganisation(first, (ctx) =>
      insertInvitedAccount(ctx, first.id, newAccount('kim@example.test')),
    );
    const refused = inOrganisation(first, (ctx) =>
      insertInvitedAccount(ctx, second.id, newAccount('other@example.test')),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await ownerRows('accounts', second)).toEqual([]);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({
        id: inserted.id,
        organisation_id: first.id,
        email: 'kim@example.test',
        name: 'Kim Proef',
        role: 'practitioner',
        role_label: 'strength_trainer',
        language: 'en',
        is_owner: false,
        state: 'invited',
        password_hash: null,
        second_step_secret: null,
      }),
    ]);
  });

  it('stores under a host context, with two organisations present, in the organisation whose id it was given', async () => {
    const [first, second] = await twoOrganisations();
    const before = await ownerRows('accounts', first);

    const inserted = await inHostContext((ctx) =>
      insertInvitedAccount(ctx, second.id, { ...newAccount('owner@example.test'), isOwner: true }),
    );

    expect(await ownerRows('accounts', first)).toEqual(before);
    expect(await ownerRows('accounts', second)).toEqual([
      expect.objectContaining({
        id: inserted.id,
        organisation_id: second.id,
        is_owner: true,
        state: 'invited',
      }),
    ]);
  });
});

describe('activateInvitedAccount', () => {
  it("sets the password and makes an invited account active, and changes nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second, { state: 'invited' });
    const before = await ownerRows('accounts', second);

    const activated = await inOrganisation(first, async (ctx) => [
      await activateInvitedAccount(ctx, other.id, '$argon2id$stand-in'),
      await activateInvitedAccount(ctx, own.id, '$argon2id$stand-in'),
    ]);

    expect(activated).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: own.id, state: 'active', password_hash: '$argon2id$stand-in' }),
    ]);
  });

  it.each(['active', 'withdrawn', 'deactivated'] as const)(
    'changes nothing of an account that is %s',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, { state, passwordHash: '$argon2id$earlier' });
      const before = await ownerRows('accounts', first);

      const activated = await inOrganisation(first, (ctx) =>
        activateInvitedAccount(ctx, account.id, '$argon2id$stand-in'),
      );

      expect(activated).toBe(false);
      expect(await ownerRows('accounts', first)).toEqual(before);
    },
  );
});

describe('setActiveAccountPassword', () => {
  it("sets the password hash of an active account, and changes nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { passwordHash: '$argon2id$earlier' });
    const other = await makeAccount(second, { passwordHash: '$argon2id$elsewhere' });
    const before = await ownerRows('accounts', second);

    const set = await inOrganisation(first, async (ctx) => [
      await setActiveAccountPassword(ctx, other.id, '$argon2id$stand-in'),
      await setActiveAccountPassword(ctx, own.id, '$argon2id$stand-in'),
    ]);

    expect(set).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: own.id, state: 'active', password_hash: '$argon2id$stand-in' }),
    ]);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'changes nothing of an account that is %s',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, { state, passwordHash: '$argon2id$earlier' });
      const before = await ownerRows('accounts', first);

      const set = await inOrganisation(first, (ctx) =>
        setActiveAccountPassword(ctx, account.id, '$argon2id$stand-in'),
      );

      expect(set).toBe(false);
      expect(await ownerRows('accounts', first)).toEqual(before);
    },
  );
});

describe('setAccountLanguage', () => {
  it("changes the language of its own organisation's account, no other account's, and nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { language: 'nl' });
    const sibling = await makeAccount(first, { language: 'nl' });
    const other = await makeAccount(second, { language: 'nl' });
    const before = await ownerRows('accounts', second);

    await inOrganisation(first, async (ctx) => {
      await setAccountLanguage(ctx, other.id, 'en');
      await setAccountLanguage(ctx, own.id, 'en');
    });

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: own.id, language: 'en' }),
        expect.objectContaining({ id: sibling.id, language: 'nl' }),
      ]),
    );
  });
});

describe('setAccountEmail', () => {
  it("changes the address of its own organisation's account and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    const other = await makeAccount(second, { state: 'invited' });
    const before = await ownerRows('accounts', second);

    await inOrganisation(first, async (ctx) => {
      await setAccountEmail(ctx, other.id, 'taken-over@example.test');
      await setAccountEmail(ctx, own.id, 'corrected@example.test');
    });

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: own.id, email: 'corrected@example.test' }),
    ]);
  });

  it('changes under a host context the one account named, and nothing of the other organisation', async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { state: 'invited' });
    await makeAccount(second, { state: 'invited' });
    const before = await ownerRows('accounts', second);

    await inHostContext((ctx) => setAccountEmail(ctx, own.id, 'corrected@example.test'));

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: own.id, email: 'corrected@example.test' }),
    ]);
  });
});

const moment = new Date('2026-12-11T09:00:00.000Z');
const confirmedAt = new Date('2026-12-01T09:00:00.000Z');
// Stand-ins for an encrypted secret: these functions store and compare bytes, never decrypt them.
const storedSecret = Buffer.alloc(60, 7);
const otherSecret = Buffer.alloc(60, 8);

/** A practitioner with a stored secret, unconfirmed unless `confirmed`, and a last accepted step. */
function withSecret(
  organisation: { readonly id: string },
  { confirmed = false, lastStep = null }: { confirmed?: boolean; lastStep?: number | null } = {},
) {
  return makeAccount(organisation, {
    role: 'practitioner',
    secondStepSecret: storedSecret,
    secondStepKeyId: 'local-1',
    secondStepConfirmedAt: confirmed ? confirmedAt : null,
    secondStepLastCounter: lastStep,
  });
}

/** The four second-step columns of one account, as the owner sees them. */
async function secondStepOf(organisation: { readonly id: string }, accountId: string) {
  const row = (await ownerRows('accounts', organisation)).find((one) => one.id === accountId);
  return {
    secret: row?.second_step_secret,
    keyId: row?.second_step_key_id,
    confirmedAt: row?.second_step_confirmed_at,
    lastStep: row?.second_step_last_counter,
  };
}

describe('lockAccountWithSecondStep', () => {
  it("reads what lockAccount reads and the stored secret, its key id and the last accepted step, for its own organisation's account and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await withSecret(first, { confirmed: true, lastStep: 41 });
    const other = await withSecret(second, { confirmed: true });

    const read = await inOrganisation(first, async (ctx) => ({
      other: await lockAccountWithSecondStep(ctx, other.id),
      own: await lockAccountWithSecondStep(ctx, own.id),
    }));

    expect(read).toEqual({
      other: null,
      own: {
        organisationId: first.id,
        state: 'active',
        role: 'practitioner',
        isOwner: false,
        secondStepConfirmed: true,
        secondStepSecret: storedSecret,
        secondStepKeyId: 'local-1',
        secondStepLastCounter: 41,
      },
    });
  });

  it('reads an account without a secret as having none', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    const read = await inOrganisation(first, (ctx) => lockAccountWithSecondStep(ctx, account.id));

    expect(read).toMatchObject({
      secondStepConfirmed: false,
      secondStepSecret: null,
      secondStepKeyId: null,
      secondStepLastCounter: null,
    });
  });

  it('holds the row until its transaction ends, as lockAccount does', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first);

    const changed = await changeMeanwhile(first, account.id, (ctx) =>
      lockAccountWithSecondStep(ctx, account.id),
    );

    expect(changed).toMatchObject({ code: '55P03' });
  });
});

describe('storeSecondStepSecret', () => {
  it('puts a new secret and its key id in place of an unconfirmed one and sets the last accepted step to null', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first, { lastStep: 12 });

    const stored = await inOrganisation(first, (ctx) =>
      storeSecondStepSecret(ctx, account.id, { secret: otherSecret, keyId: 'local-2' }),
    );

    expect(stored).toBe(true);
    expect(await secondStepOf(first, account.id)).toEqual({
      secret: otherSecret,
      keyId: 'local-2',
      confirmedAt: null,
      lastStep: null,
    });
  });

  it('stores a first secret for an account that had none', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    const stored = await inOrganisation(first, (ctx) =>
      storeSecondStepSecret(ctx, account.id, { secret: otherSecret, keyId: 'local-1' }),
    );

    expect(stored).toBe(true);
    expect(await secondStepOf(first, account.id)).toMatchObject({
      secret: otherSecret,
      keyId: 'local-1',
    });
  });

  it('changes nothing of an account whose second step is confirmed, and answers false', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first, { confirmed: true, lastStep: 12 });
    const before = await ownerRows('accounts', first);

    const stored = await inOrganisation(first, (ctx) =>
      storeSecondStepSecret(ctx, account.id, { secret: otherSecret, keyId: 'local-1' }),
    );

    expect(stored).toBe(false);
    expect(await ownerRows('accounts', first)).toEqual(before);
  });

  it("changes nothing of the other organisation's account from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { role: 'practitioner' });
    const other = await makeAccount(second, { role: 'practitioner' });
    const before = await ownerRows('accounts', second);

    const stored = await inOrganisation(first, async (ctx) => [
      await storeSecondStepSecret(ctx, other.id, { secret: otherSecret, keyId: 'local-1' }),
      await storeSecondStepSecret(ctx, own.id, { secret: otherSecret, keyId: 'local-1' }),
    ]);

    expect(stored).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });
});

describe('confirmSecondStep', () => {
  it('confirms at the time given and stores the accepted step, when unconfirmed and the secret is the one given', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first);

    const confirmed = await inOrganisation(first, (ctx) =>
      confirmSecondStep(ctx, account.id, { secret: storedSecret, step: 59_000_000, at: moment }),
    );

    expect(confirmed).toBe(true);
    expect(await secondStepOf(first, account.id)).toEqual({
      secret: storedSecret,
      keyId: 'local-1',
      confirmedAt: moment,
      lastStep: 59_000_000,
    });
  });

  it.each([
    ['the secret has changed since it was read', {}, otherSecret],
    ['the second step is already confirmed', { confirmed: true }, storedSecret],
  ])('changes nothing and answers false when %s', async (_why, fields, secret) => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first, fields);
    const before = await ownerRows('accounts', first);

    const confirmed = await inOrganisation(first, (ctx) =>
      confirmSecondStep(ctx, account.id, { secret, step: 59_000_000, at: moment }),
    );

    expect(confirmed).toBe(false);
    expect(await ownerRows('accounts', first)).toEqual(before);
  });

  it("changes nothing of the other organisation's account from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await withSecret(first);
    const other = await withSecret(second);
    const before = await ownerRows('accounts', second);

    const confirmed = await inOrganisation(first, async (ctx) => [
      await confirmSecondStep(ctx, other.id, { secret: storedSecret, step: 1, at: moment }),
      await confirmSecondStep(ctx, own.id, { secret: storedSecret, step: 1, at: moment }),
    ]);

    expect(confirmed).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });
});

describe('acceptAuthenticatorStep', () => {
  it('stores a step on a confirmed second step with none stored, then only a later one', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first, { confirmed: true });

    const accepted = await inOrganisation(first, async (ctx) => [
      await acceptAuthenticatorStep(ctx, account.id, 100),
      await acceptAuthenticatorStep(ctx, account.id, 100),
      await acceptAuthenticatorStep(ctx, account.id, 99),
      await acceptAuthenticatorStep(ctx, account.id, 101),
    ]);

    expect(accepted).toEqual([true, false, false, true]);
    expect(await secondStepOf(first, account.id)).toMatchObject({ lastStep: 101 });
  });

  it('stores nothing on a second step that is not confirmed', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first);
    const before = await ownerRows('accounts', first);

    const accepted = await inOrganisation(first, (ctx) =>
      acceptAuthenticatorStep(ctx, account.id, 100),
    );

    expect(accepted).toBe(false);
    expect(await ownerRows('accounts', first)).toEqual(before);
  });

  it("stores nothing on the other organisation's account from this context, and on its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await withSecret(first, { confirmed: true });
    const other = await withSecret(second, { confirmed: true });
    const before = await ownerRows('accounts', second);

    const accepted = await inOrganisation(first, async (ctx) => [
      await acceptAuthenticatorStep(ctx, other.id, 100),
      await acceptAuthenticatorStep(ctx, own.id, 100),
    ]);

    expect(accepted).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });
});

describe('clearSecondStep', () => {
  it('clears the secret, its key id, the confirmation and the last accepted step together', async () => {
    const [first] = await twoOrganisations();
    const account = await withSecret(first, { confirmed: true, lastStep: 41 });

    await inOrganisation(first, (ctx) => clearSecondStep(ctx, account.id));

    expect(await secondStepOf(first, account.id)).toEqual({
      secret: null,
      keyId: null,
      confirmedAt: null,
      lastStep: null,
    });
  });

  it("clears nothing of the other organisation's account from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await withSecret(first, { confirmed: true });
    await withSecret(second, { confirmed: true });
    const before = await ownerRows('accounts', second);

    await inOrganisation(first, async (ctx) => {
      for (const { id } of await ownerRows('accounts', second)) {
        await clearSecondStep(ctx, String(id));
      }
      await clearSecondStep(ctx, own.id);
    });

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await secondStepOf(first, own.id)).toMatchObject({ secret: null });
  });

  it('clears under a host context the one account named, and nothing of the other organisation', async () => {
    const [first, second] = await twoOrganisations();
    const own = await withSecret(first, { confirmed: true });
    const sibling = await withSecret(first, { confirmed: true });
    await withSecret(second, { confirmed: true });
    const before = await ownerRows('accounts', second);

    await inHostContext((ctx) => clearSecondStep(ctx, own.id));

    expect(await ownerRows('accounts', second)).toEqual(before);
    expect(await secondStepOf(first, own.id)).toMatchObject({ secret: null, confirmedAt: null });
    expect(await secondStepOf(first, sibling.id)).toMatchObject({
      secret: storedSecret,
      confirmedAt,
    });
  });
});

describe('findOwner', () => {
  it("finds, under a host context, the owner of the organisation named and never another organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const firstOwner = await makeAccount(first, {
      role: 'practitioner',
      isOwner: true,
      email: 'olga@example.test',
      name: 'Olga Eigenaar',
      language: 'en',
      state: 'invited',
    });
    await makeAccount(first, { role: 'practitioner' });
    const secondOwner = await makeAccount(second, { role: 'practitioner', isOwner: true });
    const before = [await ownerRows('accounts', first), await ownerRows('accounts', second)];

    const found = await inHostContext(async (ctx) => [
      await findOwner(ctx, first.id),
      await findOwner(ctx, second.id),
    ]);

    expect(found).toEqual([
      { id: firstOwner.id, email: 'olga@example.test', name: 'Olga Eigenaar', language: 'en' },
      {
        id: secondOwner.id,
        email: secondOwner.email,
        name: secondOwner.name,
        language: secondOwner.language,
      },
    ]);
    expect([await ownerRows('accounts', first), await ownerRows('accounts', second)]).toEqual(
      before,
    );
  });

  it('finds nothing for an organisation whose practitioners and clients carry no owner mark, whatever another organisation has', async () => {
    const [first, second] = await twoOrganisations();
    await makeAccount(first, { role: 'practitioner' });
    await makeAccount(first, { role: 'client' });
    await makeAccount(second, { role: 'practitioner', isOwner: true });

    expect(await inHostContext((ctx) => findOwner(ctx, first.id))).toBeNull();
  });

  it('is refused by the compiler for an organisation context', async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, async (ctx: OrganisationContext) => {
      // @ts-expect-error -- it takes the host context alone
      const misuse = () => findOwner(ctx, first.id);
      expect(misuse).toBeTypeOf('function');
    });
  });
});
