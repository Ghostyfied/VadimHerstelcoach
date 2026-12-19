import { randomUUID } from 'node:crypto';
import {
  type ClientOverview,
  clientOverviewSchema,
  type FeedPage,
  feedItemSchema,
  feedPageSchema,
  openItemSchema,
  trajectoryViewSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRows } from '../../test-support/databases.ts';
import {
  makeAccount,
  makeHandledMark,
  makeInactivityDays,
  makeMembership,
  makeSchemaVersion,
  makeTraining,
  makeTrajectory,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// Friday 18 December 2026, 10:00 in Amsterdam.
const moment = new Date('2026-12-18T09:00:00.000Z');
const hour = 60 * 60_000;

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

const daysPath = (clientId: string) => `/api/clients/${clientId}/inactivity-days`;

/** That the response is 204 with no body. */
async function expectDone(response: Response): Promise<void> {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** The client's row of inactivity days as the owner role reads it, every column. */
async function rowsOfClient(organisation: { readonly id: string }, clientId: string) {
  return (await ownerRows('client_inactivity_days', organisation)).filter(
    (row) => row.client_account_id === clientId,
  );
}

/** Robin's row as it is stored after `by` set `days` at `at`. */
const robinsRow = (w: World, days: number | null, by: { readonly id: string }, at: Date) => ({
  organisation_id: w.first.id,
  client_account_id: w.self.account.id,
  client_role: 'client',
  days,
  set_by: by.id,
  set_by_role: 'practitioner',
  set_at: at,
});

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

describe('PUT /api/clients/:clientId/inactivity-days, for the callers of kind B', () => {
  it.each(kindBRefused)(
    "answers %s with %s %s about Robin's days, changing nothing",
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      await makeInactivityDays(w.self.account, w.member.account, { days: 10 });
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('PUT', daysPath(w.self.account.id), cookieOf(w), { days: 14 }),
        status,
        code,
      );

      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      await expectDone(
        await routes.call('PUT', daysPath(w.self.account.id), w.member.cookie, { days: 14 }),
      );
    },
  );

  it('answers not_allowed to the client about their own days, and not_found to them for a text that is no id, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('PUT', daysPath(w.self.account.id), w.self.cookie, { days: 14 }),
      403,
      'not_allowed',
    );
    await expectRefused(
      await routes.call('PUT', daysPath('abc'), w.self.cookie, { days: 14 }),
      404,
      'not_found',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers for the access check before the body: not_found to a practitioner not on the team, not_allowed to the client, and invalid_input only to a member, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const path = daysPath(w.self.account.id);
    const before = await bothOf(w.first, w.second);

    for (const body of ['not json', { days: 0 }]) {
      await expectRefused(
        await routes.call('PUT', path, w.outsider.cookie, body),
        404,
        'not_found',
      );
      await expectRefused(await routes.call('PUT', path, w.self.cookie, body), 403, 'not_allowed');
      await expectRefused(
        await routes.call('PUT', path, w.member.cookie, body),
        400,
        'invalid_input',
      );
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['a practitioner of the organisation', (w: World) => w.colleague.account.id],
  ])(
    'answers not_found to a member for %s as the client, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('PUT', daysPath(idOf(w)), w.member.cookie, { days: 14 }),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('PUT /api/clients/:clientId/inactivity-days', () => {
  it("sets the client's own days for a member, set by them now, the one row added and nothing else of either organisation changed", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await makeInactivityDays(w.yara, w.member.account, { days: 21 });
    await makeInactivityDays(w.elsewhereClient, w.elsewhere.account, { days: 30 });
    const before = await bothOf(w.first, w.second);

    await expectDone(
      await routes.call('PUT', daysPath(w.self.account.id), w.member.cookie, { days: 14 }),
    );

    expect(await rowsOfClient(w.first, w.self.account.id)).toEqual([
      robinsRow(w, 14, w.member.account, moment),
    ]);
    const after = await bothOf(w.first, w.second);
    expect({
      ...after,
      first: {
        ...after.first,
        client_inactivity_days: after.first.client_inactivity_days.filter(
          (row) => row.client_account_id !== w.self.account.id,
        ),
      },
    }).toEqual(before);
  });

  it('clears the days with null and sets them again, on the same one row, by whichever member changed it last and when', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const path = daysPath(w.self.account.id);

    await expectDone(await routes.call('PUT', path, w.member.cookie, { days: 14 }));
    const set = await rowsOfClient(w.first, w.self.account.id);
    clock.advance(hour);
    await expectDone(await routes.call('PUT', path, w.colleague.cookie, { days: null }));
    const cleared = await rowsOfClient(w.first, w.self.account.id);
    clock.advance(hour);
    await expectDone(await routes.call('PUT', path, w.member.cookie, { days: 45 }));
    const setAgain = await rowsOfClient(w.first, w.self.account.id);

    expect(set).toEqual([robinsRow(w, 14, w.member.account, moment)]);
    expect(cleared).toEqual([
      robinsRow(w, null, w.colleague.account, new Date(moment.getTime() + hour)),
    ]);
    expect(setAgain).toEqual([
      robinsRow(w, 45, w.member.account, new Date(moment.getTime() + 2 * hour)),
    ]);
  });

  it.each([1, 90])('sets %i, a bound of the range', async (days) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectDone(
      await routes.call('PUT', daysPath(w.self.account.id), w.member.cookie, { days }),
    );

    expect((await rowsOfClient(w.first, w.self.account.id)).map((row) => row.days)).toEqual([days]);
  });

  it.each<[string, unknown]>([
    ['0, below the range', { days: 0 }],
    ['91, above the range', { days: 91 }],
    ['a negative number', { days: -7 }],
    ['a number that is not whole', { days: 7.5 }],
    ['a number as a text', { days: '14' }],
    ['a boolean', { days: true }],
    ['no days', {}],
    ['another key beside days', { days: 14, reason: 'holiday' }],
    ['a list', [{ days: 14 }]],
    ['a text that is not JSON', 'not json'],
  ])('answers a member invalid_input for %s, changing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await makeInactivityDays(w.self.account, w.member.account, { days: 10 });
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('PUT', daysPath(w.self.account.id), w.member.cookie, body),
      400,
      'invalid_input',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

const overviewPath = (clientId: string) => `/api/clients/${clientId}/overview`;
const feedPath = (clientId: string, query = '?limit=30') => `/api/clients/${clientId}/feed${query}`;
const robinsNote = 'Mijn knie zeurt sinds gisteren';

/**
 * Robin's record: a running trajectory Bo started, from 1 December 2026 to 28 February 2027; a
 * training on 16 December with a note and pain `more`, edited on the 17th; and Cor's mark on the
 * 15th, undone by Bo.
 */
async function robinsRecord(w: World) {
  await makeTrajectory(w.self.account, w.member.account, {
    startDate: '2026-12-01',
    endDate: '2027-02-28',
    startedAt: new Date('2026-11-30T15:00:00.125Z'),
  });
  const training = await makeTraining(await makeSchemaVersion(w.self.account, w.member.account), {
    loggedAt: new Date('2026-12-16T08:00:00.000Z'),
    loggedOn: '2026-12-16',
    editedAt: new Date('2026-12-17T19:30:00.250Z'),
    note: robinsNote,
    pains: ['more'],
  });
  await makeHandledMark(w.self.account, w.colleague.account, {
    upTo: new Date('2026-12-14T08:00:00.000Z'),
    markedAt: new Date('2026-12-15T09:00:00.000Z'),
    undoneAt: new Date('2026-12-15T10:00:00.000Z'),
    undoneBy: w.member.account,
  });
  return training;
}

/** The response's body, parsed with the shared overview schema; the status must be 200. */
async function overviewIn(response: Response): Promise<ClientOverview> {
  expect(response.status).toBe(200);
  return clientOverviewSchema.parse(await response.json());
}

/** The response's body, parsed with the shared feed schema; the status must be 200. */
async function feedIn(response: Response): Promise<FeedPage> {
  expect(response.status).toBe(200);
  return feedPageSchema.parse(await response.json());
}

const keysOf = (value: unknown) => Object.keys(value ?? {}).sort();

describe.each([
  ['GET /api/clients/:clientId/overview', overviewPath],
  ['GET /api/clients/:clientId/feed', (clientId: string) => feedPath(clientId)],
])('%s, for the callers of kind B', (_route, pathOf) => {
  it.each(kindBRefused)(
    'answers %s with %s %s about Robin, changing nothing',
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      await robinsRecord(w);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('GET', pathOf(w.self.account.id), cookieOf(w)),
        status,
        code,
      );

      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      expect((await routes.call('GET', pathOf(w.self.account.id), w.member.cookie)).status).toBe(
        200,
      );
    },
  );

  it.each([
    ["a member of Robin's team", (w: World) => w.member.cookie],
    ['another member of it', (w: World) => w.colleague.cookie],
  ])('serves %s, changing nothing', async (_who, cookieOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await robinsRecord(w);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', pathOf(w.self.account.id), cookieOf(w));

    expect(response.status).toBe(200);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers not_allowed to the client about their own record, and not_found to them for a text that is no id, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await robinsRecord(w);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('GET', pathOf(w.self.account.id), w.self.cookie),
      403,
      'not_allowed',
    );
    await expectRefused(await routes.call('GET', pathOf('abc'), w.self.cookie), 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['a practitioner of the organisation', (w: World) => w.colleague.account.id],
    ['a client on whose team they are not', (w: World) => w.anotherClient.account.id],
  ])('answers not_found to a member for %s as the client', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectRefused(
      await routes.call('GET', pathOf(idOf(w)), w.member.cookie),
      404,
      'not_found',
    );
  });
});

