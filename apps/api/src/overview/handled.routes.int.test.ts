import { randomUUID } from 'node:crypto';
import { type ClientOverview, clientOverviewSchema } from '@herstelcoach/shared';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  untilALockIsAwaited,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeHandledMark,
  makeMembership,
  makeSchemaVersion,
  makeTraining,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  linesBesideRequests,
  oneThenTheOther,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// Friday 18 December 2026, 10:00 in Amsterdam.
const moment = new Date('2026-12-18T09:00:00.000Z');
const minute = 60_000;
const hour = 60 * minute;
const at = (from: Date, ms: number) => new Date(from.getTime() + ms);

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

const handledPath = (clientId: string) => `/api/clients/${clientId}/handled`;
const undoPath = (clientId: string, markId: string) =>
  `/api/clients/${clientId}/handled/${markId}/undo`;
const overviewPath = (clientId: string) => `/api/clients/${clientId}/overview`;

/** That the response is 204 with no body. */
async function expectDone(response: Response): Promise<void> {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** The response's body, parsed with the shared overview schema; the status must be 200. */
async function overviewIn(response: Response): Promise<ClientOverview> {
  expect(response.status).toBe(200);
  return clientOverviewSchema.parse(await response.json());
}

/** Robin's marks as the owner role reads them, every column, in the order they were made. */
async function robinsMarks(w: World) {
  return (await ownerRows('handled_marks', w.first))
    .filter((row) => row.client_account_id === w.self.account.id)
    .sort((a, b) => (a.marked_at as Date).getTime() - (b.marked_at as Date).getTime());
}

/** Robin's mark as it is stored when `by` made it at `markedAt`, up to `upTo`, not undone. */
const robinsMark = (w: World, upTo: Date, by: { readonly id: string }, markedAt: Date) => ({
  id: expect.any(String),
  organisation_id: w.first.id,
  client_account_id: w.self.account.id,
  client_role: 'client',
  up_to: upTo,
  marked_by: by.id,
  marked_by_role: 'practitioner',
  marked_at: markedAt,
  undone_by: null,
  undone_by_role: 'practitioner',
  undone_at: null,
});

/** Robin's schema, and a function that logs a training of it at a time, on that day. */
async function robinsSchema(w: World) {
  const version = await makeSchemaVersion(w.self.account, w.member.account);
  return (loggedAt: Date) =>
    makeTraining(version, { loggedAt, loggedOn: loggedAt.toISOString().slice(0, 10) });
}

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

/**
 * Each route of this file about Robin: its path and body, given Robin's mark that the undo is
 * about — a mark of Bo's, up to an hour before now, which a member may undo and a mark up to now
 * outranks.
 */
const routes = [
  [
    'POST /api/clients/:clientId/handled',
    (clientId: string) => handledPath(clientId),
    { upTo: moment.toISOString() },
  ],
  [
    'POST /api/clients/:clientId/handled/:markId/undo',
    (clientId: string, markId: string) => undoPath(clientId, markId),
    {},
  ],
] as const;

/** Robin's one mark, Bo's, up to an hour before now and made half an hour before now. */
const robinsFirstMark = (w: World) =>
  makeHandledMark(w.self.account, w.member.account, {
    upTo: at(moment, -hour),
    markedAt: at(moment, -30 * minute),
  });

describe.each(routes)('%s, for the callers of kind B', (_route, pathOf, body) => {
  it.each(kindBRefused)(
    'answers %s with %s %s about Robin, changing nothing',
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const app = await setUp(clock);
      const mark = await robinsFirstMark(w);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await app.call('POST', pathOf(w.self.account.id, mark.id), cookieOf(w), body),
        status,
        code,
      );

      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      await expectDone(
        await app.call('POST', pathOf(w.self.account.id, mark.id), w.member.cookie, body),
      );
    },
  );

  it('answers not_allowed to the client about their own record, and not_found to them for a text that is no id, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const mark = await robinsFirstMark(w);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await app.call('POST', pathOf(w.self.account.id, mark.id), w.self.cookie, body),
      403,
      'not_allowed',
    );
    await expectRefused(
      await app.call('POST', pathOf('abc', mark.id), w.self.cookie, body),
      404,
      'not_found',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['a practitioner of the organisation', (w: World) => w.colleague.account.id],
    ['a client on whose team they are not', (w: World) => w.anotherClient.account.id],
  ])(
    'answers not_found to a member for %s as the client, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const app = await setUp(clock);
      const mark = await robinsFirstMark(w);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await app.call('POST', pathOf(idOf(w), mark.id), w.member.cookie, body),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('POST /api/clients/:clientId/handled', () => {
  it('answers for the access check before the body: not_found to a practitioner not on the team, not_allowed to the client, and invalid_input only to a member, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const path = handledPath(w.self.account.id);
    const before = await bothOf(w.first, w.second);

    for (const body of ['not json', { upTo: 'yesterday' }]) {
      await expectRefused(await app.call('POST', path, w.outsider.cookie, body), 404, 'not_found');
      await expectRefused(await app.call('POST', path, w.self.cookie, body), 403, 'not_allowed');
      await expectRefused(
        await app.call('POST', path, w.member.cookie, body),
        400,
        'invalid_input',
      );
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('stores a mark of the member up to the time sent, made now, and changes nothing else of either organisation', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const upTo = at(moment, -2 * hour);
    const before = await bothOf(w.first, w.second);

    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: upTo.toISOString(),
      }),
    );

    expect(await robinsMarks(w)).toEqual([robinsMark(w, upTo, w.member.account, moment)]);
    const after = await bothOf(w.first, w.second);
    expect({ ...after, first: { ...after.first, handled_marks: [] } }).toEqual(before);
  });

  it.each([
    ['now itself', moment],
    ['the first moment of 2000', new Date('2000-01-01T00:00:00.000Z')],
  ])('stores a mark up to %s, a bound of what is taken', async (_what, upTo) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);

    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: upTo.toISOString(),
      }),
    );

    expect(await robinsMarks(w)).toEqual([robinsMark(w, upTo, w.member.account, moment)]);
  });

  it.each<[string, unknown]>([
    ['a time a millisecond after now', { upTo: at(moment, 1).toISOString() }],
    ['a time a day after now', { upTo: at(moment, 24 * hour).toISOString() }],
    ['the last moment of 1999', { upTo: '1999-12-31T23:59:59.999Z' }],
    ['a time without milliseconds', { upTo: '2026-12-18T08:00:00Z' }],
    ['a time with an offset', { upTo: '2026-12-18T09:00:00.000+01:00' }],
    ['a date alone', { upTo: '2026-12-18' }],
    ['a number', { upTo: moment.getTime() }],
    ['null', { upTo: null }],
    ['no upTo', {}],
    ['another key beside upTo', { upTo: moment.toISOString(), markId: randomUUID() }],
    ['a list', [{ upTo: moment.toISOString() }]],
    ['a text that is not JSON', 'not json'],
  ])('answers a member invalid_input for %s, changing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    await robinsFirstMark(w);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, body),
      400,
      'invalid_input',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['equal to the handled time', -hour],
    ['a millisecond before it', -hour - 1],
    ['a day before it', -25 * hour],
  ])('answers a member conflict for a time %s, changing nothing', async (_what, offset) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    await robinsFirstMark(w);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await app.call('POST', handledPath(w.self.account.id), w.colleague.cookie, {
        upTo: at(moment, offset).toISOString(),
      }),
      409,
      'conflict',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('stores a mark a millisecond later than the handled time, and one earlier than an undone mark, whose time no longer counts', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const kept = await robinsFirstMark(w);
    const undone = await makeHandledMark(w.self.account, w.colleague.account, {
      upTo: at(moment, -10 * minute),
      markedAt: at(moment, -5 * minute),
      undoneAt: at(moment, -4 * minute),
    });
    const justLater = at(moment, -hour + 1);

    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: justLater.toISOString(),
      }),
    );

    expect((await robinsMarks(w)).map((row) => [row.id, row.up_to])).toEqual([
      [kept.id, kept.upTo],
      [undone.id, undone.upTo],
      [expect.any(String), justLater],
    ]);
  });
});

