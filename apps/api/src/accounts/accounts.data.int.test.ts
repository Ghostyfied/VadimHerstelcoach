import { describe, expect, it } from 'vitest';
import { inOrganisation, ownerRows, workerOwnerPool } from '../../test-support/databases.ts';
import { makeAccount, twoOrganisations } from '../../test-support/factories.ts';
import { lockAccount, setAccountState } from './accounts.data.ts';

describe('lockAccount', () => {
  it("reads the state, role and owner mark of its own organisation's account and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { role: 'practitioner', isOwner: true, state: 'active' });
    const other = await makeAccount(second, { role: 'practitioner' });

    const read = await inOrganisation(first, async (ctx) => ({
      other: await lockAccount(ctx, other.id),
      own: await lockAccount(ctx, own.id),
    }));

    expect(read).toEqual({
      other: null,
      own: { state: 'active', role: 'practitioner', isOwner: true },
    });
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
