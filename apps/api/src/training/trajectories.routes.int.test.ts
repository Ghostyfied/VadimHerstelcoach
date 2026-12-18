import { randomUUID } from 'node:crypto';
import { type TrajectoryStartResponse, trajectoryStartResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  refusedInAFailedTransaction,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeMembership,
  makeTrajectory,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { runningTrajectoryHeld } from './trajectories.data.ts';
import { change, end, start } from './trajectories.service.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// Friday 18 December 2026, 10:00 in Amsterdam: the same day there as in UTC.
const moment = new Date('2026-12-18T09:00:00.000Z');
const today = '2026-12-18';
const hour = 60 * 60_000;
// A next trajectory after the factory's current one, which runs from 5 January 2026.
const nextDates = { startDate: '2027-01-04', endDate: '2027-03-28' };
const nextStartedAt = new Date('2026-06-01T09:00:00.000Z');

/**
 * Two organisations. In the first: Robin, a client, signed in, whose team has two members, Bo and
 * Cor, signed in; Olle, a practitioner on no team; the owner, on no team; Ab, another client,
 * signed in; Yara, a client on Bo's team. In the second: Els, a practitioner on Eva's team.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid' },
  });
  const colleague = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Cor Collega' },
  });
  const outsider = await signInAs(first, 'practitioner', { clock, account: { name: 'Olle' } });
  const owner = await signInAs(first, 'owner', { clock, secondStepAt: moment });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const yara = await makeAccount(first, { role: 'client', name: 'Yara Ander' });
  await makeMembership(yara, member.account);
  const elsewhereClient = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient,
    account: { name: 'Els Elders' },
  });
  return {
    first,
    second,
    self,
    member,
    colleague,
    outsider,
    owner,
    anotherClient,
    yara,
    elsewhereClient,
    elsewhere,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

const startPath = (clientId: string) => `/api/clients/${clientId}/trajectories`;
const changePath = (clientId: string, id: string) => `/api/clients/${clientId}/trajectories/${id}`;
const endPath = (clientId: string, id: string) => `/api/clients/${clientId}/trajectories/${id}/end`;

/** Robin's running current trajectory, as the factory makes it, from 5 January 2026. */
const currentOf = (w: World) => makeTrajectory(w.self.account, w.member.account);

/** Robin's running current trajectory and a next one from 4 January 2027. */
async function currentAndNextOf(w: World) {
  const current = await currentOf(w);
  const next = await makeTrajectory(w.self.account, w.member.account, {
    slot: 'next',
    ...nextDates,
    startedAt: nextStartedAt,
  });
  return { current, next };
}

/** The response's body, parsed with the shared schema; the status must be 201. */
async function startedIn(response: Response): Promise<TrajectoryStartResponse> {
  expect(response.status).toBe(201);
  return trajectoryStartResponseSchema.parse(await response.json());
}

/** That the response is 204 with no body. */
async function expectDone(response: Response): Promise<void> {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** The client's trajectories as the owner role reads them, dates as `YYYY-MM-DD`, oldest first. */
async function storedOf(clientId: string) {
  const { rows } = await workerOwnerPool().query(
    `select id, slot, start_date::text as "startDate", end_date::text as "endDate",
            started_by as "startedBy", started_at as "startedAt",
            ended_by as "endedBy", ended_at as "endedAt"
     from trajectories where client_account_id = $1 order by started_at, id`,
    [clientId],
  );
  return rows;
}

/** The client's changes of dates as the owner role reads them, oldest first. */
async function changesOf(clientId: string) {
  const { rows } = await workerOwnerPool().query(
    `select trajectory_id as "trajectoryId",
            from_start_date::text as "fromStartDate", from_end_date::text as "fromEndDate",
            to_start_date::text as "toStartDate", to_end_date::text as "toEndDate",
            changed_by as "changedBy", changed_at as "changedAt"
     from trajectory_changes where client_account_id = $1 order by changed_at, id`,
    [clientId],
  );
  return rows;
}

/** The id of Robin's current trajectory when it runs on `day`, as the training save reads it. */
const runningOn = (w: World, day: string) =>
  inOrganisation(w.first, (ctx) =>
    runningTrajectoryHeld(ctx, authorise.clientSelf(actorOf(w.self)), day),
  );

const routeNames = ['start', 'change', 'end'] as const;
type RouteName = (typeof routeNames)[number];

/** Each route about Robin's current trajectory `id`, with a body a member is served for. */
const requestOf = (
  name: RouteName,
  clientId: string,
  id: string,
): readonly ['POST' | 'PUT', string, unknown] => {
  switch (name) {
    case 'start':
      return ['POST', startPath(clientId), nextDates];
    case 'change':
      return [
        'PUT',
        changePath(clientId, id),
        { expectedSlot: 'current', startDate: '2026-01-05', endDate: '2027-01-31' },
      ];
    case 'end':
      return ['POST', endPath(clientId, id), { expectedSlot: 'current' }];
  }
};

const servedStatus: Record<RouteName, number> = { start: 201, change: 204, end: 204 };

type Caller = readonly [string, number, string, (w: World) => string | undefined];

// Kind B, about Robin: callers 2, 3, 6 and 7 of the matrix, and any other client.
const kindBRefused: readonly Caller[] = [
  [
    'a practitioner of the organisation not on the team',
    404,
    'not_found',
    (w) => w.outsider.cookie,
  ],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ['a client who is not Robin', 404, 'not_found', (w) => w.anotherClient.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
  ['the owner, not on the team', 404, 'not_found', (w) => w.owner.cookie],
];

describe('the trajectory routes, for the callers of kind B', () => {
  it.each(
    kindBRefused.flatMap(([who, status, code, cookieOf]) =>
      routeNames.map((route) => ({ route, who, status, code, cookieOf })),
    ),
  )(
    "answers $route of Robin's trajectory for $who with $status $code, changing nothing",
    async ({ route, status, code, cookieOf }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const current = await currentOf(w);
      const [method, path, body] = requestOf(route, w.self.account.id, current.id);
      const before = await bothOf(w.first, w.second);

      await expectRefused(await routes.call(method, path, cookieOf(w), body), status, code);

      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      expect((await routes.call(method, path, w.member.cookie, body)).status).toBe(
        servedStatus[route],
      );
    },
  );

  it.each(routeNames)(
    'answers %s not_allowed to the client about their own trajectory, and not_found to them for a text that is no id, changing nothing',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const current = await currentOf(w);
      const before = await bothOf(w.first, w.second);

      const [method, path, body] = requestOf(route, w.self.account.id, current.id);
      await expectRefused(await routes.call(method, path, w.self.cookie, body), 403, 'not_allowed');
      const [, abcPath] = requestOf(route, 'abc', current.id);
      await expectRefused(
        await routes.call(method, abcPath, w.self.cookie, body),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each(routeNames)(
    'answers %s for the access check before the body: not_found to a practitioner not on the team, not_allowed to the client, and invalid_input only to a member, changing nothing',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const current = await currentOf(w);
      const [method, path] = requestOf(route, w.self.account.id, current.id);
      const before = await bothOf(w.first, w.second);

      for (const body of ['not json', { startDate: 1, expectedSlot: 'previous' }]) {
        await expectRefused(
          await routes.call(method, path, w.outsider.cookie, body),
          404,
          'not_found',
        );
        await expectRefused(
          await routes.call(method, path, w.self.cookie, body),
          403,
          'not_allowed',
        );
        await expectRefused(
          await routes.call(method, path, w.member.cookie, body),
          400,
          'invalid_input',
        );
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['a practitioner of the organisation', (w: World) => w.colleague.account.id],
  ])(
    'answers not_found to a member for %s as the client, on each route, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const current = await currentOf(w);
      const before = await bothOf(w.first, w.second);

      for (const route of routeNames) {
        const [method, path, body] = requestOf(route, idOf(w), current.id);
        await expectRefused(
          await routes.call(method, path, w.member.cookie, body),
          404,
          'not_found',
        );
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('POST /api/clients/:clientId/trajectories', () => {
  it('starts a first trajectory as the current one from a start date and weeks, its end date the start date plus that many weeks less a day, started by the member now', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const started = await startedIn(
      await routes.call('POST', startPath(w.self.account.id), w.member.cookie, {
        startDate: '2026-12-21',
        weeks: 12,
      }),
    );

    expect(started).toEqual({ id: expect.any(String), slot: 'current' });
    expect(await storedOf(w.self.account.id)).toEqual([
      {
        id: started.id,
        slot: 'current',
        startDate: '2026-12-21',
        endDate: '2027-03-14',
        startedBy: w.member.account.id,
        startedAt: moment,
        endedBy: null,
        endedAt: null,
      },
    ]);
    // The one row added; nothing else of either organisation changed.
    const after = await bothOf(w.first, w.second);
    expect({ ...after, first: { ...after.first, trajectories: [] } }).toEqual(before);
  });

  it.each([
    ['ends on 31 December 2099, the last day the dates allow', '2099-10-23', 201],
    ['ends on 1 January 2100, past the years 2000 to 2099', '2099-10-24', 400],
  ] as const)(
    'with 10 weeks from a start date whose end date %s, answers %s',
    async (_what, startDate, status) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);

      const response = await routes.call('POST', startPath(w.self.account.id), w.member.cookie, {
        startDate,
        weeks: 10,
      });

      if (status === 201) {
        await startedIn(response);
        expect((await storedOf(w.self.account.id)).map((row) => row.endDate)).toEqual([
          '2099-12-31',
        ]);
      } else {
        await expectRefused(response, 400, 'invalid_input');
        expect(await storedOf(w.self.account.id)).toEqual([]);
      }
    },
  );

  it.each([
    ['before today', '2026-12-01', true],
    ['today', today, true],
    ['tomorrow', '2026-12-19', false],
  ] as const)(
    'accepts a first start dated %s with an end date, the trajectory running today: %s',
    async (_when, startDate, runs) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);

      const started = await startedIn(
        await routes.call('POST', startPath(w.self.account.id), w.member.cookie, {
          startDate,
          endDate: '2027-02-28',
        }),
      );

      expect(started.slot).toBe('current');
      expect(
        (await storedOf(w.self.account.id)).map((row) => [row.startDate, row.endDate]),
      ).toEqual([[startDate, '2027-02-28']]);
      expect(await runningOn(w, today)).toEqual(runs ? { id: started.id } : null);
    },
  );

  it('makes a second start, while a current one is open, the next one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const current = await currentOf(w);
    clock.advance(hour);

    const started = await startedIn(
      await routes.call('POST', startPath(w.self.account.id), w.colleague.cookie, nextDates),
    );

    expect(started).toEqual({ id: expect.any(String), slot: 'next' });
    const [first, second] = await storedOf(w.self.account.id);
    expect(first).toMatchObject({ id: current.id, slot: 'current', endedAt: null });
    expect(second).toEqual({
      id: started.id,
      slot: 'next',
      ...nextDates,
      startedBy: w.colleague.account.id,
      startedAt: new Date(moment.getTime() + hour),
      endedBy: null,
      endedAt: null,
    });
    // The current one still runs; the next does not.
    expect(await runningOn(w, today)).toEqual({ id: current.id });
  });

  it.each([
    [
      "a next whose start date is the current one's",
      true,
      { startDate: '2026-01-05', endDate: '2027-01-31' },
    ],
    [
      "a next whose start date is before the current one's",
      true,
      { startDate: '2025-12-01', endDate: '2027-01-31' },
    ],
    [
      'a next whose end date is before its start date',
      true,
      { startDate: '2027-02-01', endDate: '2027-01-31' },
    ],
    [
      'a first whose end date is before its start date',
      false,
      { startDate: '2027-02-01', endDate: '2027-01-31' },
    ],
    ['a start date in 1999', false, { startDate: '1999-12-31', endDate: '2027-01-31' }],
    ['an end date in 2100', false, { startDate: '2027-01-04', endDate: '2100-01-01' }],
    ['a day the calendar has not', false, { startDate: '2027-02-30', endDate: '2027-03-31' }],
    ['0 weeks', false, { startDate: '2027-01-04', weeks: 0 }],
    ['105 weeks', false, { startDate: '2027-01-04', weeks: 105 }],
    [
      'both an end date and weeks',
      false,
      { startDate: '2027-01-04', endDate: '2027-03-28', weeks: 12 },
    ],
  ])('answers invalid_input for %s, storing nothing', async (_what, withCurrent, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    if (withCurrent) {
      await currentOf(w);
    }
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', startPath(w.self.account.id), w.member.cookie, body),
      400,
      'invalid_input',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers conflict for a third start while a current and a next are open, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await currentAndNextOf(w);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', startPath(w.self.account.id), w.member.cookie, {
        startDate: '2027-06-07',
        weeks: 4,
      }),
      409,
      'conflict',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('PUT /api/clients/:clientId/trajectories/:trajectoryId', () => {
  it("changes a next one's start and end dates, storing the change with the old and the new dates, made by the member now", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { current, next } = await currentAndNextOf(w);
    clock.advance(hour);

    await expectDone(
      await routes.call('PUT', changePath(w.self.account.id, next.id), w.colleague.cookie, {
        expectedSlot: 'next',
        startDate: '2027-02-01',
        endDate: '2027-04-25',
      }),
    );

    const [first, second] = await storedOf(w.self.account.id);
    expect(first).toMatchObject({ id: current.id, startDate: '2026-01-05', endDate: '2026-03-29' });
    expect(second).toMatchObject({
      id: next.id,
      slot: 'next',
      startDate: '2027-02-01',
      endDate: '2027-04-25',
      startedBy: w.member.account.id,
      endedAt: null,
    });
    expect(await changesOf(w.self.account.id)).toEqual([
      {
        trajectoryId: next.id,
        fromStartDate: '2027-01-04',
        fromEndDate: '2027-03-28',
        toStartDate: '2027-02-01',
        toEndDate: '2027-04-25',
        changedBy: w.colleague.account.id,
        changedAt: new Date(moment.getTime() + hour),
      },
    ]);
  });

  it("changes a running current one's end date, and twice in a row, each change stored from the dates before it", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const current = await currentOf(w);

    for (const endDate of ['2027-01-31', '2027-02-28']) {
      clock.advance(hour);
      await expectDone(
        await routes.call('PUT', changePath(w.self.account.id, current.id), w.member.cookie, {
          expectedSlot: 'current',
          startDate: '2026-01-05',
          endDate,
        }),
      );
    }

    expect((await storedOf(w.self.account.id)).map((row) => row.endDate)).toEqual(['2027-02-28']);
    expect(
      (await changesOf(w.self.account.id)).map((row) => [row.fromEndDate, row.toEndDate]),
    ).toEqual([
      ['2026-03-29', '2027-01-31'],
      ['2027-01-31', '2027-02-28'],
    ]);
    expect(await runningOn(w, today)).toEqual({ id: current.id });
  });

  it.each([
    ['19 December, today there, so it runs: the start date stays', '2026-12-19', 409],
    ['20 December, tomorrow there, so it is planned: the start date moves', '2026-12-20', 204],
  ] as const)(
    "at 00:30 on 19 December in the practice's time zone, still 18 December in UTC, judges a current one starting on %s",
    async (_what, startDate, status) => {
      // 23:30 UTC on 18 December is 00:30 on 19 December in Amsterdam.
      const clock = testClock(new Date('2026-12-18T23:30:00.000Z'));
      const w = await practice(clock);
      expect(w.first.timeZone).toBe('Europe/Amsterdam');
      const routes = await setUp(clock);
      const current = await makeTrajectory(w.self.account, w.member.account, {
        startDate,
        endDate: '2027-03-28',
      });
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'PUT',
        changePath(w.self.account.id, current.id),
        w.member.cookie,
        { expectedSlot: 'current', startDate: '2026-12-21', endDate: '2027-03-28' },
      );

      if (status === 409) {
        await expectRefused(response, 409, 'conflict');
        expect(await bothOf(w.first, w.second)).toEqual(before);
      } else {
        await expectDone(response);
        expect((await storedOf(w.self.account.id)).map((row) => row.startDate)).toEqual([
          '2026-12-21',
        ]);
      }
    },
  );

  it("changes a planned current one's start and end dates", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const planned = await makeTrajectory(w.self.account, w.member.account, nextDates);

    await expectDone(
      await routes.call('PUT', changePath(w.self.account.id, planned.id), w.member.cookie, {
        expectedSlot: 'current',
        startDate: '2027-01-11',
        endDate: '2027-04-04',
      }),
    );

    expect((await storedOf(w.self.account.id)).map((row) => [row.startDate, row.endDate])).toEqual([
      ['2027-01-11', '2027-04-04'],
    ]);
  });

  it.each([
    [
      'a start-date change on a running current one',
      'current',
      { startDate: '2026-01-12', endDate: '2027-01-31' },
    ],
    [
      'a change of the next one sent as the current one',
      'next-as-current',
      { startDate: '2027-02-01', endDate: '2027-04-25' },
    ],
    [
      'a change of the current one sent as the next one',
      'current-as-next',
      { startDate: '2026-01-05', endDate: '2027-01-31' },
    ],
    ['any change to an ended one', 'ended', { startDate: '2026-01-05', endDate: '2026-03-29' }],
  ] as const)('answers conflict for %s, changing nothing', async (_what, target, dates) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const ended = await makeTrajectory(w.self.account, w.member.account, {
      startDate: '2025-01-06',
      endDate: '2025-06-29',
      startedAt: new Date('2025-01-01T09:00:00.000Z'),
      endedAt: new Date('2025-07-01T09:00:00.000Z'),
    });
    const { current, next } = await currentAndNextOf(w);
    const [id, expectedSlot] = {
      current: [current.id, 'current'],
      'next-as-current': [next.id, 'current'],
      'current-as-next': [current.id, 'next'],
      ended: [ended.id, 'current'],
    }[target];
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('PUT', changePath(w.self.account.id, id), w.member.cookie, {
        expectedSlot,
        ...dates,
      }),
      409,
      'conflict',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    [
      'an end date before its start date',
      'next',
      { startDate: '2027-02-01', endDate: '2027-01-31' },
    ],
    [
      "a next's start date on the current one's",
      'next',
      { startDate: '2026-01-05', endDate: '2027-01-31' },
    ],
    [
      "a planned current's start date on the next one's",
      'planned',
      { startDate: '2027-06-07', endDate: '2027-08-29' },
    ],
  ] as const)('answers invalid_input for %s, changing nothing', async (_what, target, dates) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const current = await makeTrajectory(
      w.self.account,
      w.member.account,
      target === 'planned' ? { startDate: '2027-01-04', endDate: '2027-03-28' } : {},
    );
    const next = await makeTrajectory(w.self.account, w.member.account, {
      slot: 'next',
      startDate: '2027-06-07',
      endDate: '2027-08-29',
      startedAt: nextStartedAt,
    });
    const [id, expectedSlot] = target === 'planned' ? [current.id, 'current'] : [next.id, 'next'];
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('PUT', changePath(w.self.account.id, id), w.member.cookie, {
        expectedSlot,
        ...dates,
      }),
      400,
      'invalid_input',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('POST /api/clients/:clientId/trajectories/:trajectoryId/end', () => {
  it('ends the current one, by the member now, and makes the waiting next the current one, which runs from its own start date', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { current, next } = await currentAndNextOf(w);
    clock.advance(hour);

    await expectDone(
      await routes.call('POST', endPath(w.self.account.id, current.id), w.colleague.cookie, {
        expectedSlot: 'current',
      }),
    );

    const [ended, promoted] = await storedOf(w.self.account.id);
    expect(ended).toMatchObject({
      id: current.id,
      slot: 'current',
      startDate: '2026-01-05',
      endDate: '2026-03-29',
      endedBy: w.colleague.account.id,
      endedAt: new Date(moment.getTime() + hour),
    });
    expect(promoted).toMatchObject({
      id: next.id,
      slot: 'current',
      ...nextDates,
      endedBy: null,
      endedAt: null,
    });
    expect(await runningOn(w, today)).toBeNull();
    expect(await runningOn(w, '2027-01-03')).toBeNull();
    expect(await runningOn(w, nextDates.startDate)).toEqual({ id: next.id });
    expect(await changesOf(w.self.account.id)).toEqual([]);
  });

  it('ends a waiting next one to remove it, leaving the current one running', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { current, next } = await currentAndNextOf(w);

    await expectDone(
      await routes.call('POST', endPath(w.self.account.id, next.id), w.member.cookie, {
        expectedSlot: 'next',
      }),
    );

    const [kept, removed] = await storedOf(w.self.account.id);
    expect(kept).toMatchObject({ id: current.id, slot: 'current', endedAt: null });
    expect(removed).toMatchObject({ id: next.id, slot: 'next', endedAt: moment });
    expect(await runningOn(w, today)).toEqual({ id: current.id });
  });

  it("leaves Yara's waiting next one untouched when Robin's current one is ended", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { current } = await currentAndNextOf(w);
    await makeTrajectory(w.yara, w.member.account);
    await makeTrajectory(w.yara, w.member.account, {
      slot: 'next',
      ...nextDates,
      startedAt: nextStartedAt,
    });
    const yaraBefore = await storedOf(w.yara.id);
    const secondBefore = (await bothOf(w.first, w.second)).second;

    await expectDone(
      await routes.call('POST', endPath(w.self.account.id, current.id), w.member.cookie, {
        expectedSlot: 'current',
      }),
    );

    expect(await storedOf(w.yara.id)).toEqual(yaraBefore);
    expect((await bothOf(w.first, w.second)).second).toEqual(secondBefore);
    expect((await storedOf(w.self.account.id)).map((row) => row.slot)).toEqual([
      'current',
      'current',
    ]);
  });

  it('answers conflict for an end of one already ended, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const ended = await makeTrajectory(w.self.account, w.member.account, {
      endedAt: new Date('2026-04-01T09:00:00.000Z'),
    });
    const before = await bothOf(w.first, w.second);

    for (const expectedSlot of ['current', 'next']) {
      await expectRefused(
        await routes.call('POST', endPath(w.self.account.id, ended.id), w.member.cookie, {
          expectedSlot,
        }),
        409,
        'conflict',
      );
    }

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers conflict, ending nothing, for an end of the former next sent as the next once the current one was ended, and for a change sent so', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { current, next } = await currentAndNextOf(w);
    await expectDone(
      await routes.call('POST', endPath(w.self.account.id, current.id), w.member.cookie, {
        expectedSlot: 'current',
      }),
    );
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', endPath(w.self.account.id, next.id), w.colleague.cookie, {
        expectedSlot: 'next',
      }),
      409,
      'conflict',
    );
    await expectRefused(
      await routes.call('PUT', changePath(w.self.account.id, next.id), w.colleague.cookie, {
        expectedSlot: 'next',
        startDate: '2027-02-01',
        endDate: '2027-04-25',
      }),
      409,
      'conflict',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('a change or an end of an id that is no open trajectory of the client', () => {
  type Ids = { readonly current: string; readonly yaras: string; readonly elsewheres: string };
  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["the current one's id in upper case", (ids: Ids) => ids.current.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["a trajectory of Yara, on Bo's team too", (ids: Ids) => ids.yaras],
    ["a trajectory of another organisation's client", (ids: Ids) => ids.elsewheres],
  ])('answers not_found for %s, changing nothing', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const current = await currentOf(w);
    const yaras = await makeTrajectory(w.yara, w.member.account);
    const elsewheres = await makeTrajectory(w.elsewhereClient, w.elsewhere.account);
    const id = idOf({ current: current.id, yaras: yaras.id, elsewheres: elsewheres.id });
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('PUT', changePath(w.self.account.id, id), w.member.cookie, {
        expectedSlot: 'current',
        startDate: '2026-01-05',
        endDate: '2027-01-31',
      }),
      404,
      'not_found',
    );
    await expectRefused(
      await routes.call('POST', endPath(w.self.account.id, id), w.member.cookie, {
        expectedSlot: 'current',
      }),
      404,
      'not_found',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('start, change and end, handed a value that is not a real ClientTeamScope', () => {
  it('refuse a copy or a cast of a real scope, and any other scope, before any query, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const current = await currentOf(w);
    const real = await inOrganisation(w.first, (ctx) =>
      authorise.clientAsPractitioner(ctx, actorOf(w.member), w.self.account.id),
    );
    const wrong: unknown[] = [
      { ...real },
      Object.freeze({ ...real }),
      { clientId: w.self.account.id, practitionerId: w.member.account.id },
      authorise.clientSelf(actorOf(w.self)),
      await inOrganisation(w.first, (ctx) =>
        authorise.client(ctx, actorOf(w.member), w.self.account.id),
      ),
    ];
    const before = await bothOf(w.first, w.second);
    const calls = [
      (ctx: OrganisationContext, value: unknown) =>
        start(ctx, value as ClientTeamScope, nextDates, clock),
      (ctx: OrganisationContext, value: unknown) =>
        change(
          ctx,
          value as ClientTeamScope,
          current.id,
          { expectedSlot: 'current', startDate: '2026-01-05', endDate: '2027-01-31' },
          clock,
        ),
      (ctx: OrganisationContext, value: unknown) =>
        end(ctx, value as ClientTeamScope, current.id, { expectedSlot: 'current' }, clock),
    ];

    const refusals: unknown[] = [];
    for (const call of calls) {
      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(w.first, (ctx) => call(ctx, value)));
      }
    }

    expect(refusals).toEqual(
      Array(calls.length * wrong.length).fill(new Error('Not a client team scope.')),
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The real scope is served.
    await inOrganisation(w.first, (ctx) => start(ctx, real, nextDates, clock));
    expect((await storedOf(w.self.account.id)).map((row) => row.slot)).toEqual(['current', 'next']);
  });
});
