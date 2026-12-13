import { describe, expect, it } from 'vitest';
import { inHostContext, inOrganisation, workerOwnerPool } from '../../test-support/databases.ts';
import { makeOrganisation, twoOrganisations } from '../../test-support/factories.ts';
import type { OrganisationContext } from '../db/database.ts';
import { insertOrganisation, organisationIdsAtMostTwo } from './organisations.data.ts';

/** Every organisation, every column, through the owner role, by name. */
async function allOrganisations(): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query('select * from organisations order by name');
  return rows;
}

describe('organisationIdsAtMostTwo', () => {
  it('answers none when there is no organisation', async () => {
    expect(await inHostContext((ctx) => organisationIdsAtMostTwo(ctx))).toEqual([]);
  });

  it('answers the one organisation there is', async () => {
    const organisation = await makeOrganisation();

    expect(await inHostContext((ctx) => organisationIdsAtMostTwo(ctx))).toEqual([organisation.id]);
  });

  it('answers two ids of two organisations, and of three, without changing any', async () => {
    const [first, second] = await twoOrganisations();

    const ofTwo = await inHostContext((ctx) => organisationIdsAtMostTwo(ctx));
    expect([...ofTwo].sort()).toEqual([first.id, second.id].sort());

    const third = await makeOrganisation({ name: 'Praktijk Drie' });
    const before = await allOrganisations();
    const ofThree = await inHostContext((ctx) => organisationIdsAtMostTwo(ctx));

    expect(ofThree).toHaveLength(2);
    for (const id of ofThree) {
      expect([first.id, second.id, third.id]).toContain(id);
    }
    expect(await allOrganisations()).toEqual(before);
  });

  it('is refused by the compiler for an organisation context', async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, async (ctx: OrganisationContext) => {
      // @ts-expect-error -- it takes the host context alone
      const misuse = () => organisationIdsAtMostTwo(ctx);
      expect(misuse).toBeTypeOf('function');
    });
  });
});

describe('insertOrganisation', () => {
  it('inserts one organisation with the name given and the default time zone, leaves the others as they were, and answers its id', async () => {
    const [first, second] = await twoOrganisations();
    const before = await allOrganisations();

    const inserted = await inHostContext((ctx) => insertOrganisation(ctx, 'Praktijk Nieuw'));

    const after = await allOrganisations();
    expect(after.filter((row) => row.id !== inserted.id)).toEqual(before);
    expect(after.find((row) => row.id === inserted.id)).toEqual({
      id: inserted.id,
      name: 'Praktijk Nieuw',
      time_zone: 'Europe/Amsterdam',
    });
    expect([first.id, second.id]).not.toContain(inserted.id);
  });

  it('keeps nothing when the host transaction fails after it', async () => {
    const outcome = inHostContext(async (ctx) => {
      await insertOrganisation(ctx, 'Praktijk Nieuw');
      throw new Error('the command failed');
    });

    await expect(outcome).rejects.toThrow('the command failed');
    expect(await allOrganisations()).toEqual([]);
  });

  it('is refused by the compiler for an organisation context', async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, async (ctx: OrganisationContext) => {
      // @ts-expect-error -- it takes the host context alone
      const misuse = () => insertOrganisation(ctx, 'Praktijk Nieuw');
      expect(misuse).toBeTypeOf('function');
    });
  });
});