describe('POST /api/clients/:clientId/handled/:markId/undo', () => {
  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["the mark's id in upper case", (_w: World, markId: string) => markId.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    [
      "a mark of Yara, another client on Bo's team",
      (_w: World, _m: string, yaras: string) => yaras,
    ],
    [
      "a mark of another organisation's client",
      (_w: World, _m: string, _y: string, elsewhere: string) => elsewhere,
    ],
  ])('answers a member not_found for %s as the mark, changing nothing', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const mark = await robinsFirstMark(w);
    const yaras = await makeHandledMark(w.yara, w.member.account);
    const elsewhere = await makeHandledMark(w.elsewhereClient, w.elsewhere.account);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await app.call(
        'POST',
        undoPath(w.self.account.id, idOf(w, mark.id, yaras.id, elsewhere.id)),
        w.member.cookie,
      ),
      404,
      'not_found',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('undoes the newest mark for a member, by them now, keeping the row, and changes nothing else of either organisation', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const mark = await robinsFirstMark(w);
    const before = await bothOf(w.first, w.second);

    await expectDone(
      await app.call('POST', undoPath(w.self.account.id, mark.id), w.colleague.cookie),
    );

    expect(await robinsMarks(w)).toEqual([
      {
        ...robinsMark(w, mark.upTo, w.member.account, mark.markedAt),
        id: mark.id,
        undone_by: w.colleague.account.id,
        undone_at: moment,
      },
    ]);
    const after = await bothOf(w.first, w.second);
    expect({ ...after, first: { ...after.first, handled_marks: [] } }).toEqual({
      ...before,
      first: { ...before.first, handled_marks: [] },
    });
  });

  it('answers conflict to a second undo, to an undo of the mark before an undone one, and to an undo of a mark that is not the newest, changing nothing and deleting nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const oldest = await makeHandledMark(w.self.account, w.member.account, {
      upTo: at(moment, -3 * hour),
      markedAt: at(moment, -150 * minute),
    });
    const middle = await robinsFirstMark(w);
    const newest = await makeHandledMark(w.self.account, w.colleague.account, {
      upTo: at(moment, -20 * minute),
      markedAt: at(moment, -10 * minute),
    });
    const undo = (markId: string) =>
      app.call('POST', undoPath(w.self.account.id, markId), w.member.cookie);

    // Not the newest, while the newest is not undone.
    const beforeAny = await bothOf(w.first, w.second);
    await expectRefused(await undo(middle.id), 409, 'conflict');
    await expectRefused(await undo(oldest.id), 409, 'conflict');
    expect(await bothOf(w.first, w.second)).toEqual(beforeAny);

    await expectDone(await undo(newest.id));
    const afterUndo = await bothOf(w.first, w.second);

    // A second undo, and the mark before the undone one.
    await expectRefused(await undo(newest.id), 409, 'conflict');
    await expectRefused(await undo(middle.id), 409, 'conflict');
    await expectRefused(await undo(oldest.id), 409, 'conflict');
    expect(await bothOf(w.first, w.second)).toEqual(afterUndo);
    expect((await robinsMarks(w)).map((row) => [row.id, row.undone_at])).toEqual([
      [oldest.id, null],
      [middle.id, null],
      [newest.id, moment],
    ]);
  });

  it('leaves the mark undone through the route final: the database refuses an update of it', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const mark = await robinsFirstMark(w);
    await expectDone(await app.call('POST', undoPath(w.self.account.id, mark.id), w.member.cookie));
    const before = await robinsMarks(w);

    const refused = await refusal(
      inOrganisation(w.first, ({ tx }) =>
        tx.execute(sql`update handled_marks set undone_at = null, undone_by = null
                       where id = ${mark.id}`),
      ),
    );

    expect(refused).toMatchObject({
      code: '23000',
      message: 'an undone handled mark cannot be changed',
    });
    expect(await robinsMarks(w)).toEqual(before);
  });
});

