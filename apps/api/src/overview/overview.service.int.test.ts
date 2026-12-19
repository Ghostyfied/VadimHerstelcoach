import { randomUUID } from 'node:crypto';
import {
  type ClientOverview,
  type ClientRowOverview,
  clientOverviewSchema,
  clientRowOverviewSchema,
  type FeedItem,
  type FeedPage,
  feedPageSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { inOrganisation, refusedInAFailedTransaction } from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeHandledMark,
  makeSchemaVersion,
  makeTraining,
  makeTrajectory,
  type TrainingWithLines,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { change, end, start } from '../training/trajectories.service.ts';
import {
  authorNamed,
  clientOverview,
  feed,
  rowOf,
  setDays,
  setPracticeSettings,
} from './overview.service.ts';

// Friday 18 December 2026, 10:00 in Amsterdam.
const moment = new Date('2026-12-18T09:00:00.000Z');
const today = '2026-12-18';
const day = 24 * 60 * 60_000;

const at = (time: string) => new Date(time);

/**
 * Two organisations. In the first, whose practice's inactivity days are the default 7: Robin, a
 * client in `state`, on the team of Bo and Cor; the owner, on no team; and Robin's schema. In the
 * second: a client on the team of a practitioner of their own.
 */
async function practice(clock: Clock, state: Account['state'] = 'active') {
  const [first, second] = await twoOrganisations();
  const robin = await makeAccount(first, { role: 'client', name: 'Robin Cliënt', state });
  const bo = await signInAs(first, 'practitioner', {
    clock,
    memberOf: robin,
    account: { name: 'Bo Lid' },
  });
  const cor = await signInAs(first, 'practitioner', {
    clock,
    memberOf: robin,
    account: { name: 'Cor Collega' },
  });
  const owner = await signInAs(first, 'owner', { clock, secondStepAt: moment });
  const version = await makeSchemaVersion(robin, bo.account);
  const eva = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const els = await signInAs(second, 'practitioner', { clock, memberOf: eva });
  return { first, second, robin, bo, cor, owner, version, eva, els };
}

type World = Awaited<ReturnType<typeof practice>>;

/** The scope `authorise.clientAsPractitioner` gives `practitioner` on `client`. */
function scopeOf(practitioner: SignedIn, client: Account): Promise<ClientTeamScope> {
  return inOrganisation({ id: client.organisationId }, (ctx) =>
    authorise.clientAsPractitioner(ctx, actorOf(practitioner), client.id),
  );
}

/** `clientOverview` for Bo on Robin at the clock's time, parsed with the shared schema. */
async function overviewOf(w: World, clock: Clock): Promise<ClientOverview> {
  const scope = await scopeOf(w.bo, w.robin);
  return clientOverviewSchema.parse(
    await inOrganisation(w.first, (ctx) => clientOverview(ctx, scope, clock)),
  );
}

/** `rowOf` for Bo on Robin, with the state and practice's days given, parsed with the schema. */
async function rowOfRobin(
  w: World,
  todayIs: string,
  { state = w.robin.state, practiceDays = 7 } = {},
): Promise<ClientRowOverview> {
  const scope = await scopeOf(w.bo, w.robin);
  return clientRowOverviewSchema.parse(
    await inOrganisation(w.first, (ctx) => rowOf(ctx, scope, state, practiceDays, todayIs)),
  );
}

/** `feed` for Bo on Robin, `limit` items, parsed with the shared schema. */
async function feedOf(w: World, limit: number): Promise<FeedPage> {
  const scope = await scopeOf(w.bo, w.robin);
  return feedPageSchema.parse(await inOrganisation(w.first, (ctx) => feed(ctx, scope, limit)));
}

const person = (signedIn: SignedIn | Account) => {
  const account = 'account' in signedIn ? signedIn.account : signedIn;
  return { id: account.id, name: account.name };
};

/**
 * Robin's record for the overview: a running trajectory from 1 December 2026 to 28 February 2027
 * started by Bo, and a next from 1 March 2027 started by Cor; a training on 10 December with pain
 * `more`, which Cor's mark has handled; a training on 15 December edited on the 16th; and a
 * training on the 16th with pain `more`.
 */
async function overviewRecord(w: World) {
  const current = await makeTrajectory(w.robin, w.bo.account, {
    startDate: '2026-12-01',
    endDate: '2027-02-28',
    startedAt: at('2026-11-30T15:00:00.125Z'),
  });
  const next = await makeTrajectory(w.robin, w.cor.account, {
    slot: 'next',
    startDate: '2027-03-01',
    endDate: '2027-05-30',
    startedAt: at('2026-12-12T15:00:00.000Z'),
  });
  const handled = await makeTraining(w.version, {
    loggedAt: at('2026-12-10T08:00:00.000Z'),
    loggedOn: '2026-12-10',
    pains: ['more'],
  });
  const mark = await makeHandledMark(w.robin, w.cor.account, {
    upTo: handled.loggedAt,
    markedAt: at('2026-12-11T09:00:00.000Z'),
  });
  const edited = await makeTraining(w.version, {
    loggedAt: at('2026-12-15T08:00:00.000Z'),
    loggedOn: '2026-12-15',
    editedAt: at('2026-12-16T10:00:00.250Z'),
    pains: ['less'],
  });
  const painful = await makeTraining(w.version, {
    loggedAt: at('2026-12-16T07:00:00.500Z'),
    loggedOn: '2026-12-16',
    pains: ['more'],
  });
  return { current, next, handled, mark, edited, painful };
}

describe('clientOverview', () => {
  it("answers an active client's signals, open items since the handled time, newest mark, trajectories with their authors, and days", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const r = await overviewRecord(w);

    const overview = await overviewOf(w, clock);

    expect(overview).toEqual({
      signals: [{ kind: 'morePain' }],
      openItems: [
        {
          kind: 'training',
          id: r.edited.id,
          workoutName: 'Training A',
          loggedAt: '2026-12-15T08:00:00.000Z',
          editedAt: '2026-12-16T10:00:00.250Z',
          itemTime: '2026-12-16T10:00:00.250Z',
          morePain: false,
        },
        {
          kind: 'training',
          id: r.painful.id,
          workoutName: 'Training A',
          loggedAt: '2026-12-16T07:00:00.500Z',
          editedAt: null,
          itemTime: '2026-12-16T07:00:00.500Z',
          morePain: true,
        },
      ],
      handled: {
        markId: r.mark.id,
        by: person(w.cor),
        at: '2026-12-11T09:00:00.000Z',
        upTo: '2026-12-10T08:00:00.000Z',
        undone: null,
        canUndo: true,
      },
      trajectory: {
        id: r.current.id,
        slot: 'current',
        state: 'running',
        startDate: '2026-12-01',
        endDate: '2027-02-28',
        week: { number: 3, of: 13 },
        startedBy: person(w.bo),
        startedAt: '2026-11-30T15:00:00.125Z',
        ended: null,
      },
      next: {
        id: r.next.id,
        slot: 'next',
        state: 'next',
        startDate: '2027-03-01',
        endDate: '2027-05-30',
        week: null,
        startedBy: person(w.cor),
        startedAt: '2026-12-12T15:00:00.000Z',
        ended: null,
      },
      days: { own: null, practice: 7 },
    });
  });

  it('answers an undone newest mark with who undid it and no undo, the mark before it in force', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const r = await overviewRecord(w);
    const undone = await makeHandledMark(w.robin, w.bo.account, {
      upTo: r.painful.loggedAt,
      markedAt: at('2026-12-17T09:00:00.000Z'),
      undoneAt: at('2026-12-17T09:30:00.000Z'),
      undoneBy: w.cor.account,
    });

    const overview = await overviewOf(w, clock);

    expect(overview.handled).toEqual({
      markId: undone.id,
      by: person(w.bo),
      at: '2026-12-17T09:00:00.000Z',
      upTo: '2026-12-16T07:00:00.500Z',
      undone: { by: person(w.cor), at: '2026-12-17T09:30:00.000Z' },
      canUndo: false,
    });
    // Cor's earlier mark is the one in force: the two trainings after it are still open.
    expect(overview.openItems.map((item) => item.id)).toEqual([r.edited.id, r.painful.id]);
  });

  it('answers a client with no trajectory, no mark and no training with nothing on', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);

    expect(await overviewOf(w, clock)).toEqual({
      signals: [],
      openItems: [],
      handled: null,
      trajectory: null,
      next: null,
      days: { own: null, practice: 7 },
    });
  });

  it('answers an ended trajectory with who ended it, and names a deactivated author by the name they had', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const dani = await makeAccount(w.first, {
      role: 'practitioner',
      name: 'Dani Vertrokken',
      state: 'deactivated',
    });
    const ended = await makeTrajectory(w.robin, dani, {
      startDate: '2026-09-01',
      endDate: '2026-11-30',
      startedAt: at('2026-08-31T10:00:00.000Z'),
      endedAt: at('2026-12-01T10:00:00.000Z'),
      endedBy: w.cor.account,
    });

    const overview = await overviewOf(w, clock);

    expect(overview.trajectory).toEqual({
      id: ended.id,
      slot: 'current',
      state: 'ended',
      startDate: '2026-09-01',
      endDate: '2026-11-30',
      week: null,
      startedBy: { id: dani.id, name: 'Dani Vertrokken' },
      startedAt: '2026-08-31T10:00:00.000Z',
      ended: { by: person(w.cor), at: '2026-12-01T10:00:00.000Z' },
    });
    // An ended trajectory gives no signal.
    expect(overview.signals).toEqual([]);
  });

  it('answers a planned current trajectory with its start date and no week', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeTrajectory(w.robin, w.bo.account, { startDate: '2026-12-21', endDate: '2027-01-31' });

    const overview = await overviewOf(w, clock);

    expect([overview.trajectory?.state, overview.trajectory?.week]).toEqual(['planned', null]);
    expect(await rowOfRobin(w, today)).toEqual({
      openItems: 0,
      signals: [],
      trajectory: { state: 'planned', startDate: '2026-12-21', week: null },
      next: null,
    });
  });

  it("answers the days the client's own and the practice's, a client with none following a change of the practice's", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    // Nothing logged since a start ten days ago.
    await makeTrajectory(w.robin, w.bo.account, { startDate: '2026-12-08', endDate: '2027-02-28' });
    const scope = await scopeOf(w.bo, w.robin);
    const ownerChange = authorise.ownerChange(actorOf(w.owner), clock);

    const atDefault = await overviewOf(w, clock);
    await inOrganisation(w.first, (ctx) => setPracticeSettings(ctx, ownerChange, 11));
    const atEleven = await overviewOf(w, clock);
    await inOrganisation(w.first, (ctx) => setDays(ctx, scope, 10, clock));
    const ownTen = await overviewOf(w, clock);
    await inOrganisation(w.first, (ctx) => setDays(ctx, scope, null, clock));
    const cleared = await overviewOf(w, clock);

    expect([atDefault, atEleven, ownTen, cleared].map((o) => [o.days, o.signals])).toEqual([
      [{ own: null, practice: 7 }, [{ kind: 'nothingLogged', days: 10 }]],
      [{ own: null, practice: 11 }, []],
      [{ own: 10, practice: 11 }, [{ kind: 'nothingLogged', days: 10 }]],
      [{ own: null, practice: 11 }, []],
    ]);
  });

  it("refuses a team scope of another organisation's client, used in the first, as no such client", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const elsewhere = await scopeOf(w.els, w.eva);

    await expect(
      inOrganisation(w.first, (ctx) => clientOverview(ctx, elsewhere, clock)),
    ).rejects.toThrow('No such client.');
  });
});

