import { practiceSettingsSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow, refusedInAFailedTransaction } from '../../test-support/databases.ts';
import { makeAccount, makeMembership, makeOrganisation } from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectRefused,
  notOwners,
} from '../../test-support/route-tests.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type OwnerScope } from '../access/authorise.ts';
import { practiceSettings } from './overview.service.ts';

const moment = new Date('2026-12-18T09:00:00.000Z');
const minute = 60_000;
const stale = new Date(moment.getTime() - 15 * minute - 1);

const path = '/api/practice-settings';

/**
 * Two organisations: the first with the practice's inactivity days at 10 and its owner signed in,
 * their last code entered at `ownerCodeAt` — just now unless told otherwise — and a client with a
 * team member; the second with the default days and its owner signed in with a fresh code.
 */
async function practice(clock: TestClock, ownerCodeAt: Date | null = moment) {
  const first = await makeOrganisation({ name: 'Praktijk Een', inactivityDays: 10 });
  const second = await makeOrganisation({ name: 'Praktijk Twee' });
  const owner = await signInAs(first, 'owner', { clock, secondStepAt: ownerCodeAt });
  const client = await makeAccount(first, { role: 'client', name: 'Robin Cliënt' });
  const member = await makeAccount(first, { role: 'practitioner', name: 'Bo Lid' });
  await makeMembership(client, member);
  const otherOwner = await signInAs(second, 'owner', { clock, secondStepAt: moment });
  return { first, second, owner, client, otherOwner };
}

/** The practice's inactivity days of an organisation, as the owner role reads its row. */
async function daysOf(organisation: { readonly id: string }): Promise<unknown> {
  return (await ownerRow('organisations', organisation.id))?.inactivity_days;
}

/** The body of every change a caller sends: one the owner would be served, and some that are not. */
const bodies = [
  ['a valid body', { inactivityDays: 21 }],
  ['a body outside the range', { inactivityDays: 0 }],
  ['a text that is not JSON', 'not json'],
] as const;

describe('GET /api/practice-settings', () => {
  it("answers the owner the practice's inactivity days and nothing else, changing no row", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('GET', path, w.owner.cookie);

    expect(response.status).toBe(200);
    expect(practiceSettingsSchema.parse(await response.clone().json())).toEqual({
      inactivityDays: 10,
    });
    expect(await response.json()).toEqual({ inactivityDays: 10 });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers 7 to the owner of a new organisation', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);

    const response = await call('GET', path, w.otherOwner.cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inactivityDays: 7 });
  });

  it.each([
    ['never entered', null],
    ['15 minutes and one millisecond old', stale],
  ])('answers the owner whose last code is %s, a read needing no fresh code', async (_when, at) => {
    const clock = testClock(moment);
    const w = await practice(clock, at);
    const { call } = await appWithRecordingMailer(clock);

    const response = await call('GET', path, w.owner.cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inactivityDays: 10 });
  });

  it.each(notOwners)('answers %s with %s %s, changing nothing', async (who, status, code) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const cookie = await cookieOf(who, w.first, clock);
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('GET', path, cookie);

    expect(await response.clone().text()).not.toContain('inactivityDays');
    await expectRefused(response, status, code);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers a member of the client's team who is not the owner, their code fresh, with not_allowed", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const member = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.client,
      secondStepAt: moment,
    });
    const { call } = await appWithRecordingMailer(clock);

    await expectRefused(await call('GET', path, member.cookie), 403, 'not_allowed');
  });
});

