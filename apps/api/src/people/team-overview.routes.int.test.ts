import { randomUUID } from 'node:crypto';
import { clientListResponseSchema, teamOverviewResponseSchema } from '@herstelcoach/shared';
import { escapeIdentifier } from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  ownerRows,
  whileAChangeIsUncommitted,
  whileAccountRowIsHeld,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, makeMembership, twoOrganisations } from '../../test-support/factories.ts';
import { APPLICATION_ROLE } from '../../test-support/local-settings.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectRefused,
  notOwners,
  stateOf,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
const minute = 60_000;
const stale = new Date(moment.getTime() - 15 * minute - 1);
// After the fixed start of the factory's memberships.
const endedAt = new Date('2026-06-01T09:00:00.000Z');

const overviewPath = '/api/team-overview';
const membersOf = (clientId: string): string => `/api/team-overview/${clientId}/members`;
const memberOf = (clientId: string, practitionerId: string): string =>
  `/api/team-overview/${clientId}/members/${practitionerId}`;

/**
 * Two organisations. In the first: the owner, signed in — their last code entered at `ownerCodeAt`,
 * just now unless told otherwise — on no team; Robin, whose
 * team holds Bo, active and signed in, and Dee, deactivated; Ina, invited, whose one member is Dee;
 * Zoë, whose one membership, Olle's, has ended; Olle, an active practitioner on no team, signed in;
 * and Ab, a client signed in, with no team. In the second: its owner, signed in with a fresh code,
 * and a client with a member of their own.
 */