describe('GET /api/clients/:clientId/overview', () => {
  it("answers a member Robin's overview, its keys and those of its parts exactly the shared schema's, the open item's time as stored", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const training = await robinsRecord(w);

    const response = await routes.call('GET', overviewPath(w.self.account.id), w.member.cookie);
    const body = (await response.clone().json()) as Record<string, unknown> & {
      openItems: unknown[];
      handled: Record<string, unknown> & { undone: unknown };
    };
    const overview = await overviewIn(response);

    expect(keysOf(body)).toEqual(keysOf(clientOverviewSchema.shape));
    expect(keysOf(body.openItems[0])).toEqual(keysOf(openItemSchema.options[0].shape));
    expect(keysOf(body.handled)).toEqual(keysOf(clientOverviewSchema.shape.handled.unwrap().shape));
    expect(keysOf(body.handled.undone)).toEqual(['at', 'by']);
    expect(keysOf(body.trajectory)).toEqual(keysOf(trajectoryViewSchema.shape));
    expect(keysOf(body.days)).toEqual(['own', 'practice']);
    expect(overview).toEqual({
      signals: [{ kind: 'morePain' }],
      openItems: [
        {
          kind: 'training',
          id: training.id,
          workoutName: 'Training A',
          loggedAt: '2026-12-16T08:00:00.000Z',
          editedAt: '2026-12-17T19:30:00.250Z',
          itemTime: '2026-12-17T19:30:00.250Z',
          morePain: true,
        },
      ],
      handled: {
        markId: expect.any(String),
        by: { id: w.colleague.account.id, name: 'Cor Collega' },
        at: '2026-12-15T09:00:00.000Z',
        upTo: '2026-12-14T08:00:00.000Z',
        undone: { by: { id: w.member.account.id, name: 'Bo Lid' }, at: '2026-12-15T10:00:00.000Z' },
        canUndo: false,
      },
      trajectory: {
        id: expect.any(String),
        slot: 'current',
        state: 'running',
        startDate: '2026-12-01',
        endDate: '2027-02-28',
        week: { number: 3, of: 13 },
        startedBy: { id: w.member.account.id, name: 'Bo Lid' },
        startedAt: '2026-11-30T15:00:00.125Z',
        ended: null,
      },
      next: null,
      days: { own: null, practice: 7 },
    });
  });

  it("shows the client's own days set and cleared through the route, and the practice's changed by the owner", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const read = async () =>
      (await overviewIn(await routes.call('GET', overviewPath(w.self.account.id), w.member.cookie)))
        .days;

    const atFirst = await read();
    await expectDone(
      await routes.call('PUT', daysPath(w.self.account.id), w.colleague.cookie, { days: 14 }),
    );
    const own = await read();
    await expectDone(
      await routes.call('PUT', '/api/practice-settings', w.owner.cookie, { inactivityDays: 21 }),
    );
    const practiceChanged = await read();
    await expectDone(
      await routes.call('PUT', daysPath(w.self.account.id), w.member.cookie, { days: null }),
    );
    const cleared = await read();

    expect([atFirst, own, practiceChanged, cleared]).toEqual([
      { own: null, practice: 7 },
      { own: 14, practice: 7 },
      { own: 14, practice: 21 },
      { own: null, practice: 21 },
    ]);
  });
});