/**
 * Robin's record that would turn every signal on for an active client: a trajectory from 1
 * November to 10 December, so past its end; one training, on 2 November, with pain `more`, open.
 */
async function everySignalRecord(w: World) {
  await makeTrajectory(w.robin, w.bo.account, { startDate: '2026-11-01', endDate: '2026-12-10' });
  return makeTraining(w.version, {
    loggedAt: at('2026-11-02T08:00:00.000Z'),
    loggedOn: '2026-11-02',
    pains: ['more'],
  });
}

describe('clientOverview and rowOf, for a client who is not active', () => {
  it('turns every signal and the open item on for an active client with the same record', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const training = await everySignalRecord(w);
    const on = [
      { kind: 'nothingLogged', days: 46 },
      { kind: 'morePain' },
      { kind: 'endDatePassed', endDate: '2026-12-10' },
    ];

    const overview = await overviewOf(w, clock);

    expect([overview.signals, overview.openItems.map((item) => item.id)]).toEqual([
      on,
      [training.id],
    ]);
    expect(await rowOfRobin(w, today)).toEqual({
      openItems: 1,
      signals: on,
      trajectory: { state: 'running', startDate: '2026-11-01', week: { number: 6, of: 6 } },
      next: null,
    });
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'answers a client who is %s no open item and no signal, with their trajectory',
    async (state) => {
      const clock = testClock(moment);
      const w = await practice(clock, state);
      await everySignalRecord(w);

      const overview = await overviewOf(w, clock);

      expect([overview.signals, overview.openItems]).toEqual([[], []]);
      expect(overview.trajectory?.state).toBe('running');
      expect(await rowOfRobin(w, today)).toEqual({
        openItems: 0,
        signals: [],
        trajectory: { state: 'running', startDate: '2026-11-01', week: { number: 6, of: 6 } },
        next: null,
      });
    },
  );
});

