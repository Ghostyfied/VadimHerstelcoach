import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inHostContext,
  inOrganisation,
  ownerRows,
  refusedInAFailedTransaction,
  refusedWithoutAStatement,
  untilALockIsAwaited,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeSession,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from '../access/actor.ts';
import {
  authorise,
  type ClientScope,
  type ClientTeamScope,
  type OwnerScope,
  type OwnerTeamTarget,
  type PractitionerScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { NotFoundError } from '../errors.ts';
import {
  acceptAuthenticatorStep,
  activateInvitedAccount,
  changeState,
  clearSecondStep,
  clientSummaryFields,
  confirmSecondStep,
  findOwner,
  insertInvitedAccount,
  isLockedClient,
  LockedClient,
  listActivePractitioners,
  listPractitioners,
  lockAccount,
  lockAccountWithPasswordHash,
  lockAccountWithSecondStep,
  lockClient,
  type NewAccountRow,
  practitionerById,
  practitionerNames,
  recipientOf,
  reopenPractitioner,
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

const now = new Date('2026-12-13T09:00:00.000Z');
const clock = testClock(now);

function practitioner(organisation: Organisation, fields: AccountOptions = {}): Promise<Account> {
  return makeAccount(organisation, { role: 'practitioner', ...fields });
}

/** A signed-in practitioner — the owner when `owner` — whose last code was accepted at `now`. */
async function signedIn(organisation: Organisation, owner = false): Promise<Actor> {
  return actorOf(
    await signInAs(organisation, owner ? 'owner' : 'practitioner', { clock, secondStepAt: now }),
  );
}

/**
 * The message of the error `work` was refused with in a transaction of the organisation that had
 * already failed: the function's own message shows that it refused before any query, since the
 * database would have answered a query with an error of its own.
 */
async function refusedBeforeAnyQueryWith(
  organisation: Organisation,
  work: (ctx: OrganisationContext) => Promise<unknown>,
): Promise<string> {
  const refused = await refusedInAFailedTransaction(organisation, work);
  return refused instanceof Error ? refused.message : 'answered';
}

describe('practitionerById', () => {
  it("gives a practitioner's id, name, address, language, state and owner mark, in every state", async () => {
    const [first] = await twoOrganisations();
    const kim = await practitioner(first, {
      name: 'Kim Proef',
      email: 'kim@example.test',
      language: 'en',
      state: 'withdrawn',
    });
    const owner = await practitioner(first, { isOwner: true });

    const found = await inOrganisation(first, async (ctx) => [
      await practitionerById(ctx, kim.id),
      await practitionerById(ctx, owner.id),
    ]);

    expect(found).toEqual([
      {
        id: kim.id,
        name: 'Kim Proef',
        email: 'kim@example.test',
        language: 'en',
        state: 'withdrawn',
        isOwner: false,
      },
      {
        id: owner.id,
        name: owner.name,
        email: owner.email,
        language: 'nl',
        state: 'active',
        isOwner: true,
      },
    ]);
  });

  it("gives nothing for a client's id, an unknown id, or the second organisation's practitioner", async () => {
    const [first, second] = await twoOrganisations();
    const client = await makeAccount(first, { role: 'client' });
    const other = await practitioner(second);

    const found = await inOrganisation(first, async (ctx) => [
      await practitionerById(ctx, client.id),
      await practitionerById(ctx, randomUUID()),
      await practitionerById(ctx, other.id),
    ]);

    expect(found).toEqual([null, null, null]);
  });
});

describe('listPractitioners', () => {
  it("gives the owner every practitioner of the organisation in every state, by name — id, name, role label, address, state and owner mark — and no client, and nothing of the second organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const owner = await signedIn(first, true);
    const bo = await practitioner(first, {
      name: 'Bo Proef',
      email: 'bo@example.test',
      roleLabel: 'strength_trainer',
      state: 'invited',
    });
    const cas = await practitioner(first, { name: 'Cas Proef', state: 'withdrawn' });
    const dani = await practitioner(first, { name: 'Dani Proef', state: 'deactivated' });
    await makeAccount(first, { role: 'client', name: 'Anne Proef' });
    await practitioner(second, { name: 'Ab Proef' });

    const listed = await inOrganisation(first, (ctx) =>
      listPractitioners(ctx, authorise.owner(owner)),
    );

    const ownerAccount = (await ownerRows('accounts', first)).find((row) => row.is_owner === true);
    expect(listed).toEqual([
      {
        id: bo.id,
        name: 'Bo Proef',
        roleLabel: 'strength_trainer',
        email: 'bo@example.test',
        state: 'invited',
        isOwner: false,
      },
      {
        id: cas.id,
        name: 'Cas Proef',
        roleLabel: 'physio',
        email: cas.email,
        state: 'withdrawn',
        isOwner: false,
      },
      {
        id: dani.id,
        name: 'Dani Proef',
        roleLabel: 'physio',
        email: dani.email,
        state: 'deactivated',
        isOwner: false,
      },
      {
        id: owner.account.id,
        name: 'Sam Proef',
        roleLabel: 'physio',
        email: ownerAccount?.email,
        state: 'active',
        isOwner: true,
      },
    ]);
  });

  it('refuses, before any query, a copy of an owner scope and a scope of another class', async () => {
    const [first] = await twoOrganisations();
    const owner = await signedIn(first, true);
    const scopes: unknown[] = [
      { ...authorise.owner(owner) },
      authorise.ownerChange(owner, clock),
      authorise.practitioner(owner),
    ];

    const refusals = await Promise.all(
      scopes.map((scope) =>
        refusedBeforeAnyQueryWith(first, (ctx) => listPractitioners(ctx, scope as OwnerScope)),
      ),
    );

    expect(refusals).toEqual(Array(3).fill('Not an owner scope.'));
  });
});

describe('listActivePractitioners', () => {
  it("gives a practitioner every active practitioner of the organisation, the owner and themself included, by name — id, name and role label — and nothing of the second organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const asking = await signedIn(first);
    const owner = await practitioner(first, {
      name: 'Olga Eigenaar',
      isOwner: true,
      roleLabel: 'technique_analyst',
    });
    const bo = await practitioner(first, { name: 'Bo Proef', roleLabel: 'strength_trainer' });
    for (const state of ['invited', 'withdrawn', 'deactivated'] as const) {
      await practitioner(first, { name: 'Anne Proef', state });
    }
    await makeAccount(first, { role: 'client', name: 'Ab Proef' });
    await practitioner(second, { name: 'Ab Proef' });

    const listed = await inOrganisation(first, (ctx) =>
      listActivePractitioners(ctx, authorise.practitioner(asking)),
    );

    expect(listed).toEqual([
      { id: bo.id, name: 'Bo Proef', roleLabel: 'strength_trainer' },
      { id: owner.id, name: 'Olga Eigenaar', roleLabel: 'technique_analyst' },
      { id: asking.account.id, name: 'Sam Proef', roleLabel: 'physio' },
    ]);
  });

  it('refuses, before any query, a copy of a practitioner scope and a scope of another class', async () => {
    const [first] = await twoOrganisations();
    const owner = await signedIn(first, true);
    const scopes: unknown[] = [
      { ...authorise.practitioner(owner) },
      authorise.owner(owner),
      authorise.ownerChange(owner, clock),
    ];

    const refusals = await Promise.all(
      scopes.map((scope) =>
        refusedBeforeAnyQueryWith(first, (ctx) =>
          listActivePractitioners(ctx, scope as PractitionerScope),
        ),
      ),
    );

    expect(refusals).toEqual(Array(3).fill('Not a practitioner scope.'));
  });
});