async function practice(clock: TestClock, ownerCodeAt: Date | null = moment) {
  const [first, second] = await twoOrganisations();
  const owner = await signInAs(first, 'owner', {
    clock,
    secondStepAt: ownerCodeAt,
    account: { name: 'Olga Eigenaar', roleLabel: 'technique_analyst' },
  });
  const robin = await makeAccount(first, { role: 'client', name: 'Robin Cliënt' });
  const bo = await signInAs(first, 'practitioner', {
    clock,
    memberOf: robin,
    account: { name: 'Bo Lid', roleLabel: 'strength_trainer' },
  });
  const dee = await makeAccount(first, {
    role: 'practitioner',
    state: 'deactivated',
    name: 'Dee Gestopt',
  });
  await makeMembership(robin, dee);
  const ina = await makeAccount(first, { role: 'client', state: 'invited', name: 'Ina Nieuw' });
  await makeMembership(ina, dee);
  const zoe = await makeAccount(first, { role: 'client', name: 'Zoë Zonder' });
  const olle = await signInAs(first, 'practitioner', {
    clock,
    account: { name: 'Olle Buiten' },
  });
  await makeMembership(zoe, olle.account, { endedAt });
  const ab = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const otherOwner = await signInAs(second, 'owner', { clock, secondStepAt: moment });
  const elsewhereClient = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const elsewhere = await makeAccount(second, { role: 'practitioner', name: 'Els Elders' });
  await makeMembership(elsewhereClient, elsewhere);
  return {
    first,
    second,
    owner,
    robin,
    bo,
    dee,
    ina,
    zoe,
    olle,
    ab,
    otherOwner,
    elsewhereClient,
    elsewhere,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

/** That the response is the empty 204 of a team change: no body, so no membership's id. */
async function expectChanged(response: Response): Promise<void> {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** The rows of the client's team in the first organisation, as the owner role sees them. */
async function teamRows(w: World, clientId: string): Promise<Record<string, unknown>[]> {
  return (await ownerRows('team_memberships', w.first)).filter(
    (row) => row.client_account_id === clientId,
  );
}

/** Each team change: its method, its path and its body, adding Olle to Robin or removing Bo. */
const changes = [
  [
    'POST',
    (w: World, clientId: string): readonly [string, unknown] => [
      membersOf(clientId),
      { practitionerId: w.olle.account.id },
    ],
  ],
  [
    'DELETE',
    (w: World, clientId: string): readonly [string, unknown] => [
      memberOf(clientId, w.bo.account.id),
      undefined,
    ],
  ],
] as const;

type Change = (typeof changes)[number];

/** The request of `change` on the client `clientId`, as `call` takes it. */
function requestOf(change: Change, w: World, clientId: string) {
  const [method, pathOf] = change;
  const [path, body] = pathOf(w, clientId);
  return [method, path, body] as const;
}

describe('GET /api/team-overview', () => {
  it("answers the owner every client of the organisation by name, each with only id, name, its open team — each member with only the practitioner's id, name, role label and whether active — and noActiveMember, set exactly for a client with no active member; no membership's id, nothing of the second organisation; and changes no row", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', overviewPath, w.owner.cookie);

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(teamOverviewResponseSchema.parse(JSON.parse(text))).toEqual({
      clients: [
        { id: w.ab.account.id, name: 'Ab Ander', team: [], noActiveMember: true },
        {
          id: w.ina.id,
          name: 'Ina Nieuw',
          team: [{ id: w.dee.id, name: 'Dee Gestopt', roleLabel: 'physio', active: false }],
          noActiveMember: true,
        },
        {
          id: w.robin.id,
          name: 'Robin Cliënt',
          team: [
            { id: w.bo.account.id, name: 'Bo Lid', roleLabel: 'strength_trainer', active: true },
            { id: w.dee.id, name: 'Dee Gestopt', roleLabel: 'physio', active: false },
          ],
          noActiveMember: false,
        },
        { id: w.zoe.id, name: 'Zoë Zonder', team: [], noActiveMember: true },
      ],
    });
    for (const membership of [
      ...(await ownerRows('team_memberships', w.first)),
      ...(await ownerRows('team_memberships', w.second)),
    ]) {
      expect(text).not.toContain(String(membership.id));
    }
    expect(text).not.toContain('Eva Elders');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers the owner whose code was never entered, and changes no row', async () => {
    const clock = testClock(moment);
    const w = await practice(clock, null);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', overviewPath, w.owner.cookie);

    expect(response.status).toBe(200);
    const { clients } = teamOverviewResponseSchema.parse(await response.json());
    expect(clients.map(({ name }) => name)).toEqual([
      'Ab Ander',
      'Ina Nieuw',
      'Robin Cliënt',
      'Zoë Zonder',
    ]);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("gives the owner of another organisation their own organisation's clients alone", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', overviewPath, w.otherOwner.cookie);

    expect(response.status).toBe(200);
    expect(teamOverviewResponseSchema.parse(await response.json())).toEqual({
      clients: [
        {
          id: w.elsewhereClient.id,
          name: 'Eva Elders',
          team: [{ id: w.elsewhere.id, name: 'Els Elders', roleLabel: 'physio', active: true }],
          noActiveMember: false,
        },
      ],
    });
  });

  it.each(notOwners)(
    'answers %s with %s %s, naming no client and changing nothing',
    async (who, status, code) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('GET', overviewPath, cookie);

      expect(await response.clone().text()).not.toContain('Robin');
      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('the team-overview changes, for every caller of kind D who is not the owner', () => {
  const clientIds = [
    ["Robin's id", (w: World) => w.robin.id],
    ['abc, a text that is not an id', () => 'abc'],
  ] as const;

  it.each(
    changes.flatMap((change) =>
      clientIds.flatMap(([which, idOf]) =>
        notOwners.map(([who, status, code]) => ({
          method: change[0],
          change,
          which,
          idOf,
          who,
          status,
          code,
        })),
      ),
    ),
  )(
    'answers $method for $who with $status $code on $which, changing nothing',
    async ({ change, idOf, who, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [method, path, body] = requestOf(change, w, idOf(w));

      const response = await routes.call(method, path, cookie, body);

      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each(notOwners)(
    'answers DELETE for %s with %s %s for a practitioner id that is not an id, changing nothing',
    async (who, status, code) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('DELETE', memberOf(w.robin.id, 'abc'), cookie),
        status,
        code,
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each(notOwners)(
    'answers POST for %s with %s %s whatever the body, one that is not JSON included',
    async (who, status, code) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('POST', membersOf(w.robin.id), cookie, 'not json'),
        status,
        code,
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe("the team-overview routes, for a member of the client's team who is not the owner", () => {
  const requests = [
    ['GET', (): readonly [string, unknown] => [overviewPath, undefined], 200],
    ...changes.map(
      ([method, pathOf]) => [method, (w: World) => pathOf(w, w.robin.id), 204] as const,
    ),
  ] as const;

  it.each(requests.map(([method, requestOn, served]) => ({ method, requestOn, served })))(
    'answers $method not_allowed, their last code fresh, changing nothing and logging nothing',
    async ({ method, requestOn, served }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      // Being on Robin's team, with a code entered just now, is not the owner's access.
      const member = await signInAs(w.first, 'practitioner', {
        clock,
        memberOf: w.robin,
        secondStepAt: moment,
        account: { name: 'Mo Medelid' },
      });
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [path, body] = requestOn(w);

      const response = await routes.call(method, path, member.cookie, body);

      expect(await response.clone().text()).not.toContain('Robin');
      await expectRefused(response, 403, 'not_allowed');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(await ownerRows('audit_log', w.first)).toEqual([]);
      // The route is there: the owner is served by the same request.
      expect((await routes.call(method, path, w.owner.cookie, body)).status).toBe(served);
    },
  );
});

describe('the team-overview changes, for the owner of another organisation', () => {
  it.each(changes.map((change) => ({ method: change[0], change })))(
    'answers $method not_found for a client of this organisation, changing nothing in either',
    async ({ change }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [method, path, body] = requestOf(change, w, w.robin.id);

      const response = await routes.call(method, path, w.otherOwner.cookie, body);

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: this organisation's owner is served by it.
      await expectChanged(await routes.call(method, path, w.owner.cookie, body));
    },
  );
});

describe('the team-overview changes, for the owner whose last code is not fresh', () => {
  const notFresh = [
    ['never entered', null],
    ['15 minutes and one millisecond old', stale],
  ] as const;

  it.each(
    changes.flatMap((change) =>
      notFresh.map(([when, at]) => ({ method: change[0], change, when, at })),
    ),
  )(
    'answers $method second_step_required when the code is $when, changing nothing',
    async ({ change, at }) => {
      const clock = testClock(moment);
      const w = await practice(clock, at);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [method, path, body] = requestOf(change, w, w.robin.id);

      const response = await routes.call(method, path, w.owner.cookie, body);

      await expectRefused(response, 403, 'second_step_required');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('the team-overview changes, on a client id that is not a client of the organisation', () => {
  const clientIds = [
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.robin.id.toUpperCase()],
    ["a practitioner's id", (w: World) => w.olle.account.id],
    ["the owner's own id", (w: World) => w.owner.account.id],
  ] as const;

  it.each(
    changes.flatMap((change) =>
      clientIds.map(([which, idOf]) => ({ method: change[0], change, which, idOf })),
    ),
  )(
    'answers $method not_found to the owner for $which, changing nothing',
    async ({ change, idOf }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [method, path, body] = requestOf(change, w, idOf(w));

      const response = await routes.call(method, path, w.owner.cookie, body);

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: the owner is served by it on Robin.
      const [onRobin, robinsPath, robinsBody] = requestOf(change, w, w.robin.id);
      await expectChanged(await routes.call(onRobin, robinsPath, w.owner.cookie, robinsBody));
    },
  );
});

describe('POST /api/team-overview/:clientId/members', () => {
  it("adds an active practitioner to a client's team, started now and added by the owner, with one audit-log entry in the same organisation — the owner as actor, the client, the practitioner, the same time — answers 204 with no body, and changes nothing else", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const team = await teamRows(w, w.robin.id);
    const beforeSecond = await stateOf(w.second);
    const { team_memberships: _memberships, audit_log: _audit, ...rest } = await stateOf(w.first);

    await expectChanged(
      await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
        practitionerId: w.olle.account.id,
      }),
    );

    const after = await teamRows(w, w.robin.id);
    expect(after.filter((row) => !team.some(({ id }) => id === row.id))).toEqual([
      expect.objectContaining({
        organisation_id: w.first.id,
        practitioner_account_id: w.olle.account.id,
        started_at: moment,
        added_by: w.owner.account.id,
        ended_at: null,
        ended_by: null,
      }),
    ]);
    expect(after.filter((row) => team.some(({ id }) => id === row.id))).toEqual(team);
    expect(await ownerRows('audit_log', w.first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: w.first.id,
        action: 'team_member_added',
        actor_account_id: w.owner.account.id,
        client_account_id: w.robin.id,
        subject_account_id: w.olle.account.id,
        created_at: moment,
      },
    ]);
    const {
      team_memberships: _changed,
      audit_log: _written,
      ...restAfter
    } = await stateOf(w.first);
    expect(restAfter).toEqual(rest);
    expect(await stateOf(w.second)).toEqual(beforeSecond);
  });

  it.each([
    ['who has no membership at all, Ab', (w: World) => w.ab.account.id],
    ['whose only member is deactivated, Ina', (w: World) => w.ina.id],
    ['whose only membership has ended, Zoë — the same practitioner again', (w: World) => w.zoe.id],
  ])(
    'adds an active practitioner to the team of a client %s, with one audit-log entry, and the overview no longer marks the client',
    async (_which, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const clientId = idOf(w);
      const team = await teamRows(w, clientId);

      await expectChanged(
        await routes.call('POST', membersOf(clientId), w.owner.cookie, {
          practitionerId: w.olle.account.id,
        }),
      );

      const after = await teamRows(w, clientId);
      expect(after.filter((row) => !team.some(({ id }) => id === row.id))).toEqual([
        expect.objectContaining({
          practitioner_account_id: w.olle.account.id,
          started_at: moment,
          added_by: w.owner.account.id,
          ended_at: null,
        }),
      ]);
      expect(after.filter((row) => team.some(({ id }) => id === row.id))).toEqual(team);
      expect(await ownerRows('audit_log', w.first)).toEqual([
        expect.objectContaining({
          action: 'team_member_added',
          actor_account_id: w.owner.account.id,
          client_account_id: clientId,
          subject_account_id: w.olle.account.id,
          created_at: moment,
        }),
      ]);
      const { clients } = teamOverviewResponseSchema.parse(
        await (await routes.call('GET', overviewPath, w.owner.cookie)).json(),
      );
      expect(clients.find(({ id }) => id === clientId)).toEqual(
        expect.objectContaining({ noActiveMember: false }),
      );
    },
  );

  it("adds the owner themself; before, the client's summary is not_found to them and the client absent from their list, and after, the summary answers and the client is in the list", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const listed = async () =>
      clientListResponseSchema
        .parse(await (await routes.call('GET', '/api/clients', w.owner.cookie)).json())
        .clients.map(({ id }) => id);

    await expectRefused(
      await routes.call('GET', `/api/clients/${w.robin.id}`, w.owner.cookie),
      404,
      'not_found',
    );
    expect(await listed()).not.toContain(w.robin.id);

    await expectChanged(
      await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
        practitionerId: w.owner.account.id,
      }),
    );

    expect((await routes.call('GET', `/api/clients/${w.robin.id}`, w.owner.cookie)).status).toBe(
      200,
    );
    expect(await listed()).toContain(w.robin.id);
    expect(await ownerRows('audit_log', w.first)).toEqual([
      expect.objectContaining({
        action: 'team_member_added',
        actor_account_id: w.owner.account.id,
        client_account_id: w.robin.id,
        subject_account_id: w.owner.account.id,
        created_at: moment,
      }),
    ]);
  });

  it.each([
    [
      'who is invited',
      async (w: World) =>
        (await makeAccount(w.first, { role: 'practitioner', state: 'invited' })).id,
    ],
    [
      'who is withdrawn',
      async (w: World) =>
        (await makeAccount(w.first, { role: 'practitioner', state: 'withdrawn' })).id,
    ],
    [
      'who is deactivated, and not a member',
      async (w: World) =>
        (await makeAccount(w.first, { role: 'practitioner', state: 'deactivated' })).id,
    ],
    ['who is a member already', async (w: World) => w.bo.account.id],
  ])(
    'answers conflict for a practitioner %s, changing nothing and writing no entry',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const practitionerId = await idOf(w);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
        practitionerId,
      });

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ["a client's id", (w: World) => w.ab.account.id],
    ["the client's own id", (w: World) => w.robin.id],
    ['an unknown id', () => randomUUID()],
    ["a practitioner of another organisation's id", (w: World) => w.elsewhere.id],
    ['abc, a text that is not an id', () => 'abc'],
    ["a practitioner's id in upper case", (w: World) => w.olle.account.id.toUpperCase()],
  ])(
    'answers not_found for %s as the practitioner to add, changing nothing and writing no entry',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
        practitionerId: idOf(w),
      });

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: it adds Olle to Robin's team.
      await expectChanged(
        await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
          practitionerId: w.olle.account.id,
        }),
      );
    },
  );

  it.each([
    ['no practitioner', {}],
    ['a body that is not JSON', 'not json'],
    ['a field beside the practitioner', { practitionerId: randomUUID(), clientId: randomUUID() }],
  ])('answers the owner invalid_input for %s, changing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', membersOf(w.robin.id), w.owner.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers the owner invalid_input for a body that fails its schema on a client id the organisation does not have: the body is read before the client is looked up', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', membersOf(randomUUID()), w.owner.cookie, {});

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers conflict, from the unique index on open memberships, when the same open membership commits while the addition waits for it, writing no membership of its own and no audit-log entry', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    // Moving the owner's open membership of Robin's team to Olle makes the same open membership
    // as the addition's without locking Robin's account row, as an insert's reference check would:
    // the addition gets past the client's lock and the team read, and meets it in the index.
    const moved = await makeMembership(w.robin, w.owner.account);
    const team = await teamRows(w, w.robin.id);

    const response = await whileAChangeIsUncommitted(
      [
        'update team_memberships set practitioner_account_id = $1 where id = $2',
        [w.olle.account.id, moved.id],
      ],
      async () =>
        routes.call('POST', membersOf(w.robin.id), w.owner.cookie, {
          practitionerId: w.olle.account.id,
        }),
    );

    await expectRefused(response, 409, 'conflict');
    expect(await teamRows(w, w.robin.id)).toEqual(
      team.map((row) =>
        row.id === moved.id ? { ...row, practitioner_account_id: w.olle.account.id } : row,
      ),
    );
    expect(await ownerRows('audit_log', w.first)).toEqual([]);
  });
});

