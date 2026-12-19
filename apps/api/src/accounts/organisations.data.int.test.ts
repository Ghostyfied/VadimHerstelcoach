import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inHostContext,
  inOrganisation,
  refusal,
  refusedInAFailedTransaction,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeOrganisation,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type OwnerChangeScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import {
  insertOrganisation,
  organisationIdsAtMostTwo,
  organisationTimeZone,
  practiceInactivityDays,
  setPracticeInactivityDays,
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

const moment = new Date('2026-12-18T09:00:00.000Z');
const clock = testClock(moment);

/** The owner of `organisation`, their last code fresh, and the scope of a change they are given. */
async function ownerOf(organisation: Organisation) {
  const owner = actorOf(await signInAs(organisation, 'owner', { clock, secondStepAt: moment }));
  return { owner, scope: authorise.ownerChange(owner, clock) };
}

describe('practiceInactivityDays', () => {
  it('reads 7 for a new organisation', async () => {
    const organisation = await makeOrganisation();

    expect(await inOrganisation(organisation, (ctx) => practiceInactivityDays(ctx))).toBe(7);
  });

  it("reads only its own organisation's days, of two, and changes neither", async () => {
    const first = await makeOrganisation({ name: 'Praktijk Een', inactivityDays: 1 });
    const second = await makeOrganisation({ name: 'Praktijk Twee', inactivityDays: 90 });
    const before = await allOrganisations();

    const read = await Promise.all([
      inOrganisation(first, (ctx) => practiceInactivityDays(ctx)),
      inOrganisation(second, (ctx) => practiceInactivityDays(ctx)),
    ]);

    expect(read).toEqual([1, 90]);
    expect(await allOrganisations()).toEqual(before);
  });

  it('throws, rather than answer any number, for a context that reads no organisation', async () => {
    await makeOrganisation({ inactivityDays: 12 });

    const outcome = inOrganisation({ id: randomUUID() }, (ctx) => practiceInactivityDays(ctx));

    await expect(outcome).rejects.toThrow(
      new Error('The context does not read its one organisation.'),
    );
  });

  it('is refused by the compiler for a host context', async () => {
    await makeOrganisation();

    await inHostContext(async (ctx: HostContext) => {
      // @ts-expect-error -- it takes an organisation context alone
      const misuse = () => practiceInactivityDays(ctx);
      expect(misuse).toBeTypeOf('function');
    });
  });
});

describe('setPracticeInactivityDays', () => {
  it("sets the inactivity days of the scope's organisation, changes no other column, leaves the second organisation as it was, and the change is read back", async () => {
    const [first, second] = await twoOrganisations();
    const { scope } = await ownerOf(first);
    await ownerOf(second);
    const before = await allOrganisations();

    await inOrganisation(first, (ctx) => setPracticeInactivityDays(ctx, scope, 14));

    expect(await allOrganisations()).toEqual(
      before.map((row) => (row.id === first.id ? { ...row, inactivity_days: 14 } : row)),
    );
    expect(await inOrganisation(first, (ctx) => practiceInactivityDays(ctx))).toBe(14);
    expect(await inOrganisation(second, (ctx) => practiceInactivityDays(ctx))).toBe(7);
  });

  it.each([1, 90])('sets %i, a bound of the range', async (days) => {
    const organisation = await makeOrganisation();
    const { scope } = await ownerOf(organisation);

    await inOrganisation(organisation, (ctx) => setPracticeInactivityDays(ctx, scope, days));

    expect(await inOrganisation(organisation, (ctx) => practiceInactivityDays(ctx))).toBe(days);
  });

  it.each([0, 91])(
    'is refused by the database for %i, outside 1 to 90, changing nothing',
    async (days) => {
      const organisation = await makeOrganisation();
      const { scope } = await ownerOf(organisation);
      const before = await allOrganisations();

      const refused = await refusal(
        inOrganisation(organisation, (ctx) => setPracticeInactivityDays(ctx, scope, days)),
      );

      // The table's check on the range.
      expect(refused.code).toBe('23514');
      expect(await allOrganisations()).toEqual(before);
    },
  );

  it('refuses, before any query, a value that is not a real OwnerChangeScope: a copy, an object with its fields, a cast object, the owner scope for reading, a practitioner scope', async () => {
    const [first] = await twoOrganisations();
    const { owner, scope } = await ownerOf(first);
    const scopes: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, account: { id: scope.account.id } },
      Object.assign(Object.create(Object.getPrototypeOf(scope)), { ...scope }),
      authorise.owner(owner),
      authorise.practitioner(owner),
    ];
    const before = await allOrganisations();

    const refusals = [];
    for (const forged of scopes) {
      refusals.push(
        await refusedInAFailedTransaction(first, (ctx) =>
          setPracticeInactivityDays(ctx, forged as OwnerChangeScope, 30),
        ),
      );
    }

    expect(refusals).toEqual(Array(scopes.length).fill(new Error('Not an owner change scope.')));
    expect(await allOrganisations()).toEqual(before);
  });

  it("changes neither organisation, and throws, for the second organisation's owner change scope in the first organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    await ownerOf(first);
    const elsewhere = await ownerOf(second);
    const before = await allOrganisations();

    const outcome = inOrganisation(first, (ctx) =>
      setPracticeInactivityDays(ctx, elsewhere.scope, 30),
    );

    await expect(outcome).rejects.toThrow(
      new Error("The context does not read the scope's organisation."),
    );
    expect(await allOrganisations()).toEqual(before);
  });
});