describe('changeState', () => {
  it('moves an account from the state given to the other, and answers true', async () => {
    const [first] = await twoOrganisations();
    const account = await practitioner(first, { state: 'invited' });
    const sibling = await practitioner(first, { state: 'invited' });

    const changed = await inOrganisation(first, (ctx) =>
      changeState(ctx, account.id, 'invited', 'withdrawn'),
    );

    expect(changed).toBe(true);
    expect(await ownerRows('accounts', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: account.id, state: 'withdrawn' }),
        expect.objectContaining({ id: sibling.id, state: 'invited' }),
      ]),
    );
  });

  it.each(['active', 'withdrawn', 'deactivated'] as const)(
    'changes nothing of an account that is %s when it is to be moved from invited, and answers false',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await practitioner(first, { state });
      const before = await ownerRows('accounts', first);

      const changed = await inOrganisation(first, (ctx) =>
        changeState(ctx, account.id, 'invited', 'withdrawn'),
      );

      expect(changed).toBe(false);
      expect(await ownerRows('accounts', first)).toEqual(before);
    },
  );

  it("changes nothing of the second organisation's account from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await practitioner(first, { state: 'deactivated' });
    const other = await practitioner(second, { state: 'deactivated' });
    const before = await ownerRows('accounts', second);

    const changed = await inOrganisation(first, async (ctx) => [
      await changeState(ctx, other.id, 'deactivated', 'active'),
      await changeState(ctx, own.id, 'deactivated', 'active'),
    ]);

    expect(changed).toEqual([false, true]);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });
});