describe('"handled" through the API, seen by the second member', () => {
  it('shows the second member no open item once the first has marked up to the newest item time they were shown, and who marked it', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const logged = await robinsSchema(w);
    await logged(at(moment, -2 * hour));
    const read = async (cookie: string) =>
      overviewIn(await app.call('GET', overviewPath(w.self.account.id), cookie));

    const shown = await read(w.member.cookie);
    clock.advance(minute);
    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: shown.openItems[0]?.itemTime,
      }),
    );
    const seen = await read(w.colleague.cookie);

    expect(shown.openItems).toHaveLength(1);
    expect(seen.openItems).toEqual([]);
    expect(seen.handled).toEqual({
      markId: expect.any(String),
      by: { id: w.member.account.id, name: 'Bo Lid' },
      at: at(moment, minute).toISOString(),
      upTo: at(moment, -2 * hour).toISOString(),
      undone: null,
      canUndo: true,
    });
  });

  it('keeps open a training logged after the item time the marking member was shown', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const logged = await robinsSchema(w);
    await logged(at(moment, -2 * hour));
    const read = async (cookie: string) =>
      overviewIn(await app.call('GET', overviewPath(w.self.account.id), cookie));

    const shown = await read(w.member.cookie);
    clock.advance(minute);
    const arrived = await logged(at(moment, 30_000));
    clock.advance(minute);
    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: shown.openItems[0]?.itemTime,
      }),
    );
    const seen = await read(w.colleague.cookie);

    expect(seen.openItems.map((item) => [item.id, item.itemTime])).toEqual([
      [arrived.id, at(moment, 30_000).toISOString()],
    ]);
  });

  it('opens the items again when the second member undoes the newest mark, and shows who undid it', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const training = await (await robinsSchema(w))(at(moment, -2 * hour));
    const read = async (cookie: string) =>
      overviewIn(await app.call('GET', overviewPath(w.self.account.id), cookie));

    const shown = await read(w.member.cookie);
    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: shown.openItems[0]?.itemTime,
      }),
    );
    const marked = await read(w.colleague.cookie);
    clock.advance(minute);
    await expectDone(
      await app.call(
        'POST',
        undoPath(w.self.account.id, marked.handled?.markId ?? ''),
        w.colleague.cookie,
      ),
    );
    const reopened = await read(w.member.cookie);

    expect(marked.openItems).toEqual([]);
    expect(reopened.openItems.map((item) => item.id)).toEqual([training.id]);
    expect(reopened.handled).toEqual({
      ...marked.handled,
      undone: {
        by: { id: w.colleague.account.id, name: 'Cor Collega' },
        at: at(moment, minute).toISOString(),
      },
      canUndo: false,
    });
  });
});