describe('DELETE /api/team-overview/:clientId/members/:practitionerId', () => {
  it("ends the membership of the team's last active member, keeping its row with ended_at and ended_by set, with one audit-log entry — the owner as actor, the client, the practitioner, the same time — answers 204 with no body, and changes nothing else; the overview then marks the client", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const team = await teamRows(w, w.robin.id);
    const beforeSecond = await stateOf(w.second);
    const { team_memberships: _memberships, audit_log: _audit, ...rest } = await stateOf(w.first);

    await expectChanged(
      await routes.call('DELETE', memberOf(w.robin.id, w.bo.account.id), w.owner.cookie),
    );

    expect(await teamRows(w, w.robin.id)).toEqual(
      team.map((row) =>
        row.practitioner_account_id === w.bo.account.id
          ? { ...row, ended_at: moment, ended_by: w.owner.account.id }
          : row,
      ),
    );
    expect(await ownerRows('audit_log', w.first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: w.first.id,
        action: 'team_member_removed',
        actor_account_id: w.owner.account.id,
        client_account_id: w.robin.id,
        subject_account_id: w.bo.account.id,
        created_at: moment,
      },
    ]);
    const {
      team_memberships: _changed,
      audit_log: _written,
      ...restAfter
    } = await stateOf(w.first);
    expect(restAfter).toEqual(rest);
    expect(await stateOf(w.second)).toEqual(beforeSecond);
    const { clients } = teamOverviewResponseSchema.parse(
      await (await routes.call('GET', overviewPath, w.owner.cookie)).json(),
    );
    expect(clients.find(({ id }) => id === w.robin.id)).toEqual(
      expect.objectContaining({ noActiveMember: true }),
    );
  });

  it("removes a client's only member, a deactivated one, leaving the team empty", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectChanged(await routes.call('DELETE', memberOf(w.ina.id, w.dee.id), w.owner.cookie));

    expect(await teamRows(w, w.ina.id)).toEqual([
      expect.objectContaining({ ended_at: moment, ended_by: w.owner.account.id }),
    ]);
    expect(await ownerRows('audit_log', w.first)).toEqual([
      expect.objectContaining({
        action: 'team_member_removed',
        client_account_id: w.ina.id,
        subject_account_id: w.dee.id,
      }),
    ]);
  });

  it.each([
    ['a practitioner who is not a member', (w: World) => [w.robin.id, w.olle.account.id]],
    [
      "a practitioner whose membership has ended, Olle on Zoë's team",
      (w: World) => [w.zoe.id, w.olle.account.id],
    ],
    ["another client's id", (w: World) => [w.robin.id, w.ab.account.id]],
    ["the client's own id", (w: World) => [w.robin.id, w.robin.id]],
    ['an unknown id', (w: World) => [w.robin.id, randomUUID()]],
    ["a practitioner of another organisation's id", (w: World) => [w.robin.id, w.elsewhere.id]],
    ['abc, a text that is not an id', (w: World) => [w.robin.id, 'abc']],
    ["a member's id in upper case", (w: World) => [w.robin.id, w.bo.account.id.toUpperCase()]],
  ] as const)(
    'answers not_found for %s as the practitioner to remove, changing nothing and writing no entry',
    async (_what, idsOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [clientId, practitionerId] = idsOf(w);

      const response = await routes.call(
        'DELETE',
        memberOf(clientId, practitionerId),
        w.owner.cookie,
      );

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: it removes Bo from Robin's team.
      await expectChanged(
        await routes.call('DELETE', memberOf(w.robin.id, w.bo.account.id), w.owner.cookie),
      );
    },
  );
});

