import { describe, expect, it } from 'vitest';
import {
  clientOverviewSchema,
  clientRowOverviewSchema,
  feedItemSchema,
  feedLimitSchema,
  feedPageSchema,
  handledInputSchema,
  inactivityDaysInputSchema,
  openItemSchema,
  practiceSettingsSchema,
  signalSchema,
} from './overview.ts';
import {
  changedAt,
  describeStrictShapes,
  id,
  type Path,
  type StrictShapeCase,
} from './schema-test-support.ts';

describe('handledInputSchema', () => {
  it.each([
    ['a time as the server writes it', '2027-03-04T08:15:00.123Z'],
    ['the first moment of 2000', '2000-01-01T00:00:00.000Z'],
  ])('accepts %s', (_case, upTo) => {
    expect(handledInputSchema.parse({ upTo })).toEqual({ upTo });
  });

  it.each<[string, unknown]>([
    ['a time without milliseconds', '2027-03-04T08:15:00Z'],
    ['a time with an offset', '2027-03-04T09:15:00.123+01:00'],
    ['a time with microseconds', '2027-03-04T08:15:00.123456Z'],
    ['a time in 1999', '1999-12-31T23:59:59.999Z'],
    ['a time on a day the calendar does not have', '2027-02-29T08:15:00.123Z'],
    ['a day without a time', '2027-03-04'],
    ['a time that is not one', 'now'],
    ['a time as a number', 1_804_000_000_000],
    ['no time at all', null],
  ])('refuses %s', (_case, upTo) => {
    expect(handledInputSchema.safeParse({ upTo }).success).toBe(false);
  });
});

describe('inactivityDaysInputSchema', () => {
  it.each([1, 7, 90, null])('accepts %s days', (days) => {
    expect(inactivityDaysInputSchema.parse({ days })).toEqual({ days });
  });

  it.each<[string, unknown]>([
    ['0 days', 0],
    ['91 days', 91],
    ['a fraction of a day', 7.5],
    ['days as a text', '7'],
    ['no days given', undefined],
  ])('refuses %s', (_case, days) => {
    expect(inactivityDaysInputSchema.safeParse({ days }).success).toBe(false);
  });
});

describe('practiceSettingsSchema', () => {
  it.each([1, 7, 90])('accepts %s days', (inactivityDays) => {
    expect(practiceSettingsSchema.parse({ inactivityDays })).toEqual({ inactivityDays });
  });

  it.each<[string, unknown]>([
    ['0 days', 0],
    ['91 days', 91],
    ['a fraction of a day', 7.5],
    ['days as a text', '7'],
    ['no days, which only a client may have', null],
  ])('refuses %s', (_case, inactivityDays) => {
    expect(practiceSettingsSchema.safeParse({ inactivityDays }).success).toBe(false);
  });
});

describe('feedLimitSchema', () => {
  it.each([
    ['30', 30],
    ['60', 60],
    ['600', 600],
  ])('reads a limit of %s as a number', (text, limit) => {
    expect(feedLimitSchema.parse(text)).toBe(limit);
  });

  it.each<[string, unknown]>([
    ['0', '0'],
    ['15', '15'],
    ['45', '45'],
    ['630', '630'],
    ['30.0', '30.0'],
    ['-30', '-30'],
    ['+30', '+30'],
    ['030', '030'],
    ['30 with a space after it', '30 '],
    ['3e1', '3e1'],
    ['a word', 'thirty'],
    ['an empty text', ''],
    ['a number in place of text', 30],
    ['no limit', undefined],
  ])('refuses %s', (_case, text) => {
    expect(feedLimitSchema.safeParse(text).success).toBe(false);
  });
});

const by = { id: id(2), name: 'Sanne de Vries' };

const signals = [
  { kind: 'nothingLogged', days: 9 },
  { kind: 'morePain' },
  { kind: 'endDatePassed', endDate: '2027-05-23' },
];

const clientRowOverview = {
  openItems: 2,
  signals,
  trajectory: { state: 'running', startDate: '2027-03-01', week: { number: 3, of: 12 } },
  next: { startDate: '2027-05-24' },
};

const openTraining = {
  kind: 'training',
  id: id(5),
  workoutName: 'Legs',
  loggedAt: '2027-03-04T08:15:00.123Z',
  editedAt: '2027-03-04T09:00:00.456Z',
  itemTime: '2027-03-04T09:00:00.456Z',
  morePain: true,
};

const trajectoryView = {
  id: id(1),
  slot: 'current',
  state: 'running',
  startDate: '2027-03-01',
  endDate: '2027-05-23',
  week: { number: 1, of: 12 },
  startedBy: by,
  startedAt: '2027-02-20T09:30:00.000Z',
  ended: null,
};

