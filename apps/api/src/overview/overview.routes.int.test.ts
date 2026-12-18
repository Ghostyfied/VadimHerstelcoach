import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeInactivityDays,
  makeMembership,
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
import { setDays } from './overview.service.ts';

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

describe('setDays, handed a value that is not a real ClientTeamScope', () => {
  it('refuses a copy or a cast of a real scope, and any other scope, before any query, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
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

    const refusals: unknown[] = [];
    for (const value of wrong) {
      refusals.push(
        await refusedInAFailedTransaction(w.first, (ctx) =>
          setDays(ctx, value as ClientTeamScope, 14, clock),
        ),
      );
    }

    expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The real scope is served.
    await inOrganisation(w.first, (ctx) => setDays(ctx, real, 14, clock));
    expect(await rowsOfClient(w.first, w.self.account.id)).toEqual([
      robinsRow(w, 14, w.member.account, moment),
    ]);
  });
});
