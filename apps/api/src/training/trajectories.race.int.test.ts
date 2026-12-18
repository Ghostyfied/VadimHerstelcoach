import { trajectoryStartResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  untilALockIsAwaited,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeTrajectory, twoOrganisations } from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import type { Database } from '../db/database.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-18T09:00:00.000Z');
const nextDates = { startDate: '2027-01-04', endDate: '2027-03-28' };

/** Robin, a client, whose team has two members, Bo and Cor, all signed in. */
async function team(clock: TestClock) {
  const [first] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', { clock, memberOf: self.account });
  const colleague = await signInAs(first, 'practitioner', { clock, memberOf: self.account });
  return { first, self, member, colleague };
}

type Team = Awaited<ReturnType<typeof team>>;

/**
 * This worker's real database, except that a transaction, once its work has run, waits for
 * `release` before it commits; `reached` resolves once the work has run. For holding one request's
 * writes uncommitted while a second request, on a connection of its own, meets them.
 */
function heldDatabase() {
  let reach = (): void => {};
  let release = (): void => {};
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const db: Database = {
    ...workerDatabase(),
    inOrganisation: (source, fn) =>
      workerDatabase().inOrganisation(source, async (ctx) => {
        try {
          return await fn(ctx);
        } finally {
          reach();
          await released;
        }
      }),
  };
  return { db, reached, release };
}

/**
 * Sends `first` through an app whose transaction is held once its work has run, then `second`
 * through an app of its own; once `second` waits for a lock — or has settled, which the test's
 * `waited` then shows — commits `first`, and answers both responses.
 */
type Call = Awaited<ReturnType<typeof appWithRecordingMailer>>['call'];

async function oneThenTheOther(
  clock: TestClock,
  first: (call: Call) => ReturnType<Call>,
  second: (call: Call) => ReturnType<Call>,
) {
  const held = heldDatabase();
  const holding = await appWithRecordingMailer(clock, { db: held.db });
  const plain = await appWithRecordingMailer(clock);
  const firstAnswer = Promise.resolve(first(holding.call));
  // A send that fails is reported where it is awaited below, not as an unhandled rejection.
  firstAnswer.catch(() => {});
  await held.reached;
  let settled = false;
  const secondAnswer = Promise.resolve(second(plain.call)).finally(() => {
    settled = true;
  });
  secondAnswer.catch(() => {});
  await untilALockIsAwaited(() => settled);
  const waited = !settled;
  held.release();
  return { first: await firstAnswer, second: await secondAnswer, waited };
}

const startPath = (t: Team) => `/api/clients/${t.self.account.id}/trajectories`;
const changePath = (t: Team, id: string) => `/api/clients/${t.self.account.id}/trajectories/${id}`;
const endPath = (t: Team, id: string) => `/api/clients/${t.self.account.id}/trajectories/${id}/end`;

/** Robin's trajectories as the owner role reads them, dates as `YYYY-MM-DD`, oldest first. */
async function storedOf(t: Team) {
  const { rows } = await workerOwnerPool().query(
    `select id, slot, start_date::text as "startDate", end_date::text as "endDate",
            started_by as "startedBy", ended_at as "endedAt"
     from trajectories where client_account_id = $1 order by started_at, id`,
    [t.self.account.id],
  );
  return rows;
}

/** Robin's changes of dates, oldest first. */
async function changesOf(t: Team) {
  const { rows } = await workerOwnerPool().query(
    `select trajectory_id as "trajectoryId", to_start_date::text as "toStartDate",
            to_end_date::text as "toEndDate"
     from trajectory_changes where client_account_id = $1 order by changed_at, id`,
    [t.self.account.id],
  );
  return rows;
}

/** Robin's running current trajectory, from 5 January 2026, and, with `next`, a next one. */
async function trajectoriesOf(t: Team, { next = false } = {}) {
  const current = await makeTrajectory(t.self.account, t.member.account);
  const waiting = next
    ? await makeTrajectory(t.self.account, t.member.account, {
        slot: 'next',
        ...nextDates,
        startedAt: new Date('2026-06-01T09:00:00.000Z'),
      })
    : null;
  return { current, next: waiting };
}