const clientOverview = {
  signals,
  openItems: [openTraining],
  handled: {
    markId: id(7),
    by,
    at: '2027-03-03T17:00:00.000Z',
    upTo: '2027-03-03T16:00:00.000Z',
    undone: { by: { id: id(3), name: 'Joris Bakker' }, at: '2027-03-03T17:05:00.000Z' },
    canUndo: false,
  },
  trajectory: trajectoryView,
  next: { ...trajectoryView, id: id(8), slot: 'next', state: 'next', week: null },
  days: { own: 10, practice: 7 },
};

const feedItems = [
  {
    kind: 'trainingLogged',
    trainingId: id(5),
    workoutName: 'Legs',
    at: '2027-03-04T08:15:00.123Z',
    morePain: false,
  },
  {
    kind: 'trainingEdited',
    trainingId: id(5),
    workoutName: 'Legs',
    at: '2027-03-04T09:00:00.456Z',
  },
  { kind: 'handled', by, at: '2027-03-03T17:00:00.000Z' },
  { kind: 'undone', by, at: '2027-03-03T17:05:00.000Z' },
  {
    kind: 'trajectoryStarted',
    by,
    at: '2027-02-20T09:30:00.000Z',
    slot: 'current',
    startDate: '2027-03-01',
    endDate: '2027-05-23',
  },
  {
    kind: 'trajectoryChanged',
    by,
    at: '2027-02-21T09:30:00.000Z',
    from: { startDate: '2027-03-01', endDate: '2027-05-16' },
    to: { startDate: '2027-03-01', endDate: '2027-05-23' },
  },
  { kind: 'trajectoryEnded', by, at: '2027-05-20T15:00:00.000Z' },
];