describe('"nothing logged" with a mark in force later than the last training', () => {
  /**
   * A trajectory from 1 November; Robin's last training on 11 December; Bo's mark up to 12
   * December, later than it, so nothing is open.
   */
  async function markedAfterTheLastTraining(w: World) {
    await makeTrajectory(w.robin, w.bo.account, { startDate: '2026-11-01', endDate: '2027-02-28' });
    await makeTraining(w.version, {
      loggedAt: at('2026-12-11T08:00:00.000Z'),
      loggedOn: '2026-12-11',
    });
    await makeHandledMark(w.robin, w.bo.account, {
      upTo: at('2026-12-12T08:00:00.000Z'),
      markedAt: at('2026-12-12T09:00:00.000Z'),
    });
  }

  it('is on at exactly the inactivity days from that last training, through clientOverview and rowOf', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await markedAfterTheLastTraining(w);

    const overview = await overviewOf(w, clock);

    expect([overview.signals, overview.openItems]).toEqual([
      [{ kind: 'nothingLogged', days: 7 }],
      [],
    ]);
    expect(await rowOfRobin(w, today)).toEqual(
      expect.objectContaining({ openItems: 0, signals: [{ kind: 'nothingLogged', days: 7 }] }),
    );
  });

  it('is off one day short of them, through clientOverview and rowOf', async () => {
    const clock = testClock(new Date(moment.getTime() - day));
    const w = await practice(clock);
    await markedAfterTheLastTraining(w);

    const overview = await overviewOf(w, clock);

    expect([overview.signals, overview.openItems]).toEqual([[], []]);
    expect(await rowOfRobin(w, '2026-12-17')).toEqual(
      expect.objectContaining({ openItems: 0, signals: [] }),
    );
  });

  it("counts to today in the practice's time zone: at 00:30 on 18 December in Amsterdam, still the 17th in UTC, it is on", async () => {
    const clock = testClock(at('2026-12-17T23:30:00.000Z'));
    const w = await practice(clock);
    await markedAfterTheLastTraining(w);

    const overview = await overviewOf(w, clock);

    expect(overview.signals).toEqual([{ kind: 'nothingLogged', days: 7 }]);
  });
});