describe("the owner's team change and the client's row lock", () => {
  it.each(changes.map((change) => ({ method: change[0], change })))(
    "stamps $method — the membership and its audit-log entry alike — with the clock's time once the client's row is held, not when the request came in",
    async ({ change }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const [method, path, body] = requestOf(change, w, w.robin.id);

      const [response] = await whileAccountRowIsHeld(
        w.robin.id,
        [async () => routes.call(method, path, w.owner.cookie, body)],
        async () => clock.advance(minute),
      );

      await expectChanged(response);
      const later = new Date(moment.getTime() + minute);
      const changed = (await teamRows(w, w.robin.id)).filter(
        (row) =>
          row.practitioner_account_id === (method === 'POST' ? w.olle.account.id : w.bo.account.id),
      );
      expect(changed).toEqual([
        expect.objectContaining(method === 'POST' ? { started_at: later } : { ended_at: later }),
      ]);
      expect(await ownerRows('audit_log', w.first)).toEqual([
        expect.objectContaining({ created_at: later }),
      ]);
    },
  );
});

/** The ids of the connections the application role holds open on this worker's database. */
async function applicationConnections(): Promise<number[]> {
  const { rows } = await workerOwnerPool().query<{ pid: number }>(
    'select pid from pg_stat_activity where datname = current_database() and usename = $1',
    [APPLICATION_ROLE],
  );
  return rows.map(({ pid }) => pid);
}

