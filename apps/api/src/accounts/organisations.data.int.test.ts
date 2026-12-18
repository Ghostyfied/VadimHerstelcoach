import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inHostContext, inOrganisation, workerOwnerPool } from '../../test-support/databases.ts';
import { makeOrganisation, twoOrganisations } from '../../test-support/factories.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import {
  insertOrganisation,
  organisationIdsAtMostTwo,
  organisationTimeZone,
} from './organisations.data.ts';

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

describe('organisationTimeZone', () => {
  it("reads the organisation's stored time zone, the default when none was set", async () => {
    const amsterdam = await makeOrganisation({ name: 'Praktijk Een' });
    const lisbon = await makeOrganisation({ name: 'Praktijk Twee', timeZone: 'Europe/Lisbon' });

    expect(await inOrganisation(amsterdam, (ctx) => organisationTimeZone(ctx))).toBe(
      'Europe/Amsterdam',
    );
    expect(await inOrganisation(lisbon, (ctx) => organisationTimeZone(ctx))).toBe('Europe/Lisbon');
  });

  it('reads a stored zone as it is, one Intl does not know included, for the caller to refuse', async () => {
    const organisation = await makeOrganisation({ timeZone: 'Mars/Olympus' });

    expect(await inOrganisation(organisation, (ctx) => organisationTimeZone(ctx))).toBe(
      'Mars/Olympus',
    );
  });

  it("reads only its own organisation's zone, of two, and changes neither", async () => {
    const first = await makeOrganisation({ name: 'Praktijk Een', timeZone: 'Europe/London' });
    const second = await makeOrganisation({ name: 'Praktijk Twee', timeZone: 'Asia/Tokyo' });
    const before = await allOrganisations();

    const read = await Promise.all([
      inOrganisation(first, (ctx) => organisationTimeZone(ctx)),
      inOrganisation(second, (ctx) => organisationTimeZone(ctx)),
    ]);

    expect(read).toEqual(['Europe/London', 'Asia/Tokyo']);
    expect(await allOrganisations()).toEqual(before);
  });

  it('throws, rather than answer any zone, for a context that reads no organisation', async () => {
    await makeOrganisation({ timeZone: 'Europe/London' });

    const outcome = inOrganisation({ id: randomUUID() }, (ctx) => organisationTimeZone(ctx));

    await expect(outcome).rejects.toThrow(
      new Error('The context does not read its one organisation.'),
    );
  });

  it('is refused by the compiler for a host context', async () => {
    await makeOrganisation();

    await inHostContext(async (ctx: HostContext) => {
      // @ts-expect-error -- it takes an organisation context alone
      const misuse = () => organisationTimeZone(ctx);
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
      inactivity_days: 7,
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