/** A client of the first of two organisations, a member of their team, and the owner. */
async function clientScene() {
  const [first, second] = await twoOrganisations();
  const client = await makeAccount(first, { role: 'client', name: 'Robin Proef' });
  const member = actorOf(
    await signInAs(first, 'practitioner', { clock, secondStepAt: now, memberOf: client }),
  );
  const owner = await signedIn(first, true);
  const teamScope = await inOrganisation(first, (ctx) =>
    authorise.clientAsPractitioner(ctx, member, client.id),
  );
  const ownerTarget = (clientId: string): OwnerTeamTarget => ({
    owner: authorise.ownerChange(owner, clock),
    clientId,
  });
  return { first, second, client, member, owner, teamScope, ownerTarget };
}

describe('lockClient', () => {
  it("gives a member's ClientTeamScope the locked client: the client's id, the member as the acting account, and the organisation's id read from the row", async () => {
    const { first, client, member, teamScope } = await clientScene();

    const [locked, lockedHere] = await inOrganisation(first, async (ctx) => {
      const given = await lockClient(ctx, teamScope);
      return [given, isLockedClient(given, ctx)] as const;
    });

    expect(lockedHere).toBe(true);
    expect(locked).toBeInstanceOf(LockedClient);
    expect({ ...locked }).toEqual({
      clientId: client.id,
      actingAccountId: member.account.id,
      organisationId: first.id,
    });
    expect(Object.isFrozen(locked)).toBe(true);
  });

  it("gives the owner's team target the locked client with the owner as the acting account, the owner on no team", async () => {
    const { first, client, owner, ownerTarget } = await clientScene();

    const locked = await inOrganisation(first, (ctx) => lockClient(ctx, ownerTarget(client.id)));

    expect({ ...locked }).toEqual({
      clientId: client.id,
      actingAccountId: owner.account.id,
      organisationId: first.id,
    });
  });

  it.each([
    [
      "a practitioner's id",
      async (s: Awaited<ReturnType<typeof clientScene>>) => s.member.account.id,
    ],
    [
      "the owner's own id",
      async (s: Awaited<ReturnType<typeof clientScene>>) => s.owner.account.id,
    ],
    ['an unknown id', async () => randomUUID()],
    [
      "the second organisation's client",
      async (s: Awaited<ReturnType<typeof clientScene>>) =>
        (await makeAccount(s.second, { role: 'client' })).id,
    ],
  ])("answers the owner's team target naming %s with not_found", async (_what, idOf) => {
    const s = await clientScene();
    const id = await idOf(s);

    await expect(
      inOrganisation(s.first, (ctx) => lockClient(ctx, s.ownerTarget(id))),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    ['abc', () => 'abc'],
    ['an empty text', () => ''],
    ["the client's id in upper case", (id: string) => id.toUpperCase()],
    ["the client's id in braces", (id: string) => `{${id}}`],
  ])(
    "answers the owner's team target naming %s with not_found, and sends the database no statement about it",
    async (_what, textOf) => {
      const { first, client, ownerTarget } = await clientScene();

      const refused = await refusedWithoutAStatement(first, (ctx) =>
        lockClient(ctx, ownerTarget(textOf(client.id))),
      );

      expect(refused).toBeInstanceOf(NotFoundError);
    },
  );

  it('answers a ClientTeamScope of the second organisation, used in the first, with not_found', async () => {
    const { first, second } = await clientScene();
    const otherClient = await makeAccount(second, { role: 'client' });
    const otherMember = actorOf(
      await signInAs(second, 'practitioner', { clock, memberOf: otherClient }),
    );
    const otherScope = await inOrganisation(second, (ctx) =>
      authorise.clientAsPractitioner(ctx, otherMember, otherClient.id),
    );
    const before = await ownerRows('accounts', second);

    await expect(
      inOrganisation(first, (ctx) => lockClient(ctx, otherScope)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });

  it("refuses, before any query, a real ClientScope — which may read a team, never change one — a copy of a ClientTeamScope, and an owner's target whose scope is for reading or a copy", async () => {
    const { first, client, member, owner, teamScope } = await clientScene();
    const clientScope = await inOrganisation(first, (ctx) =>
      authorise.client(ctx, member, client.id),
    );
    const clientId = client.id;
    const targets: unknown[] = [
      clientScope,
      { ...teamScope },
      { owner: authorise.owner(owner), clientId },
      { owner: { ...authorise.ownerChange(owner, clock) }, clientId },
      { clientId },
    ];

    const refusals = await Promise.all(
      targets.map((target) =>
        refusedBeforeAnyQueryWith(first, (ctx) => lockClient(ctx, target as ClientTeamScope)),
      ),
    );

    expect(refusals).toEqual([
      'A client scope may not change a team.',
      ...Array(4).fill('Not a scope of a team.'),
    ]);
  });

  it("holds the client's row until its transaction ends: a second lock of the same client, on another connection, waits for it", async () => {
    const { first, client, teamScope, ownerTarget } = await clientScene();
    let lockHeld = (): void => {};
    const held = new Promise<void>((resolve) => {
      lockHeld = resolve;
    });
    let commitTheFirst = (): void => {};
    const mayCommit = new Promise<void>((resolve) => {
      commitTheFirst = resolve;
    });
    let settled = false;

    const holding = inOrganisation(first, async (ctx) => {
      const locked = await lockClient(ctx, teamScope);
      lockHeld();
      await mayCommit;
      return locked;
    });
    // A lock that fails ends the test here rather than leaving it waiting.
    await Promise.race([held, holding]);
    const waiting = inOrganisation(first, (ctx) => lockClient(ctx, ownerTarget(client.id))).finally(
      () => {
        settled = true;
      },
    );
    await untilALockIsAwaited(() => settled);
    const settledWhileHeld = settled;
    commitTheFirst();

    expect(settledWhileHeld).toBe(false);
    expect((await holding).clientId).toBe(client.id);
    expect((await waiting).clientId).toBe(client.id);
  });

  it("locks the client the owner's team target named when it was checked: a client id that answers differently when read again changes nothing", async () => {
    const { first, client, owner } = await clientScene();
    const another = await makeAccount(first, { role: 'client' });
    const answers = [client.id, another.id];
    const shifting = {
      owner: authorise.ownerChange(owner, clock),
      get clientId(): string {
        return answers.shift() ?? another.id;
      },
    };

    const locked = await inOrganisation(first, (ctx) => lockClient(ctx, shifting));

    expect(locked.clientId).toBe(client.id);
    expect(answers).toEqual([another.id]);
  });
});

describe('clientSummaryFields', () => {
  it("gives a member's ClientScope and the client's own the client's name and state, and nothing else", async () => {
    const { first, client, member } = await clientScene();
    // The client themself, signed in: what a session of theirs would give.
    const self = actorOf({
      account: client,
      session: await makeSession(client, { expiresAt: new Date(now.getTime() + 60_000) }),
      cookie: '',
    });

    const found = await inOrganisation(first, async (ctx) => [
      await clientSummaryFields(ctx, await authorise.client(ctx, member, client.id)),
      await clientSummaryFields(ctx, await authorise.client(ctx, self, client.id)),
    ]);

    expect(found).toEqual([
      { name: 'Robin Proef', state: 'active' },
      { name: 'Robin Proef', state: 'active' },
    ]);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'gives the state of a client who is %s',
    async (state) => {
      const { first, client, member } = await clientScene();
      await workerOwnerPool().query('update accounts set state = $1 where id = $2', [
        state,
        client.id,
      ]);

      const found = await inOrganisation(first, async (ctx) =>
        clientSummaryFields(ctx, await authorise.client(ctx, member, client.id)),
      );

      expect(found).toEqual({ name: 'Robin Proef', state });
    },
  );

  it("gives nothing for a ClientScope of the second organisation's client, used in the first, and changes nothing there", async () => {
    const { first, second } = await clientScene();
    const otherClient = await makeAccount(second, { role: 'client' });
    const otherMember = actorOf(
      await signInAs(second, 'practitioner', { clock, memberOf: otherClient }),
    );
    const otherScope = await inOrganisation(second, (ctx) =>
      authorise.client(ctx, otherMember, otherClient.id),
    );
    const before = await ownerRows('accounts', second);

    const found = await inOrganisation(first, (ctx) => clientSummaryFields(ctx, otherScope));

    expect(found).toBeNull();
    expect(await ownerRows('accounts', second)).toEqual(before);
  });

  it("gives a member's ClientTeamScope the client's name and state, and nothing else", async () => {
    const { first, teamScope } = await clientScene();

    const found = await inOrganisation(first, (ctx) => clientSummaryFields(ctx, teamScope));

    expect(found).toEqual({ name: 'Robin Proef', state: 'active' });
  });

  it('refuses, before any query, a copy of a ClientScope or a ClientTeamScope, an object with the fields of either, and a scope of another class', async () => {
    const { first, client, member, owner, teamScope } = await clientScene();
    const clientScope = await inOrganisation(first, (ctx) =>
      authorise.client(ctx, member, client.id),
    );
    const scopes: unknown[] = [
      { ...clientScope },
      { clientId: client.id, viewer: 'team' },
      { ...teamScope },
      { clientId: client.id, practitionerId: member.account.id },
      authorise.practitioner(member),
      authorise.owner(owner),
    ];

    const refusals = await Promise.all(
      scopes.map((scope) =>
        refusedBeforeAnyQueryWith(first, (ctx) => clientSummaryFields(ctx, scope as ClientScope)),
      ),
    );

    expect(refusals).toEqual(Array(6).fill('Not a client scope or a client team scope.'));
  });
});

describe('practitionerNames', () => {
  it("names the organisation's practitioners among the ids, in every state, the owner included, by id", async () => {
    const { first, owner, teamScope } = await clientScene();
    const kim = await practitioner(first, { name: 'Kim Proef', state: 'deactivated' });
    const bo = await practitioner(first, { name: 'Bo Proef', state: 'withdrawn' });
    const ivo = await practitioner(first, { name: 'Ivo Proef', state: 'invited' });

    const names = await inOrganisation(first, (ctx) =>
      practitionerNames(ctx, teamScope, [kim.id, bo.id, ivo.id, owner.account.id]),
    );

    expect(names).toEqual(
      new Map([
        [kim.id, { id: kim.id, name: 'Kim Proef' }],
        [bo.id, { id: bo.id, name: 'Bo Proef' }],
        [ivo.id, { id: ivo.id, name: 'Ivo Proef' }],
        [owner.account.id, { id: owner.account.id, name: 'Sam Proef' }],
      ]),
    );
  });

  it("leaves out a client's id, the second organisation's practitioner, an unknown id and a repeated id, naming the rest once", async () => {
    const { first, second, client, teamScope } = await clientScene();
    const kim = await practitioner(first, { name: 'Kim Proef' });
    const anotherClient = await makeAccount(first, { role: 'client', name: 'Ab Proef' });
    const elsewhere = await practitioner(second, { name: 'Els Proef' });

    const names = await inOrganisation(first, (ctx) =>
      practitionerNames(ctx, teamScope, [
        client.id,
        anotherClient.id,
        elsewhere.id,
        randomUUID(),
        kim.id,
        kim.id,
      ]),
    );

    expect(names).toEqual(new Map([[kim.id, { id: kim.id, name: 'Kim Proef' }]]));
  });

  it.each([
    ['no ids', () => []],
    ['texts that are no id in the database form', (id: string) => ['abc', '', id.toUpperCase()]],
  ])('answers an empty map for %s, sending the database no statement', async (_what, idsOf) => {
    const { first, teamScope } = await clientScene();
    const kim = await practitioner(first, { name: 'Kim Proef' });
    let answered: unknown;

    const refused = await refusedInAFailedTransaction(first, async (ctx) => {
      answered = await practitionerNames(ctx, teamScope, idsOf(kim.id));
    });

    expect(refused).toBeUndefined();
    expect(answered).toEqual(new Map());
  });

  it('refuses, before any query, a copy of a ClientTeamScope, an object with its fields, and a scope of another class', async () => {
    const { first, client, member, owner, teamScope } = await clientScene();
    const kim = await practitioner(first, { name: 'Kim Proef' });
    const clientScope = await inOrganisation(first, (ctx) =>
      authorise.client(ctx, member, client.id),
    );
    const scopes: unknown[] = [
      { ...teamScope },
      { clientId: client.id, practitionerId: member.account.id },
      clientScope,
      authorise.practitioner(member),
      authorise.owner(owner),
    ];

    const refusals = await Promise.all(
      scopes.map((scope) =>
        refusedBeforeAnyQueryWith(first, (ctx) =>
          practitionerNames(ctx, scope as ClientTeamScope, [kim.id]),
        ),
      ),
    );

    expect(refusals).toEqual(Array(5).fill('Not a client team scope.'));
  });
});

describe('LockedClient', () => {
  it('is told from a copy and from an object with its fields, and cannot be made by constructing the class', async () => {
    const { first, teamScope } = await clientScene();
    const refusal = 'Only lockClient makes a locked client.';

    await inOrganisation(first, async (ctx) => {
      const locked = await lockClient(ctx, teamScope);
      const { clientId, actingAccountId, organisationId } = locked;

      expect(isLockedClient(locked, ctx)).toBe(true);
      expect(isLockedClient({ ...locked }, ctx)).toBe(false);
      expect(isLockedClient({ clientId, actingAccountId, organisationId }, ctx)).toBe(false);
      expect(isLockedClient(Object.create(LockedClient.prototype), ctx)).toBe(false);
      expect(isLockedClient(teamScope, ctx)).toBe(false);
      expect(isLockedClient(null, ctx)).toBe(false);
      expect(() =>
        Reflect.construct(LockedClient, [ctx.tx, clientId, actingAccountId, organisationId]),
      ).toThrow(refusal);
      expect(() =>
        Reflect.construct(LockedClient, [
          Symbol('lockClient'),
          ctx.tx,
          clientId,
          actingAccountId,
          organisationId,
        ]),
      ).toThrow(refusal);
      // @ts-expect-error -- an object with a locked client's fields is not a LockedClient
      const written: LockedClient = { clientId, actingAccountId, organisationId };
      expect(isLockedClient(written, ctx)).toBe(false);
    });
  });

  it('is a locked client only in the transaction that holds its lock: one kept from an earlier transaction, or given in another one still open, is refused', async () => {
    const { first, client, teamScope, ownerTarget } = await clientScene();
    const stale = await inOrganisation(first, (ctx) => lockClient(ctx, teamScope));

    const [staleHere, ownHere, ownInTheOther] = await inOrganisation(first, async (ctx) => {
      const own = await lockClient(ctx, ownerTarget(client.id));
      // A transaction of its own, on another connection, that locks nothing.
      const inTheOther = await inOrganisation(first, async (other) => isLockedClient(own, other));
      return [isLockedClient(stale, ctx), isLockedClient(own, ctx), inTheOther] as const;
    });

    expect({ ...stale }).toMatchObject({ clientId: client.id });
    expect(staleHere).toBe(false);
    expect(ownHere).toBe(true);
    expect(ownInTheOther).toBe(false);
  });
});

describe('reopenPractitioner', () => {
  const again = { name: 'Kim Terug', roleLabel: 'technique_analyst', language: 'en' } as const;
  const plantedSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  it("makes the withdrawn practitioner with the address invited again with the name, role label and language given, changes nothing else, and answers the account's id", async () => {
    const [first] = await twoOrganisations();
    const kim = await practitioner(first, {
      name: 'Kim Proef',
      email: 'kim@example.test',
      roleLabel: 'physio',
      language: 'nl',
      state: 'withdrawn',
    });
    const sibling = await practitioner(first, { state: 'withdrawn' });
    const before = await ownerRows('accounts', first);

    const reopened = await inOrganisation(first, (ctx) =>
      reopenPractitioner(ctx, 'kim@example.test', again),
    );

    expect(reopened).toBe(kim.id);
    expect(await ownerRows('accounts', first)).toEqual(
      before.map((row) =>
        row.id === kim.id
          ? {
              ...row,
              name: 'Kim Terug',
              role_label: 'technique_analyst',
              language: 'en',
              state: 'invited',
            }
          : row,
      ),
    );
    expect((await ownerRows('accounts', first)).find((row) => row.id === sibling.id)).toEqual(
      expect.objectContaining({ state: 'withdrawn', name: sibling.name }),
    );
  });

  it.each([
    ['a practitioner who is invited', { role: 'practitioner', state: 'invited' }],
    ['a practitioner who is active', { role: 'practitioner', state: 'active' }],
    ['a practitioner who is deactivated', { role: 'practitioner', state: 'deactivated' }],
    ['a client who is withdrawn', { role: 'client', state: 'withdrawn' }],
  ] as const)('changes nothing of %s, and answers null', async (_who, fields) => {
    const [first] = await twoOrganisations();
    await makeAccount(first, { ...fields, email: 'kim@example.test' });
    const before = await ownerRows('accounts', first);

    const reopened = await inOrganisation(first, (ctx) =>
      reopenPractitioner(ctx, 'kim@example.test', again),
    );

    expect(reopened).toBeNull();
    expect(await ownerRows('accounts', first)).toEqual(before);
  });

  it.each([
    ['the owner mark', { isOwner: true }],
    ['a password', { password: 'een lang genoeg wachtwoord' }],
    ['a second-step secret', { secondStep: { secret: plantedSecret, confirmedAt: now } }],
  ] as const)(
    'changes nothing of a withdrawn practitioner that carries %s, and answers null',
    async (_what, planted) => {
      const [first] = await twoOrganisations();
      await practitioner(first, { ...planted, email: 'kim@example.test', state: 'withdrawn' });
      const before = await ownerRows('accounts', first);

      const reopened = await inOrganisation(first, (ctx) =>
        reopenPractitioner(ctx, 'kim@example.test', again),
      );

      expect(reopened).toBeNull();
      expect(await ownerRows('accounts', first)).toEqual(before);
    },
  );

  it('answers null for an address no account has, and for another form of the address than the stored one', async () => {
    const [first] = await twoOrganisations();
    await practitioner(first, { email: 'kim@example.test', state: 'withdrawn' });
    const before = await ownerRows('accounts', first);

    const reopened = await inOrganisation(first, async (ctx) => [
      await reopenPractitioner(ctx, 'nobody@example.test', again),
      await reopenPractitioner(ctx, 'Kim@Example.test', again),
      await reopenPractitioner(ctx, ' kim@example.test', again),
    ]);

    expect(reopened).toEqual([null, null, null]);
    expect(await ownerRows('accounts', first)).toEqual(before);
  });

  it("changes nothing of the second organisation's withdrawn practitioner from this context, and its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await practitioner(first, { email: 'kim@example.test', state: 'withdrawn' });
    await practitioner(second, { email: 'bo@example.test', state: 'withdrawn' });
    const before = await ownerRows('accounts', second);

    const reopened = await inOrganisation(first, async (ctx) => [
      await reopenPractitioner(ctx, 'bo@example.test', again),
      await reopenPractitioner(ctx, 'kim@example.test', again),
    ]);

    expect(reopened).toEqual([null, own.id]);
    expect(await ownerRows('accounts', second)).toEqual(before);
  });
});

describe('recipientOf', () => {
  it("gives the address as stored, the name and the language of the organisation's account, and nothing of the second organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const robin = await makeAccount(first, {
      email: 'robin@example.test',
      name: 'Robin Proef',
      language: 'en',
      state: 'invited',
    });
    const other = await makeAccount(second, { state: 'invited' });

    const found = await inOrganisation(first, async (ctx) => [
      await recipientOf(ctx, robin.id),
      await recipientOf(ctx, other.id),
    ]);

    expect(found).toEqual([
      { email: 'robin@example.test', name: 'Robin Proef', language: 'en' },
      null,
    ]);
  });

  it('gives under a host context the one account named', async () => {
    const [first, second] = await twoOrganisations();
    await makeAccount(first, { name: 'Robin Proef' });
    const other = await makeAccount(second, {
      email: 'bo@example.test',
      name: 'Bo Proef',
      language: 'nl',
    });

    expect(await inHostContext((ctx) => recipientOf(ctx, other.id))).toEqual({
      email: 'bo@example.test',
      name: 'Bo Proef',
      language: 'nl',
    });
  });
});