describe("the owner's team change, when its audit-log entry cannot be written", () => {
  // A run stopped between the revoke and the grant below would leave this worker's database
  // without the right; giving it again does nothing when it is there.
  beforeAll(async () => {
    await workerOwnerPool().query(
      `grant insert on audit_log to ${escapeIdentifier(APPLICATION_ROLE)}`,
    );
  });

  it.each(changes.map((change) => ({ method: change[0], change })))(
    'undoes $method too: the application role may not insert into the audit log for this one test, and the change runs on a connection already open',
    async ({ change }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      // A request first, so that the app's pool holds an open connection for the change to use.
      expect((await routes.call('GET', overviewPath, w.owner.cookie)).status).toBe(200);
      const open = await applicationConnections();
      const before = await bothOf(w.first, w.second);
      const [method, path, body] = requestOf(change, w, w.robin.id);
      const role = escapeIdentifier(APPLICATION_ROLE);

      await workerOwnerPool().query(`revoke insert on audit_log from ${role}`);
      let response: Response;
      try {
        response = await routes.call(method, path, w.owner.cookie, body);
      } finally {
        await workerOwnerPool().query(`grant insert on audit_log to ${role}`);
      }

      await expectRefused(response, 500, 'unexpected');
      // The database refused the entry for want of the right, and nothing was kept.
      expect(routes.capture.entries).toContainEqual(expect.objectContaining({ code: '42501' }));
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // No connection was opened for the change.
      expect(open).toEqual(expect.arrayContaining(await applicationConnections()));
      // The right is back: the same change is now made, with its entry.
      await expectChanged(await routes.call(method, path, w.owner.cookie, body));
      expect(await ownerRows('audit_log', w.first)).toHaveLength(1);
    },
  );
});