describe('the trajectory routes, on two database connections', () => {
  // The second start waits on the partial unique index, not on a row lock: with no open row, the
  // locked read holds nothing. It proves the index's refusal; the start's lock is the next test's.
  it('answers one of two starts at once 201 and the other, which waits for the first, conflict: one trajectory is stored', async () => {
    const clock = testClock(moment);
    const t = await team(clock);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', startPath(t), t.member.cookie, nextDates),
      (call) =>
        call('POST', startPath(t), t.colleague.cookie, { startDate: '2027-02-01', weeks: 8 }),
    );

    expect(waited).toBe(true);
    expect(first.status).toBe(201);
    const { id } = (await first.json()) as { id: string };
    await expectRefused(second, 409, 'conflict');
    expect(await storedOf(t)).toEqual([
      {
        id,
        slot: 'current',
        ...nextDates,
        startedBy: t.member.account.id,
        endedAt: null,
      },
    ]);
  });

  // The start's lock: without it the start reads the current one still open, takes slot `next`
  // without waiting, and leaves a next with no current.
  it('starts the current one when a start waits for an end of the current, which left none open', async () => {
    const clock = testClock(moment);
    const t = await team(clock);
    const { current } = await trajectoriesOf(t);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', endPath(t, current.id), t.member.cookie, { expectedSlot: 'current' }),
      (call) => call('POST', startPath(t), t.colleague.cookie, nextDates),
    );

    expect(waited).toBe(true);
    expect(first.status).toBe(204);
    expect(second.status).toBe(201);
    const { id, slot } = trajectoryStartResponseSchema.parse(await second.json());
    expect(slot).toBe('current');
    expect(await storedOf(t)).toEqual([
      expect.objectContaining({ id: current.id, slot: 'current', endedAt: moment }),
      expect.objectContaining({ id, slot: 'current', ...nextDates, endedAt: null }),
    ]);
  });

  // The outcome only: without the end's locked read, its conditional update would wait on the
  // change's row lock all the same. The end's lock is proved by the last test of this file.
  it('ends the changed trajectory when an end waits for a change of its dates', async () => {
    const clock = testClock(moment);
    const t = await team(clock);
    const { current } = await trajectoriesOf(t);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('PUT', changePath(t, current.id), t.member.cookie, {
          expectedSlot: 'current',
          startDate: '2026-01-05',
          endDate: '2027-01-31',
        }),
      (call) =>
        call('POST', endPath(t, current.id), t.colleague.cookie, { expectedSlot: 'current' }),
    );

    expect(waited).toBe(true);
    expect([first.status, second.status]).toEqual([204, 204]);
    expect(await storedOf(t)).toEqual([
      expect.objectContaining({
        id: current.id,
        startDate: '2026-01-05',
        endDate: '2027-01-31',
        endedAt: moment,
      }),
    ]);
    expect(await changesOf(t)).toEqual([
      { trajectoryId: current.id, toStartDate: '2026-01-05', toEndDate: '2027-01-31' },
    ]);
  });

  // The change's lock: without it the change reads its row unlocked, and `updateDates`, which takes
  // only a row read with the lock in its transaction, refuses it.
  it('refuses with conflict a change of dates that waits for an end of the same trajectory, storing no change', async () => {
    const clock = testClock(moment);
    const t = await team(clock);
    const { current } = await trajectoriesOf(t);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('POST', endPath(t, current.id), t.colleague.cookie, { expectedSlot: 'current' }),
      (call) =>
        call('PUT', changePath(t, current.id), t.member.cookie, {
          expectedSlot: 'current',
          startDate: '2026-01-05',
          endDate: '2027-01-31',
        }),
    );

    expect(waited).toBe(true);
    expect(first.status).toBe(204);
    await expectRefused(second, 409, 'conflict');
    expect(await storedOf(t)).toEqual([
      expect.objectContaining({
        id: current.id,
        startDate: '2026-01-05',
        endDate: '2026-03-29',
        endedAt: moment,
      }),
    ]);
    expect(await changesOf(t)).toEqual([]);
  });

  // The outcome only: the change locks both open rows, so an end without its locked read would
  // still wait, at its update, and promote the next with its new dates.
  it('makes the next the current one with its new dates when an end of the current waits for a change of the next', async () => {
    const clock = testClock(moment);
    const t = await team(clock);
    const { current, next } = await trajectoriesOf(t, { next: true });
    const nextId = next?.id ?? '';

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('PUT', changePath(t, nextId), t.member.cookie, {
          expectedSlot: 'next',
          startDate: '2027-02-01',
          endDate: '2027-04-25',
        }),
      (call) =>
        call('POST', endPath(t, current.id), t.colleague.cookie, { expectedSlot: 'current' }),
    );

    expect(waited).toBe(true);
    expect([first.status, second.status]).toEqual([204, 204]);
    expect(await storedOf(t)).toEqual([
      expect.objectContaining({ id: current.id, slot: 'current', endedAt: moment }),
      expect.objectContaining({
        id: nextId,
        slot: 'current',
        startDate: '2027-02-01',
        endDate: '2027-04-25',
        endedAt: null,
      }),
    ]);
  });

  // The end's lock: without it the second end would read the next still in slot `next` and end it.
  it('answers conflict, ending nothing, to an end of the next sent as the next that waits for an end of the current, which made it the current one', async () => {
    const clock = testClock(moment);
    const t = await team(clock);
    const { current, next } = await trajectoriesOf(t, { next: true });
    const nextId = next?.id ?? '';

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', endPath(t, current.id), t.member.cookie, { expectedSlot: 'current' }),
      (call) => call('POST', endPath(t, nextId), t.colleague.cookie, { expectedSlot: 'next' }),
    );

    expect(waited).toBe(true);
    expect(first.status).toBe(204);
    await expectRefused(second, 409, 'conflict');
    expect(await storedOf(t)).toEqual([
      expect.objectContaining({ id: current.id, endedAt: moment }),
      expect.objectContaining({ id: nextId, slot: 'current', ...nextDates, endedAt: null }),
    ]);
  });
});