describe('PUT /api/practice-settings', () => {
  it("sets the practice's inactivity days for the owner with a fresh code, answering 204 with no body, changing nothing else in either organisation, and the change is read back", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('PUT', path, w.owner.cookie, { inactivityDays: 21 });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    const organisation = before.first.organisation as Record<string, unknown>;
    expect(await bothOf(w.first, w.second)).toEqual({
      ...before,
      first: { ...before.first, organisation: { ...organisation, inactivity_days: 21 } },
    });
    expect(await (await call('GET', path, w.owner.cookie)).json()).toEqual({ inactivityDays: 21 });
  });

  it.each([1, 90])('sets %i, a bound of the range', async (days) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);

    const response = await call('PUT', path, w.owner.cookie, { inactivityDays: days });

    expect(response.status).toBe(204);
    expect(await daysOf(w.first)).toBe(days);
  });

  it.each<[string, unknown]>([
    ['0, below the range', { inactivityDays: 0 }],
    ['91, above the range', { inactivityDays: 91 }],
    ['a negative number', { inactivityDays: -7 }],
    ['a number that is not whole', { inactivityDays: 7.5 }],
    ['a number as a text', { inactivityDays: '14' }],
    ['null', { inactivityDays: null }],
    ['no inactivityDays', {}],
    ['another key beside inactivityDays', { inactivityDays: 14, onlineHours: 'all day' }],
    ['a list', [{ inactivityDays: 14 }]],
    ['a text that is not JSON', 'not json'],
  ])('answers the owner invalid_input for %s, changing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('PUT', path, w.owner.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['never entered', null],
    ['15 minutes and one millisecond old', stale],
  ])(
    'answers the owner whose last code is %s with second_step_required, changing nothing',
    async (_when, at) => {
      const clock = testClock(moment);
      const w = await practice(clock, at);
      const { call } = await appWithRecordingMailer(clock);
      const before = await bothOf(w.first, w.second);

      const response = await call('PUT', path, w.owner.cookie, { inactivityDays: 21 });

      await expectRefused(response, 403, 'second_step_required');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(await daysOf(w.first)).toBe(10);
    },
  );

  it.each(
    notOwners.flatMap(([who, status, code]) =>
      bodies.map(([what, body]) => ({ who, status, code, what, body })),
    ),
  )(
    'answers $who with $status $code for $what, changing nothing',
    async ({ who, status, code, body }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const { call } = await appWithRecordingMailer(clock);
      const before = await bothOf(w.first, w.second);

      const response = await call('PUT', path, cookie, body);

      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("answers a member of the client's team who is not the owner, their code fresh, with not_allowed, changing nothing; the owner is served by the same request", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const member = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.client,
      secondStepAt: moment,
    });
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('PUT', path, member.cookie, { inactivityDays: 21 });

    await expectRefused(response, 403, 'not_allowed');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect((await call('PUT', path, w.owner.cookie, { inactivityDays: 21 })).status).toBe(204);
  });

  it("lets the owner of another organisation set only their own organisation's days, leaving this organisation's as they were", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { call } = await appWithRecordingMailer(clock);
    const before = await bothOf(w.first, w.second);

    const response = await call('PUT', path, w.otherOwner.cookie, { inactivityDays: 30 });

    expect(response.status).toBe(204);
    expect(await daysOf(w.second)).toBe(30);
    expect((await bothOf(w.first, w.second)).first).toEqual(before.first);
    expect(await (await call('GET', path, w.owner.cookie)).json()).toEqual({ inactivityDays: 10 });
  });
});

describe('practiceSettings, the read behind GET /api/practice-settings', () => {
  it('refuses, before any query, a value that is not a real OwnerScope: a copy, an object with its fields, a cast object, the owner change scope, a practitioner scope', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const owner = actorOf(w.owner);
    const scope = authorise.owner(owner);
    const scopes: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, account: { id: scope.account.id } },
      Object.assign(Object.create(Object.getPrototypeOf(scope)), { ...scope }),
      authorise.ownerChange(owner, clock),
      authorise.practitioner(owner),
    ];

    const refusals = [];
    for (const forged of scopes) {
      refusals.push(
        await refusedInAFailedTransaction(w.first, (ctx) =>
          practiceSettings(ctx, forged as OwnerScope),
        ),
      );
    }

    expect(refusals).toEqual(Array(scopes.length).fill(new Error('Not an owner scope.')));
  });
});