describe('the overview schemas', () => {
  describeStrictShapes([
    ['handledInputSchema', handledInputSchema, { upTo: '2027-03-04T08:15:00.123Z' }, []],
    ['inactivityDaysInputSchema', inactivityDaysInputSchema, { days: 10 }, []],
    ['practiceSettingsSchema', practiceSettingsSchema, { inactivityDays: 7 }, []],
    ['clientRowOverviewSchema', clientRowOverviewSchema, clientRowOverview, []],
    ['openItemSchema', openItemSchema, openTraining, [['id']]],
    [
      'clientOverviewSchema',
      clientOverviewSchema,
      clientOverview,
      [
        ['openItems', 0, 'id'],
        ['handled', 'markId'],
        ['handled', 'by', 'id'],
        ['handled', 'undone', 'by', 'id'],
        ['trajectory', 'id'],
        ['trajectory', 'startedBy', 'id'],
        ['next', 'id'],
      ],
    ],
    [
      'feedPageSchema',
      feedPageSchema,
      { items: feedItems, hasMore: true },
      [
        ['items', 0, 'trainingId'],
        ['items', 1, 'trainingId'],
        ...[2, 3, 4, 5, 6].map((index): Path => ['items', index, 'by', 'id']),
      ],
    ],
  ] satisfies StrictShapeCase[]);

  it.each<[string, unknown]>([
    ['no signals', []],
    ['nothing logged for one day', [{ kind: 'nothingLogged', days: 1 }]],
  ])('a signal list may hold %s', (_case, list) => {
    expect(clientRowOverviewSchema.parse({ ...clientRowOverview, signals: list })).toEqual({
      ...clientRowOverview,
      signals: list,
    });
  });

  it.each<[string, unknown]>([
    ['an unknown kind', { kind: 'lateVideo' }],
    ['nothing logged without its days', { kind: 'nothingLogged' }],
    ['nothing logged for 0 days', { kind: 'nothingLogged', days: 0 }],
    ['nothing logged for a fraction of a day', { kind: 'nothingLogged', days: 1.5 }],
    ['more pain with its value', { kind: 'morePain', pain: 'more' }],
    [
      'an end date passed with an end date in 2100',
      { kind: 'endDatePassed', endDate: '2100-01-01' },
    ],
  ])('a signal refuses %s', (_case, signal) => {
    expect(signalSchema.safeParse(signal).success).toBe(false);
  });

  it.each<[string, unknown]>([
    ['no trajectory and no next one', { ...clientRowOverview, trajectory: null, next: null }],
    [
      'a planned trajectory with no week',
      {
        ...clientRowOverview,
        trajectory: { state: 'planned', startDate: '2027-03-01', week: null },
      },
    ],
    [
      'an ended trajectory with no week',
      { ...clientRowOverview, trajectory: { state: 'ended', startDate: '2027-03-01', week: null } },
    ],
    ['no open items', { ...clientRowOverview, openItems: 0 }],
  ])("a client's row accepts %s", (_case, body) => {
    expect(clientRowOverviewSchema.parse(body)).toEqual(body);
  });

  it.each<[string, string, unknown]>([
    ['a negative count of open items', 'openItems', -1],
    ['open items as a list', 'openItems', [openTraining]],
    [
      'a trajectory in the next state',
      'trajectory',
      { state: 'next', startDate: '2027-03-01', week: null },
    ],
    ['a trajectory without its start date', 'trajectory', { state: 'planned', week: null }],
    [
      'a running trajectory without its start date',
      'trajectory',
      { state: 'running', week: { number: 3, of: 12 } },
    ],
    [
      'a trajectory starting in 2100',
      'trajectory',
      { state: 'planned', startDate: '2100-01-01', week: null },
    ],
    [
      'a next trajectory with its end date',
      'next',
      { startDate: '2027-05-24', endDate: '2027-08-15' },
    ],
  ])("a client's row refuses %s", (_case, key, value) => {
    expect(clientRowOverviewSchema.safeParse({ ...clientRowOverview, [key]: value }).success).toBe(
      false,
    );
  });

  it('an open training never edited has no edit time', () => {
    const item = { ...openTraining, editedAt: null, itemTime: openTraining.loggedAt };

    expect(openItemSchema.parse(item)).toEqual(item);
  });

  it.each<[string, unknown]>([
    ['an unknown kind', { ...openTraining, kind: 'message' }],
    ['a time without milliseconds', { ...openTraining, itemTime: '2027-03-04T09:00:00Z' }],
    ['more pain as a pain value', { ...openTraining, morePain: 'more' }],
    ['an empty workout name', { ...openTraining, workoutName: '' }],
    ['a note', { ...openTraining, note: 'Knee hurt.' }],
  ])('an open item refuses %s', (_case, item) => {
    expect(openItemSchema.safeParse(item).success).toBe(false);
  });

  it.each<[string, unknown]>([
    [
      'nothing open, no mark, no trajectory and no days of its own',
      {
        ...clientOverview,
        signals: [],
        openItems: [],
        handled: null,
        trajectory: null,
        next: null,
        days: { own: null, practice: 7 },
      },
    ],
    [
      'a mark not undone, which can be undone',
      changedAt(clientOverview, ['handled'], (handled) => {
        handled.undone = null;
        handled.canUndo = true;
      }),
    ],
  ])("a client's overview accepts %s", (_case, body) => {
    expect(clientOverviewSchema.parse(body)).toEqual(body);
  });

  it.each<[string, Path, string, unknown]>([
    ['own days of 0', ['days'], 'own', 0],
    ['own days of 91', ['days'], 'own', 91],
    ['no practice days', ['days'], 'practice', null],
    ['a mark up to a time without milliseconds', ['handled'], 'upTo', '2027-03-03T16:00:00Z'],
    ['a mark whose undo is not a boolean', ['handled'], 'canUndo', 'yes'],
    ['a trajectory in an unknown state', ['trajectory'], 'state', 'paused'],
  ])("a client's overview refuses %s", (_case, path, key, value) => {
    const body = changedAt(clientOverview, path, (target) => {
      target[key] = value;
    });

    expect(clientOverviewSchema.safeParse(body).success).toBe(false);
  });

  it.each<[string, unknown]>([
    ['an unknown kind', { kind: 'messageSent', by, at: '2027-03-04T08:15:00.123Z' }],
    ['a training logged with its note', { ...feedItems[0], note: 'Knee hurt.' }],
    [
      'a training edited with more pain, which only its logging shows',
      { ...feedItems[1], morePain: true },
    ],
    ['a mark with its time up to', { ...feedItems[2], upTo: '2027-03-03T16:00:00.000Z' }],
    ['a start in an unknown slot', { ...feedItems[4], slot: 'previous' }],
    ['a change without its old dates', { ...feedItems[5], from: null }],
    ['an end with no author', { ...feedItems[6], by: null }],
    ['a time with an offset', { ...feedItems[6], at: '2027-05-20T17:00:00.000+02:00' }],
  ])('a feed item refuses %s', (_case, item) => {
    expect(feedItemSchema.safeParse(item).success).toBe(false);
  });

  it('a feed page may be empty', () => {
    const body = { items: [], hasMore: false };

    expect(feedPageSchema.parse(body)).toEqual(body);
  });
});