describe('rowOf', () => {
  it('answers the count and signals clientOverview gives for the same record, the trajectory with its start date and week and the next by its start date', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await overviewRecord(w);

    const overview = await overviewOf(w, clock);
    const row = await rowOfRobin(w, today);

    expect(row).toEqual({
      openItems: 2,
      signals: [{ kind: 'morePain' }],
      trajectory: { state: 'running', startDate: '2026-12-01', week: { number: 3, of: 13 } },
      next: { startDate: '2027-03-01' },
    });
    expect([row.openItems, row.signals]).toEqual([overview.openItems.length, overview.signals]);
  });

  it("follows the client's own inactivity days over the practice's it is given", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeTrajectory(w.robin, w.bo.account, { startDate: '2026-12-08', endDate: '2027-02-28' });
    const scope = await scopeOf(w.bo, w.robin);

    const byPractice = [
      await rowOfRobin(w, today, { practiceDays: 10 }),
      await rowOfRobin(w, today, { practiceDays: 11 }),
    ];
    await inOrganisation(w.first, (ctx) => setDays(ctx, scope, 11, clock));
    const ownOverPractice = await rowOfRobin(w, today, { practiceDays: 10 });

    expect([...byPractice, ownOverPractice].map((row) => row.signals)).toEqual([
      [{ kind: 'nothingLogged', days: 10 }],
      [],
      [],
    ]);
  });

  it('answers an ended trajectory with its start date and no week, and none for a client without one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const none = await rowOfRobin(w, today);
    await makeTrajectory(w.robin, w.bo.account, {
      startDate: '2026-09-01',
      endDate: '2026-11-30',
      endedAt: at('2026-12-01T10:00:00.000Z'),
    });

    expect([none, await rowOfRobin(w, today)]).toEqual([
      { openItems: 0, signals: [], trajectory: null, next: null },
      {
        openItems: 0,
        signals: [],
        trajectory: { state: 'ended', startDate: '2026-09-01', week: null },
        next: null,
      },
    ]);
  });
});

