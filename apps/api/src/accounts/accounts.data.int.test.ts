import { describe, expect, it } from 'vitest';
import {
  inHostContext,
  inOrganisation,
  ownerRows,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, twoOrganisations } from '../../test-support/factories.ts';
import {
  activateInvitedAccount,
  insertInvitedAccount,
  lockAccount,
  lockAccountWithPasswordHash,
  type NewAccountRow,
  setAccountEmail,
  setAccountState,
} from './accounts.data.ts';

const newAccount = (email: string): NewAccountRow => ({
  email,
  name: 'Kim Proef',
  role: 'practitioner',
  roleLabel: 'strength_trainer',
  language: 'en',
  isOwner: false,
});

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
    const client = await workerOwnerPool().connect();
    try {
      const changed = await inOrganisation(first, async (ctx) => {
        await lockAccount(ctx, account.id);
        await client.query("set lock_timeout = '200ms'");
        return client.query("update accounts set state = 'withdrawn' where id = $1", [account.id]);
      }).catch((error: unknown) => error);

      expect(changed).toMatchObject({ code: '55P03' });
    } finally {
      await client.query('reset lock_timeout');
      client.release();
    }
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
    const client = await workerOwnerPool().connect();
    try {
      const changed = await inOrganisation(first, async (ctx) => {
        await lockAccountWithPasswordHash(ctx, account.id);
        await client.query("set lock_timeout = '200ms'");
        return client.query("update accounts set state = 'withdrawn' where id = $1", [account.id]);
      }).catch((error: unknown) => error);

      expect(changed).toMatchObject({ code: '55P03' });
    } finally {
      await client.query('reset lock_timeout');
      client.release();
    }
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
