import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { inOrganisation, ownerRows } from '../../test-support/databases.ts';
import { makeAccount, makeMembership, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { addMember, removeMember } from './teams.service.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
const minute = 60_000;

/** A clock that moves on a minute each time it is read, and counts how often it was. */
function countingClock() {
  const read: Date[] = [];
  const clock: Clock = {
    now: () => {
      const time = new Date(moment.getTime() + read.length * minute);
      read.push(time);
      return time;
    },
  };
  return { clock, read };
}

/**
 * A client, Robin, whose team has two active members, Bo and Cor; an active practitioner on no
 * team; Bo's scope on Robin as a member, and the scope Bo is given to read Robin's data.
 */
async function scene() {
  const [first] = await twoOrganisations();
  const clock = testClock(moment);
  const client = await makeAccount(first, { role: 'client', name: 'Robin Proef' });
  const bo = actorOf(await signInAs(first, 'practitioner', { clock, memberOf: client }));
  const cor = await makeAccount(first, { role: 'practitioner' });
  await makeMembership(client, cor);
  const outsider = await makeAccount(first, { role: 'practitioner' });
  const scope = await inOrganisation(first, (ctx) =>
    authorise.clientAsPractitioner(ctx, bo, client.id),
  );
  const clientScope = await inOrganisation(first, (ctx) => authorise.client(ctx, bo, client.id));
  return { first, client, bo, cor, outsider, scope, clientScope };
}

describe('addMember', () => {
  it('reads the clock once, and writes the time it read as the start', async () => {
    const s = await scene();
    const { clock, read } = countingClock();

    await inOrganisation(s.first, (ctx) => addMember(ctx, s.scope, s.outsider.id, clock));

    expect(read).toEqual([moment]);
    const added = (await ownerRows('team_memberships', s.first)).filter(
      (row) => row.practitioner_account_id === s.outsider.id,
    );
    expect(added).toEqual([expect.objectContaining({ started_at: moment, ended_at: null })]);
  });

  it.each([
    ['a member already', (s: Awaited<ReturnType<typeof scene>>) => s.cor.id, ConflictError],
    ['a client', (s: Awaited<ReturnType<typeof scene>>) => s.client.id, NotFoundError],
  ])('reads no clock when the practitioner to add is %s', async (_what, idOf, refusal) => {
    const s = await scene();
    const { clock, read } = countingClock();

    const refused = await inOrganisation(s.first, (ctx) =>
      addMember(ctx, s.scope, idOf(s), clock).catch((error: unknown) => error),
    );

    expect(refused).toBeInstanceOf(refusal);
    expect(read).toEqual([]);
  });
});

describe('removeMember', () => {
  it('reads the clock once, and writes the time it read as the end', async () => {
    const s = await scene();
    const { clock, read } = countingClock();

    await inOrganisation(s.first, (ctx) => removeMember(ctx, s.scope, s.cor.id, clock));

    expect(read).toEqual([moment]);
    const ended = (await ownerRows('team_memberships', s.first)).filter(
      (row) => row.practitioner_account_id === s.cor.id,
    );
    expect(ended).toEqual([
      expect.objectContaining({ ended_at: moment, ended_by: s.bo.account.id }),
    ]);
  });

  it('reads no clock when the practitioner to remove is not a member', async () => {
    const s = await scene();
    const { clock, read } = countingClock();

    const refused = await inOrganisation(s.first, (ctx) =>
      removeMember(ctx, s.scope, s.outsider.id, clock).catch((error: unknown) => error),
    );

    expect(refused).toBeInstanceOf(NotFoundError);
    expect(read).toEqual([]);
  });
});

describe.each([
  ['addMember', addMember, (s: Awaited<ReturnType<typeof scene>>) => s.outsider.id],
  ['removeMember', removeMember, (s: Awaited<ReturnType<typeof scene>>) => s.cor.id],
] as const)('%s, handed a scope that is not a real ClientTeamScope', (_name, change, idOf) => {
  it.each([
    ['a copy', (s: Awaited<ReturnType<typeof scene>>) => ({ ...s.scope })],
    [
      'the client scope of the same client',
      (s: Awaited<ReturnType<typeof scene>>) => s.clientScope,
    ],
  ])(
    'refuses %s with a plain error, reading no clock and writing nothing',
    async (_what, scopeOf) => {
      const s = await scene();
      const { clock, read } = countingClock();
      const before = await ownerRows('team_memberships', s.first);

      const refused = await inOrganisation(s.first, (ctx) =>
        change(ctx, scopeOf(s) as ClientTeamScope, idOf(s), clock).catch((error: unknown) => error),
      );

      expect(refused).toBeInstanceOf(Error);
      expect(refused).not.toBeInstanceOf(NotFoundError);
      expect(refused).not.toBeInstanceOf(ConflictError);
      expect(read).toEqual([]);
      expect(await ownerRows('team_memberships', s.first)).toEqual(before);
    },
  );
});