/** Robin's feed of 32 items: 16 trainings, a day apart, each edited an hour after it was logged. */
async function thirtyTwoItems(w: World) {
  const version = await makeSchemaVersion(w.self.account, w.member.account);
  for (let index = 0; index < 16; index += 1) {
    const loggedAt = new Date(Date.UTC(2026, 10, 1 + index, 8));
    await makeTraining(version, {
      loggedAt,
      loggedOn: loggedAt.toISOString().slice(0, 10),
      editedAt: new Date(loggedAt.getTime() + hour),
    });
  }
}

describe('GET /api/clients/:clientId/feed', () => {
  it("answers a member the newest 30 of Robin's items and that there are more, with no limit given as with 30, and all with 60", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await thirtyTwoItems(w);
    const read = async (query: string) =>
      feedIn(await routes.call('GET', feedPath(w.self.account.id, query), w.member.cookie));

    const unlimited = await read('');
    const thirty = await read('?limit=30');
    const sixty = await read('?limit=60');

    expect([thirty.items.length, thirty.hasMore]).toEqual([30, true]);
    expect(unlimited).toEqual(thirty);
    expect([sixty.items.length, sixty.hasMore]).toEqual([32, false]);
    expect(sixty.items.slice(0, 30)).toEqual(thirty.items);
  });

  it("answers each item's keys exactly the shared schema's for its kind", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await robinsRecord(w);

    const response = await routes.call('GET', feedPath(w.self.account.id), w.member.cookie);
    const body = (await response.clone().json()) as { items: { kind: string }[] };
    const page = await feedIn(response);

    expect(keysOf(body)).toEqual(keysOf(feedPageSchema.shape));
    expect(page.items.map((item) => item.kind)).toEqual([
      'trainingEdited',
      'trainingLogged',
      'undone',
      'handled',
      'trajectoryStarted',
    ]);
    for (const item of body.items) {
      const option = feedItemSchema.options.find(
        (candidate) => candidate.shape.kind.value === item.kind,
      );
      expect(keysOf(item), item.kind).toEqual(keysOf(option?.shape));
    }
  });

  it.each([
    ['0', '?limit=0'],
    ['29', '?limit=29'],
    ['31, not a multiple of 30', '?limit=31'],
    ['45', '?limit=45'],
    ['630, above 600', '?limit=630'],
    ['an empty limit', '?limit='],
    ['a negative limit', '?limit=-30'],
    ['a limit with a fraction', '?limit=30.0'],
    ['a limit with a leading zero', '?limit=030'],
    ['a limit in exponent form', '?limit=3e1'],
    ['a limit that is a word', '?limit=thirty'],
    ['a limit given twice', '?limit=30&limit=60'],
    ['a page', '?page=2'],
    ['an offset beside the limit', '?limit=30&offset=30'],
    ['a cursor', '?cursor=abc'],
  ])('answers a member invalid_input for %s', async (_what, query) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectRefused(
      await routes.call('GET', feedPath(w.self.account.id, query), w.member.cookie),
      400,
      'invalid_input',
    );
  });

  it.each([30, 600])('answers a member for a limit of %i, a bound of the range', async (limit) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await robinsRecord(w);

    const page = await feedIn(
      await routes.call('GET', feedPath(w.self.account.id, `?limit=${limit}`), w.member.cookie),
    );

    expect([page.items.length, page.hasMore]).toEqual([5, false]);
  });

  it('answers for the access check before the query: not_found to a practitioner not on the team and not_allowed to the client, whatever the limit', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    for (const query of ['?limit=31', '?page=2']) {
      const path = feedPath(w.self.account.id, query);
      await expectRefused(await routes.call('GET', path, w.outsider.cookie), 404, 'not_found');
      await expectRefused(await routes.call('GET', path, w.self.cookie), 403, 'not_allowed');
    }
  });
});

describe("the log of reading a client's overview and feed", () => {
  it('holds neither the note nor the pain value', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await robinsRecord(w);

    const overview = await overviewIn(
      await routes.call('GET', overviewPath(w.self.account.id), w.member.cookie),
    );
    const page = await feedIn(
      await routes.call('GET', feedPath(w.self.account.id), w.member.cookie),
    );

    // The record has the pain the log must not show.
    expect([overview.openItems[0]?.morePain, page.items[1]]).toEqual([
      true,
      expect.objectContaining({ kind: 'trainingLogged', morePain: true }),
    ]);
    expect(routes.capture.entries.map((entry) => entry.route)).toEqual([
      '/api/clients/:clientId/overview',
      '/api/clients/:clientId/feed',
    ]);
    const logText = JSON.stringify(routes.capture.entries);
    for (const kept of [robinsNote, 'more', 'pain', 'note']) {
      expect(logText).not.toContain(kept);
    }
  });
});
