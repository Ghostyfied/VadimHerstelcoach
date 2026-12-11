import { describe, expect, it } from 'vitest';
import {
  organisationSource,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, makeOrganisation, type Organisation } from '../../test-support/factories.ts';
import type { OrganisationContext } from '../db/database.ts';
import { lockAccount, setAccountState } from './accounts.data.ts';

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

/** One account, every column, read through the owner role. */
async function ownerAccount(id: string): Promise<Record<string, unknown> | undefined> {
  const { rows } = await workerOwnerPool().query('select * from accounts where id = $1', [id]);
  return rows[0];
}

describe('lockAccount', () => {
  it("reads the state and owner mark of its own organisation's account and nothing of the other's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first, { role: 'practitioner', isOwner: true, state: 'active' });
    const other = await makeAccount(second, { role: 'practitioner' });

    const read = await inOrganisation(first, async (ctx) => ({
      other: await lockAccount(ctx, other.id),
      own: await lockAccount(ctx, own.id),
    }));

    expect(read).toEqual({ other: null, own: { state: 'active', isOwner: true } });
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
    expect(await ownerAccount(account.id)).toMatchObject({ state: 'active' });
  });
});

describe('setAccountState', () => {
  it("changes nothing of the other organisation's account, by the same call that changes its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeAccount(first);
    const other = await makeAccount(second);
    const before = await ownerAccount(other.id);

    await inOrganisation(first, async (ctx) => {
      await setAccountState(ctx, other.id, 'deactivated');
      await setAccountState(ctx, own.id, 'deactivated');
    });

    expect(await ownerAccount(other.id)).toEqual(before);
    expect(await ownerAccount(own.id)).toMatchObject({ state: 'deactivated' });
  });
});