describe('two members marking with the same time', () => {
  it('stores the first mark and answers the second, sent after it, conflict; the second member is shown the first mark', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const upTo = at(moment, -hour);
    const mark = (cookie: string) =>
      app.call('POST', handledPath(w.self.account.id), cookie, { upTo: upTo.toISOString() });

    await expectDone(await mark(w.member.cookie));
    await expectRefused(await mark(w.colleague.cookie), 409, 'conflict');
    const seen = await overviewIn(
      await app.call('GET', overviewPath(w.self.account.id), w.colleague.cookie),
    );

    expect(await robinsMarks(w)).toEqual([robinsMark(w, upTo, w.member.account, moment)]);
    expect(seen.handled?.by).toEqual({ id: w.member.account.id, name: 'Bo Lid' });
  });

  it('runs two marks sent at once one after the other: the second waits for the first, then answers conflict; one mark is stored', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const upTo = at(moment, -hour).toISOString();

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', handledPath(w.self.account.id), w.member.cookie, { upTo }),
      (call) => call('POST', handledPath(w.self.account.id), w.colleague.cookie, { upTo }),
    );

    await expectDone(first);
    await expectRefused(second, 409, 'conflict');
    expect(waited).toBe(true);
    expect(await robinsMarks(w)).toEqual([robinsMark(w, new Date(upTo), w.member.account, moment)]);
  });

  it('stores both of two marks sent at once, the second with a later time, which is then the handled time', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('POST', handledPath(w.self.account.id), w.member.cookie, {
          upTo: at(moment, -hour).toISOString(),
        }),
      (call) =>
        call('POST', handledPath(w.self.account.id), w.colleague.cookie, {
          upTo: at(moment, -minute).toISOString(),
        }),
    );
    const app = await setUp(clock);
    const between = await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
      upTo: at(moment, -30 * minute).toISOString(),
    });

    await expectDone(first);
    await expectDone(second);
    expect(waited).toBe(true);
    // A time between the two is not later than the handled time.
    await expectRefused(between, 409, 'conflict');
    // Both were made at the same moment: in the order of their times.
    const stored = (await robinsMarks(w)).sort(
      (a, b) => (a.up_to as Date).getTime() - (b.up_to as Date).getTime(),
    );
    expect(stored.map((row) => [row.marked_by, row.up_to])).toEqual([
      [w.member.account.id, at(moment, -hour)],
      [w.colleague.account.id, at(moment, -minute)],
    ]);
  });

  it('answers conflict to the second of two marks sent at once when its time is earlier than the first, which waits for it; one mark is stored', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('POST', handledPath(w.self.account.id), w.member.cookie, {
          upTo: at(moment, -minute).toISOString(),
        }),
      (call) =>
        call('POST', handledPath(w.self.account.id), w.colleague.cookie, {
          upTo: at(moment, -hour).toISOString(),
        }),
    );

    await expectDone(first);
    await expectRefused(second, 409, 'conflict');
    expect(waited).toBe(true);
    expect(await robinsMarks(w)).toEqual([
      robinsMark(w, at(moment, -minute), w.member.account, moment),
    ]);
  });
});