/** Runs `work` with `who`'s scope on Robin and a clock standing at `time`, as a route would. */
async function asAt<T>(
  w: World,
  who: SignedIn,
  time: string,
  work: (ctx: OrganisationContext, scope: ClientTeamScope, clock: Clock) => Promise<T>,
): Promise<T> {
  const scope = await scopeOf(who, w.robin);
  const clock = testClock(at(time));
  return inOrganisation(w.first, (ctx) => work(ctx, scope, clock));
}

/**
 * Robin's whole record for the feed, made through the trajectory services and the factories:
 * Bo starts the current trajectory on 1 December; a training on the 2nd, edited on the 3rd; Cor's
 * mark on the 3rd; Cor starts the next on the 5th; Bo changes the current's end date on the 6th;
 * a training with pain `more` on the 7th; Bo's mark on the 7th, undone by Cor an hour later; Cor
 * ends the current on the 8th, which makes the next the current.
 */
async function feedRecord(w: World) {
  const current = await asAt(w, w.bo, '2026-12-01T09:00:00.000Z', (ctx, scope, clock) =>
    start(ctx, scope, { startDate: '2026-12-01', endDate: '2027-01-31' }, clock),
  );
  const first = await makeTraining(w.version, {
    loggedAt: at('2026-12-02T08:00:00.000Z'),
    loggedOn: '2026-12-02',
    editedAt: at('2026-12-03T08:00:00.000Z'),
    pains: [null],
  });
  await makeHandledMark(w.robin, w.cor.account, {
    upTo: at('2026-12-03T08:00:00.000Z'),
    markedAt: at('2026-12-03T12:00:00.000Z'),
  });
  await asAt(w, w.cor, '2026-12-05T09:00:00.000Z', (ctx, scope, clock) =>
    start(ctx, scope, { startDate: '2027-02-01', endDate: '2027-03-31' }, clock),
  );
  await asAt(w, w.bo, '2026-12-06T09:00:00.000Z', (ctx, scope, clock) =>
    change(
      ctx,
      scope,
      current.id,
      { expectedSlot: 'current', startDate: '2026-12-01', endDate: '2027-01-24' },
      clock,
    ),
  );
  const second = await makeTraining(w.version, {
    loggedAt: at('2026-12-07T08:00:00.000Z'),
    loggedOn: '2026-12-07',
    pains: ['more'],
  });
  await makeHandledMark(w.robin, w.bo.account, {
    upTo: second.loggedAt,
    markedAt: at('2026-12-07T12:00:00.000Z'),
    undoneAt: at('2026-12-07T13:00:00.000Z'),
    undoneBy: w.cor.account,
  });
  await asAt(w, w.cor, '2026-12-08T09:00:00.000Z', (ctx, scope, clock) =>
    end(ctx, scope, current.id, { expectedSlot: 'current' }, clock),
  );
  return { first, second };
}

