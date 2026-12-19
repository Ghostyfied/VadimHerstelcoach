import { randomUUID } from 'node:crypto';
import { type TrainingView, trainingViewSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  makeAccount,
  makeSchemaVersion,
  makeTraining,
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
const robinsNote = 'Mijn knie zeurt sinds gisteren';

/**
 * Two organisations. In the first: Robin, a client, signed in, with a training of his schema —
 * logged with a note and pain `more`, then edited — and Bo, signed in, on his team; Olle, a
 * practitioner on no team; the owner, on no team; Ab, another client, signed in, with a training of
 * his own. In the second: Els, a practitioner, signed in, on the team of Eva, a client with a
 * training of hers.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid' },
  });
  const outsider = await signInAs(first, 'practitioner', { clock, account: { name: 'Olle' } });
  const owner = await signInAs(first, 'owner', { clock, secondStepAt: moment });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const eva = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: eva,
    account: { name: 'Els Elders' },
  });
  const training = await makeTraining(await makeSchemaVersion(self.account, member.account), {
    loggedAt: new Date('2026-12-17T08:00:00.000Z'),
    loggedOn: '2026-12-17',
    editedAt: new Date('2026-12-17T19:30:00.250Z'),
    note: robinsNote,
    pains: ['more'],
  });
  const absTraining = await makeTraining(
    await makeSchemaVersion(anotherClient.account, member.account),
  );
  const evasTraining = await makeTraining(await makeSchemaVersion(eva, elsewhere.account));
  return {
    first,
    second,
    self,
    member,
    outsider,
    owner,
    anotherClient,
    eva,
    elsewhere,
    training,
    absTraining,
    evasTraining,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

const trainingPath = (clientId: string, trainingId: string) =>
  `/api/clients/${clientId}/trainings/${trainingId}`;

/** The response's body, parsed with the shared training schema; the status must be 200. */
async function viewIn(response: Response): Promise<TrainingView> {
  expect(response.status).toBe(200);
  return trainingViewSchema.parse(await response.json());
}

/** Robin's training as stored, written as the route answers it. */
const robinsView = (w: World): TrainingView => {
  const [line] = w.training.lines;
  if (line === undefined) {
    throw new Error("Robin's training has no line.");
  }
  return {
    id: w.training.id,
    loggedAt: '2026-12-17T08:00:00.000Z',
    loggedOn: '2026-12-17',
    editedAt: '2026-12-17T19:30:00.250Z',
    workoutName: 'Training A',
    note: robinsNote,
    lines: [
      {
        lineKey: line.lineKey,
        exerciseName: 'Kniebuiging',
        measure: 'repetitions',
        prescribed: { sets: 3, amount: 10, weightKg: null },
        effort: null,
        pain: 'more',
        sets: Array.from({ length: 3 }, () => ({
          amount: 10,
          weightKg: null,
          done: true,
          asPrescribed: true,
        })),
      },
    ],
  };
};

type Caller = readonly [string, number, string, (w: World) => string | undefined];

// Kind A, about Robin: callers 2, 3, 5, 6 and 7 of the matrix.
const kindARefused: readonly Caller[] = [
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

describe('GET /api/clients/:clientId/trainings/:trainingId, for the callers of kind A', () => {
  it.each([
    ["a member of Robin's team", (w: World) => w.member.cookie],
    ['Robin himself', (w: World) => w.self.cookie],
  ])('answers %s the stored training, as Robin reads it himself', async (_who, cookieOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const view = await viewIn(
      await routes.call('GET', trainingPath(w.self.account.id, w.training.id), cookieOf(w)),
    );

    expect(view).toEqual(robinsView(w));
    expect(view).toEqual(
      await viewIn(await routes.call('GET', `/api/me/trainings/${w.training.id}`, w.self.cookie)),
    );
  });

  it.each(kindARefused)(
    "answers %s with %s %s, naming nothing of Robin's training and changing nothing",
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const path = trainingPath(w.self.account.id, w.training.id);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('GET', path, cookieOf(w));

      await expectRefused(response.clone(), status, code);
      const text = await response.text();
      for (const name of ['Training A', robinsNote, w.training.id, 'more']) {
        expect(text).not.toContain(name);
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      expect((await routes.call('GET', path, w.member.cookie)).status).toBe(200);
    },
  );

  it.each([
    ["Ab's training, of another client of the organisation", (w: World) => w.absTraining.id],
    ["Eva's training, of another organisation's client", (w: World) => w.evasTraining.id],
    ["Robin's training's id in upper case", (w: World) => w.training.id.toUpperCase()],
    ['abc, a text that is not an id', () => 'abc'],
    ['an unknown id', () => randomUUID()],
  ])(
    'answers not_found under Robin, to a member of his team and to Robin himself, for %s',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const path = trainingPath(w.self.account.id, idOf(w));

      for (const cookie of [w.member.cookie, w.self.cookie]) {
        await expectRefused(await routes.call('GET', path, cookie), 404, 'not_found');
      }
    },
  );

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["Ab's id, though the training is Robin's", (w: World) => w.anotherClient.account.id],
    ["Eva's id, another organisation's client", (w: World) => w.eva.id],
  ])(
    "answers not_found to a member of Robin's team and to Robin for %s as the client",
    async (_what, clientIdOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const path = trainingPath(clientIdOf(w), w.training.id);

      for (const cookie of [w.member.cookie, w.self.cookie]) {
        await expectRefused(await routes.call('GET', path, cookie), 404, 'not_found');
      }
    },
  );
});

describe("the team's training answer", () => {
  it("holds exactly the shared schema's keys, at every level, to the team and to the client", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    for (const cookie of [w.member.cookie, w.self.cookie]) {
      const response = await routes.call(
        'GET',
        trainingPath(w.self.account.id, w.training.id),
        cookie,
      );
      const body = (await response.clone().json()) as {
        lines: { prescribed: object; sets: object[] }[];
      };
      await viewIn(response);
      expect(Object.keys(body).sort()).toEqual(Object.keys(trainingViewSchema.shape).sort());
      const [line] = body.lines;
      expect(Object.keys(line ?? {}).sort()).toEqual(
        ['effort', 'exerciseName', 'lineKey', 'measure', 'pain', 'prescribed', 'sets'].sort(),
      );
      expect(Object.keys(line?.prescribed ?? {}).sort()).toEqual(['amount', 'sets', 'weightKg']);
      expect(Object.keys(line?.sets[0] ?? {}).sort()).toEqual(
        ['amount', 'asPrescribed', 'done', 'weightKg'].sort(),
      );
    }
  });
});

describe("the log of reading a training through the team's route", () => {
  it('holds neither the note nor the pain value', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const path = trainingPath(w.self.account.id, w.training.id);

    const read = [
      await viewIn(await routes.call('GET', path, w.member.cookie)),
      await viewIn(await routes.call('GET', path, w.self.cookie)),
    ];

    expect(read.map((view) => [view.note, view.lines[0]?.pain])).toEqual([
      [robinsNote, 'more'],
      [robinsNote, 'more'],
    ]);
    // Each request was logged, with its route.
    expect(routes.capture.entries.map((entry) => entry.route)).toEqual([
      '/api/clients/:clientId/trainings/:trainingId',
      '/api/clients/:clientId/trainings/:trainingId',
    ]);
    const logText = JSON.stringify(routes.capture.entries);
    for (const kept of [robinsNote, 'more', 'pain', 'note']) {
      expect(logText).not.toContain(kept);
    }
  });
});