describe('an undo sent at the same time as another write of the marks', () => {
  it('answers 204 to the first of two undos of the newest mark sent at once and conflict to the second, which waits for it; the mark is undone by the first', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const mark = await robinsFirstMark(w);
    const path = undoPath(w.self.account.id, mark.id);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', path, w.member.cookie),
      (call) => call('POST', path, w.colleague.cookie),
    );

    await expectDone(first);
    await expectRefused(second, 409, 'conflict');
    expect(waited).toBe(true);
    expect((await robinsMarks(w)).map((row) => [row.id, row.undone_by, row.undone_at])).toEqual([
      [mark.id, w.member.account.id, moment],
    ]);
  });

  it('undoes the mark it read when a new mark sent just before it has not committed yet: the undo does not wait, and the new mark, once committed, stands', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const mark = await robinsFirstMark(w);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('POST', handledPath(w.self.account.id), w.member.cookie, {
          upTo: at(moment, -minute).toISOString(),
        }),
      (call) => call('POST', undoPath(w.self.account.id, mark.id), w.colleague.cookie),
    );

    await expectDone(first);
    await expectDone(second);
    expect(waited).toBe(false);
    expect(
      (await robinsMarks(w)).map((row) => [row.id === mark.id, row.up_to, row.undone_by]),
    ).toEqual([
      [true, at(moment, -hour), w.colleague.account.id],
      [false, at(moment, -minute), null],
    ]);
  });
});

describe('a mark that waits for the marking lock', () => {
  it('is made at the time it is stored, after the wait: the newest mark, which can be undone, when another was stored while it waited', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const holder = await workerOwnerPool().connect();
    let settled = false;
    try {
      await holder.query('begin');
      // Robin's marking lock, its key worked out apart from the data module: "mark" in ASCII and
      // the hash of the client's id.
      await holder.query('select pg_advisory_xact_lock($1::int, hashtext($2::text))', [
        0x6d61726b,
        w.self.account.id,
      ]);
      const sending = Promise.resolve(
        app.call('POST', handledPath(w.self.account.id), w.colleague.cookie, {
          upTo: at(moment, -minute).toISOString(),
        }),
      ).finally(() => {
        settled = true;
      });
      // A send that fails is reported where it is awaited below, not as an unhandled rejection.
      sending.catch(() => {});
      await untilALockIsAwaited(() => settled);
      const waited = !settled;
      // Bo's mark, stored while Cor's waits, a minute later; Cor's is stored two minutes later.
      const stored = await makeHandledMark(w.self.account, w.member.account, {
        upTo: at(moment, -hour),
        markedAt: at(moment, minute),
      });
      clock.advance(2 * minute);
      await holder.query('commit');
      await expectDone(await sending);

      expect(waited).toBe(true);
      const marks = await robinsMarks(w);
      expect(marks.map((row) => [row.id, row.marked_by, row.marked_at])).toEqual([
        [stored.id, w.member.account.id, at(moment, minute)],
        [expect.any(String), w.colleague.account.id, at(moment, 2 * minute)],
      ]);
      const newestId = String(marks[1]?.id);
      const seen = await overviewIn(
        await app.call('GET', overviewPath(w.self.account.id), w.member.cookie),
      );
      expect(seen.handled).toMatchObject({
        markId: newestId,
        by: { id: w.colleague.account.id, name: 'Cor Collega' },
        canUndo: true,
      });
      await expectDone(
        await app.call('POST', undoPath(w.self.account.id, newestId), w.member.cookie),
      );
    } finally {
      // Ends the transaction when something failed before the commit; after it, this does nothing.
      await holder.query('rollback');
      holder.release();
    }
  });
});

describe('the log of marking a client handled and undoing it', () => {
  it('holds the request lines alone', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const app = await setUp(clock);
    const mark = await robinsFirstMark(w);

    await expectDone(await app.call('POST', undoPath(w.self.account.id, mark.id), w.member.cookie));
    await expectDone(
      await app.call('POST', handledPath(w.self.account.id), w.member.cookie, {
        upTo: moment.toISOString(),
      }),
    );

    expect(app.capture.entries.map((entry) => entry.route)).toEqual([
      '/api/clients/:clientId/handled/:markId/undo',
      '/api/clients/:clientId/handled',
    ]);
    expect(linesBesideRequests(app)).toEqual([]);
  });
});