describe('feed', () => {
  it('tells every trajectory started, changed and ended, every mark and undo, with who and when, and each training logged and its latest edit, newest first', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { first, second } = await feedRecord(w);

    const page = await feedOf(w, 30);

    const expected: FeedItem[] = [
      { kind: 'trajectoryEnded', by: person(w.cor), at: '2026-12-08T09:00:00.000Z' },
      { kind: 'undone', by: person(w.cor), at: '2026-12-07T13:00:00.000Z' },
      { kind: 'handled', by: person(w.bo), at: '2026-12-07T12:00:00.000Z' },
      {
        kind: 'trainingLogged',
        trainingId: second.id,
        workoutName: 'Training A',
        at: '2026-12-07T08:00:00.000Z',
        morePain: true,
      },
      {
        kind: 'trajectoryChanged',
        by: person(w.bo),
        at: '2026-12-06T09:00:00.000Z',
        from: { startDate: '2026-12-01', endDate: '2027-01-31' },
        to: { startDate: '2026-12-01', endDate: '2027-01-24' },
      },
      {
        kind: 'trajectoryStarted',
        by: person(w.cor),
        at: '2026-12-05T09:00:00.000Z',
        slot: 'next',
        startDate: '2027-02-01',
        endDate: '2027-03-31',
      },
      { kind: 'handled', by: person(w.cor), at: '2026-12-03T12:00:00.000Z' },
      {
        kind: 'trainingEdited',
        trainingId: first.id,
        workoutName: 'Training A',
        at: '2026-12-03T08:00:00.000Z',
      },
      {
        kind: 'trainingLogged',
        trainingId: first.id,
        workoutName: 'Training A',
        at: '2026-12-02T08:00:00.000Z',
        morePain: false,
      },
      {
        kind: 'trajectoryStarted',
        by: person(w.bo),
        at: '2026-12-01T09:00:00.000Z',
        slot: 'current',
        startDate: '2026-12-01',
        endDate: '2027-01-31',
      },
    ];
    expect(page).toEqual({ items: expected, hasMore: false });
  });

  it('answers the newest 30 items with more to come, then the same 30 and the next 30, newest first by time and then by id', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    // 31 trainings, each edited: 62 items. The first two are logged at the same instant.
    const trainings: TrainingWithLines[] = [];
    for (let index = 0; index < 31; index += 1) {
      const loggedAt = new Date(
        at('2026-11-01T08:00:00.000Z').getTime() + Math.max(index, 1) * day,
      );
      trainings.push(
        await makeTraining(w.version, {
          loggedAt,
          loggedOn: loggedAt.toISOString().slice(0, 10),
          editedAt: new Date(loggedAt.getTime() + 60 * 60_000 + index * 1000),
        }),
      );
    }

    const thirty = await feedOf(w, 30);
    const sixty = await feedOf(w, 60);
    const all = await feedOf(w, 90);

    expect([thirty.items.length, thirty.hasMore]).toEqual([30, true]);
    expect([sixty.items.length, sixty.hasMore]).toEqual([60, true]);
    expect([all.items.length, all.hasMore]).toEqual([62, false]);
    expect(sixty.items.slice(0, 30)).toEqual(thirty.items);
    expect(all.items.slice(0, 60)).toEqual(sixty.items);
    const times = all.items.map((item) => item.at);
    expect(times).toEqual([...times].sort().reverse());
    // The two logged at the same instant: the higher id first.
    const [tiedA, tiedB] = trainings;
    const tiedIds = [tiedA?.id, tiedB?.id].sort().reverse();
    expect(
      all.items
        .filter((item) => item.kind === 'trainingLogged')
        .slice(-2)
        .map((item) => item.trainingId),
    ).toEqual(tiedIds);
  });

  it('answers an empty feed for a client with no record', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);

    expect(await feedOf(w, 30)).toEqual({ items: [], hasMore: false });
  });
});

describe('rowOf, clientOverview and feed, on the scope they are handed', () => {
  const services: readonly (readonly [
    string,
    (ctx: OrganisationContext, scope: ClientTeamScope, clock: Clock) => Promise<unknown>,
  ])[] = [
    ['rowOf', (ctx, scope) => rowOf(ctx, scope, 'active', 7, today)],
    ['clientOverview', (ctx, scope, clock) => clientOverview(ctx, scope, clock)],
    ['feed', (ctx, scope) => feed(ctx, scope, 30)],
  ];

  it.each(services)(
    '%s refuses, before any query, a copy of a ClientTeamScope, an object with its fields, a ClientScope and a scope of another class',
    async (_name, call) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const teamScope = await scopeOf(w.bo, w.robin);
      const clientScope = await inOrganisation(w.first, (ctx) =>
        authorise.client(ctx, actorOf(w.bo), w.robin.id),
      );
      const scopes: unknown[] = [
        { ...teamScope },
        { clientId: w.robin.id, practitionerId: w.bo.account.id },
        clientScope,
        authorise.practitioner(actorOf(w.bo)),
        authorise.owner(actorOf(w.owner)),
      ];

      const refusals = [];
      for (const scope of scopes) {
        const refused = await refusedInAFailedTransaction(w.first, (ctx) =>
          call(ctx, scope as ClientTeamScope, clock),
        );
        refusals.push(refused instanceof Error ? refused.message : 'answered');
      }

      expect(refusals).toEqual(Array(5).fill('Not a client team scope.'));
    },
  );
});

describe('authorNamed', () => {
  it('names an author the names hold, and throws for one they do not', () => {
    const known = randomUUID();
    const nameOf = authorNamed(new Map([[known, { id: known, name: 'Bo Lid' }]]));

    expect(nameOf(known)).toEqual({ id: known, name: 'Bo Lid' });
    expect(() => nameOf(randomUUID())).toThrow(
      'An author of the record is not a practitioner of the organisation.',
    );
  });
});
