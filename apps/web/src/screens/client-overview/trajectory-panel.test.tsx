import {
  type ClientOverview,
  type ClientSummaryResponse,
  createTranslator,
  endDateForWeeks,
  type Language,
  type MeResponse,
  type TrajectoryView,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientOverviewAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  feedAnswer,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  trajectoryStartAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const overviewPath = `/api/clients/${clientId}/overview`;
const feedPath = `/api/clients/${clientId}/feed?limit=30`;
const trajectoriesPath = `/api/clients/${clientId}/trajectories`;

const sam = { id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', name: 'Sam Proef' };
const kees = { id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b', name: 'Kees Kracht' };

function samIn(language: Language): MeResponse {
  return { ...sam, role: 'practitioner', isOwner: false, language };
}

const summary: ClientSummaryResponse = {
  name: 'Chris Cliënt',
  state: 'active',
  team: [{ ...sam, roleLabel: 'physio', active: true }],
};

const nothing: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

/** The current trajectory, in its seventh week of twelve. */
const running: TrajectoryView = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  slot: 'current',
  state: 'running',
  startDate: '2026-11-02',
  endDate: '2027-01-24',
  week: { number: 7, of: 12 },
  startedBy: sam,
  startedAt: '2026-11-01T09:00:00.000Z',
  ended: null,
};

/** The current trajectory, before its start date. */
const planned: TrajectoryView = {
  ...running,
  state: 'planned',
  startDate: '2027-01-04',
  endDate: '2027-03-28',
  week: null,
};

/** The next trajectory, waiting for the running one to be ended. */
const waiting: TrajectoryView = {
  id: '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e',
  slot: 'next',
  state: 'next',
  startDate: '2027-01-25',
  endDate: '2027-04-18',
  week: null,
  startedBy: kees,
  startedAt: '2026-12-15T10:30:00.000Z',
  ended: null,
};

const endedAt = '2026-12-18T15:20:00.000Z';

/** The running trajectory, ended by Kees. */
const ended: TrajectoryView = {
  ...running,
  state: 'ended',
  week: null,
  ended: { by: kees, at: endedAt },
};

/**
 * The client's page for Sam, whose account is in `language`, once the trajectory panel is shown
 * for `overview`; what is asked after the overview and the activity is answered with `more`.
 */
async function pageOf(language: Language, overview: ClientOverview, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(samIn(language)),
    clientSummaryAnswer(summary),
    clientOverviewAnswer(overview),
    feedAnswer({ items: [], hasMore: false }),
    ...more,
  );
  renderApp(`/clients/${clientId}`, { preferred: language === 'nl' ? 'en' : 'nl' });
  const { t } = createTranslator(language);
  const main = await screen.findByRole('main');
  const panel = await within(main).findByRole('region', { name: t('trajectory.heading') });
  return { fake, main, panel, t, user: userEvent.setup() };
}

/** What was sent after the page's first five requests. */
function sentAfterLoading(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(5);
}

const reloads = [
  { method: 'GET', path: overviewPath, body: undefined },
  { method: 'GET', path: feedPath, body: undefined },
];

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the trajectory on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'says, in %s, that no trajectory was started, and offers to start one',
    async (language) => {
      const { panel, t } = await pageOf(language, nothing);

      expect(within(panel).getByText(t('trajectory.none'))).toBeVisible();
      expect(within(panel).getByRole('button', { name: t('trajectory.start') })).toBeVisible();
      expect(within(panel).queryByRole('button', { name: t('trajectory.change') })).toBeNull();
      expect(within(panel).queryByRole('button', { name: t('trajectory.end') })).toBeNull();
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows, in %s, a running trajectory’s dates and week, with "Change dates", "End trajectory" and "Set up the next trajectory"',
    async (language) => {
      const { panel, t } = await pageOf(language, { ...nothing, trajectory: running });

      expect(
        within(panel).getByText(
          t('trajectory.dates', {
            start: dayWithYearOf(running.startDate, language),
            end: dayWithYearOf(running.endDate, language),
          }),
        ),
      ).toBeVisible();
      expect(within(panel).getByText(t('trajectory.running', { number: 7, of: 12 }))).toBeVisible();
      expect(within(panel).getByRole('button', { name: t('trajectory.change') })).toBeVisible();
      expect(within(panel).getByRole('button', { name: t('trajectory.end') })).toBeVisible();
      expect(within(panel).getByRole('button', { name: t('trajectory.startNext') })).toBeVisible();
      expect(within(panel).queryByRole('button', { name: t('trajectory.start') })).toBeNull();
      expect(within(panel).queryByRole('button', { name: t('trajectory.remove') })).toBeNull();
    },
  );

  it('shows a planned trajectory as planned, with the day it starts', async () => {
    const { panel, t } = await pageOf('en', { ...nothing, trajectory: planned });

    expect(
      within(panel).getByText(
        t('trajectory.planned', { date: dayWithYearOf(planned.startDate, 'en') }),
      ),
    ).toBeVisible();
    expect(within(panel).getByRole('button', { name: t('trajectory.change') })).toBeVisible();
    expect(within(panel).getByRole('button', { name: t('trajectory.end') })).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, a waiting next trajectory’s dates, that it waits, with its own "Change dates" and "Remove", and no second "Set up the next trajectory"',
    async (language) => {
      const { panel, t } = await pageOf(language, {
        ...nothing,
        trajectory: running,
        next: waiting,
      });

      const next = within(panel).getByRole('region', { name: t('trajectory.next') });
      expect(
        within(next).getByText(
          t('trajectory.dates', {
            start: dayWithYearOf(waiting.startDate, language),
            end: dayWithYearOf(waiting.endDate, language),
          }),
        ),
      ).toBeVisible();
      expect(within(next).getByText(t('trajectory.nextWaits'))).toBeVisible();
      expect(within(next).getByRole('button', { name: t('trajectory.change') })).toBeVisible();
      expect(within(next).getByRole('button', { name: t('trajectory.remove') })).toBeVisible();
      expect(within(panel).getAllByRole('button', { name: t('trajectory.change') })).toHaveLength(
        2,
      );
      expect(within(panel).queryByRole('button', { name: t('trajectory.startNext') })).toBeNull();
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows, in %s, an ended trajectory with nothing open: its dates and who ended it when, and "Start a trajectory"',
    async (language) => {
      const { panel, t } = await pageOf(language, { ...nothing, trajectory: ended });

      expect(
        within(panel).getByText(
          t('trajectory.dates', {
            start: dayWithYearOf(ended.startDate, language),
            end: dayWithYearOf(ended.endDate, language),
          }),
        ),
      ).toBeVisible();
      expect(
        within(panel).getByText(
          t('trajectory.ended', { name: 'Kees Kracht', when: momentOf(endedAt, language) }),
        ),
      ).toBeVisible();
      expect(within(panel).getByRole('button', { name: t('trajectory.start') })).toBeVisible();
      expect(within(panel).queryByRole('button', { name: t('trajectory.change') })).toBeNull();
      expect(within(panel).queryByRole('button', { name: t('trajectory.end') })).toBeNull();
    },
  );
});

describe('starting a trajectory on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'starts, in %s, a trajectory of a number of weeks, showing the end date it gives, then loads the overview and the activity again',
    async (language) => {
      const { fake, panel, t, user } = await pageOf(
        language,
        nothing,
        trajectoryStartAnswer({ id: planned.id, slot: 'current' }),
        clientOverviewAnswer({ ...nothing, trajectory: planned }),
        feedAnswer({ items: [], hasMore: false }),
      );

      await user.click(within(panel).getByRole('button', { name: t('trajectory.start') }));
      const form = within(panel).getByRole('form', { name: t('trajectory.start') });
      await user.type(within(form).getByLabelText(t('trajectory.form.startDate')), '2027-01-04');
      await user.type(within(form).getByLabelText(t('trajectory.form.weeks')), '12');
      expect(
        within(form).getByText(
          t('trajectory.form.endsOn', {
            date: dayWithYearOf(endDateForWeeks('2027-01-04', 12), language),
          }),
        ),
      ).toBeVisible();
      await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

      expect(
        await within(panel).findByText(
          t('trajectory.planned', { date: dayWithYearOf(planned.startDate, language) }),
        ),
      ).toBeVisible();
      expect(within(panel).queryByRole('form')).toBeNull();
      expect(sentAfterLoading(fake)).toEqual([
        { method: 'POST', path: trajectoriesPath, body: { startDate: '2027-01-04', weeks: 12 } },
        ...reloads,
      ]);
    },
  );

  it('starts a trajectory up to an end date typed in', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      nothing,
      trajectoryStartAnswer({ id: planned.id, slot: 'current' }),
      clientOverviewAnswer({ ...nothing, trajectory: planned }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.start') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.start') });
    await user.type(within(form).getByLabelText(t('trajectory.form.startDate')), '2027-01-04');
    await user.click(within(form).getByRole('radio', { name: t('trajectory.form.byEndDate') }));
    await user.type(within(form).getByLabelText(t('trajectory.form.endDate')), '2027-03-28');
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    await waitFor(() => expect(sentAfterLoading(fake)).toHaveLength(3));
    expect(sentAfterLoading(fake)[0]).toEqual({
      method: 'POST',
      path: trajectoriesPath,
      body: { startDate: '2027-01-04', endDate: '2027-03-28' },
    });
  });

  it('sets up the next trajectory with the same form while a current one is open and no next', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running },
      trajectoryStartAnswer({ id: waiting.id, slot: 'next' }),
      clientOverviewAnswer({ ...nothing, trajectory: running, next: waiting }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.startNext') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.startNext') });
    await user.type(within(form).getByLabelText(t('trajectory.form.startDate')), '2027-01-25');
    await user.type(within(form).getByLabelText(t('trajectory.form.weeks')), '12');
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    const next = await within(panel).findByRole('region', { name: t('trajectory.next') });
    expect(within(next).getByText(t('trajectory.nextWaits'))).toBeVisible();
    expect(within(panel).queryByRole('button', { name: t('trajectory.startNext') })).toBeNull();
    expect(sentAfterLoading(fake)).toEqual([
      { method: 'POST', path: trajectoriesPath, body: { startDate: '2027-01-25', weeks: 12 } },
      ...reloads,
    ]);
  });

  it('says a start was refused as conflict in its own words, closes the form and shows the trajectories as they are now', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running },
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({ ...nothing, trajectory: running, next: waiting }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.startNext') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.startNext') });
    await user.type(within(form).getByLabelText(t('trajectory.form.startDate')), '2027-02-01');
    await user.type(within(form).getByLabelText(t('trajectory.form.weeks')), '4');
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      t('trajectory.conflict.start'),
    );
    expect(await within(panel).findByRole('region', { name: t('trajectory.next') })).toBeVisible();
    expect(within(panel).queryByRole('form')).toBeNull();
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(sentAfterLoading(fake).slice(1)).toEqual(reloads);
  });

  it('closes the form without sending anything on "Cancel"', async () => {
    const { fake, panel, t, user } = await pageOf('en', nothing);

    await user.click(within(panel).getByRole('button', { name: t('trajectory.start') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.start') });
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.cancel') }));

    expect(within(panel).queryByRole('form')).toBeNull();
    expect(within(panel).getByRole('button', { name: t('trajectory.start') })).toBeVisible();
    expect(sentAfterLoading(fake)).toEqual([]);
  });
});

describe('changing a trajectory’s dates on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'changes, in %s, the end date of a running trajectory, whose start date stays as it is, sending the slot shown',
    async (language) => {
      const changed = { ...running, endDate: '2027-02-07' };
      const { fake, panel, t, user } = await pageOf(
        language,
        { ...nothing, trajectory: running },
        noContentAnswer(204),
        clientOverviewAnswer({ ...nothing, trajectory: changed }),
        feedAnswer({ items: [], hasMore: false }),
      );

      await user.click(within(panel).getByRole('button', { name: t('trajectory.change') }));
      const form = within(panel).getByRole('form', { name: t('trajectory.change') });
      expect(within(form).queryByLabelText(t('trajectory.form.startDate'))).toBeNull();
      expect(within(form).getByText(t('trajectory.form.startFixed'))).toBeVisible();
      expect(within(form).getByText(dayWithYearOf(running.startDate, language))).toBeVisible();
      const end = within(form).getByLabelText(t('trajectory.form.endDate'));
      expect(end).toHaveValue(running.endDate);
      await user.clear(end);
      await user.type(end, '2027-02-07');
      await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

      expect(
        await within(panel).findByText(
          t('trajectory.dates', {
            start: dayWithYearOf(running.startDate, language),
            end: dayWithYearOf('2027-02-07', language),
          }),
        ),
      ).toBeVisible();
      expect(within(panel).queryByRole('form')).toBeNull();
      expect(sentAfterLoading(fake)).toEqual([
        {
          method: 'PUT',
          path: `${trajectoriesPath}/${running.id}`,
          body: { expectedSlot: 'current', startDate: running.startDate, endDate: '2027-02-07' },
        },
        ...reloads,
      ]);
    },
  );

  it('changes a planned trajectory’s start date too, and sends a number of weeks as the end date it gives', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: planned },
      noContentAnswer(204),
      clientOverviewAnswer({ ...nothing, trajectory: planned }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.change') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.change') });
    const start = within(form).getByLabelText(t('trajectory.form.startDate'));
    expect(start).toHaveValue(planned.startDate);
    await user.clear(start);
    await user.type(start, '2027-01-11');
    await user.click(within(form).getByRole('radio', { name: t('trajectory.form.byWeeks') }));
    await user.type(within(form).getByLabelText(t('trajectory.form.weeks')), '6');
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    await waitFor(() => expect(sentAfterLoading(fake)).toHaveLength(3));
    expect(sentAfterLoading(fake)[0]).toEqual({
      method: 'PUT',
      path: `${trajectoriesPath}/${planned.id}`,
      body: {
        expectedSlot: 'current',
        startDate: '2027-01-11',
        endDate: endDateForWeeks('2027-01-11', 6),
      },
    });
  });

  it('changes the waiting next trajectory’s dates with the slot "next"', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running, next: waiting },
      noContentAnswer(204),
      clientOverviewAnswer({ ...nothing, trajectory: running, next: waiting }),
      feedAnswer({ items: [], hasMore: false }),
    );
    const next = within(panel).getByRole('region', { name: t('trajectory.next') });

    await user.click(within(next).getByRole('button', { name: t('trajectory.change') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.change') });
    const start = within(form).getByLabelText(t('trajectory.form.startDate'));
    await user.clear(start);
    await user.type(start, '2027-02-01');
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    await waitFor(() => expect(sentAfterLoading(fake)).toHaveLength(3));
    expect(sentAfterLoading(fake)[0]).toEqual({
      method: 'PUT',
      path: `${trajectoriesPath}/${waiting.id}`,
      body: { expectedSlot: 'next', startDate: '2027-02-01', endDate: waiting.endDate },
    });
  });

  it('says a change refused as conflict in its own words, and shows the trajectory as it is now', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running },
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({ ...nothing, trajectory: ended }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.change') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.change') });
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      t('trajectory.conflict.change'),
    );
    expect(
      await within(panel).findByText(
        t('trajectory.ended', { name: 'Kees Kracht', when: momentOf(endedAt, 'en') }),
      ),
    ).toBeVisible();
    expect(within(panel).queryByRole('form')).toBeNull();
    expect(sentAfterLoading(fake).slice(1)).toEqual(reloads);
  });
});

describe('ending and removing a trajectory on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'asks first, in %s, before ending the current trajectory; leaving it as it is sends nothing; ending it sends the slot shown and shows it ended',
    async (language) => {
      const { fake, panel, t, user } = await pageOf(
        language,
        { ...nothing, trajectory: running },
        noContentAnswer(204),
        clientOverviewAnswer({ ...nothing, trajectory: ended }),
        feedAnswer({ items: [], hasMore: false }),
      );

      await user.click(within(panel).getByRole('button', { name: t('trajectory.end') }));
      expect(within(panel).getByText(t('trajectory.endQuestion'))).toBeVisible();
      expect(within(panel).queryByRole('button', { name: t('trajectory.end') })).toBeNull();
      await user.click(within(panel).getByRole('button', { name: t('trajectory.endCancel') }));
      expect(within(panel).queryByText(t('trajectory.endQuestion'))).toBeNull();
      expect(sentAfterLoading(fake)).toEqual([]);

      await user.click(within(panel).getByRole('button', { name: t('trajectory.end') }));
      await user.click(within(panel).getByRole('button', { name: t('trajectory.endConfirm') }));

      expect(
        await within(panel).findByText(
          t('trajectory.ended', { name: 'Kees Kracht', when: momentOf(endedAt, language) }),
        ),
      ).toBeVisible();
      expect(sentAfterLoading(fake)).toEqual([
        {
          method: 'POST',
          path: `${trajectoriesPath}/${running.id}/end`,
          body: { expectedSlot: 'current' },
        },
        ...reloads,
      ]);
    },
  );

  it('says, when asking first, that a waiting next trajectory becomes the current one, and from when', async () => {
    const { panel, t, user } = await pageOf('en', {
      ...nothing,
      trajectory: running,
      next: waiting,
    });

    await user.click(within(panel).getByRole('button', { name: t('trajectory.end') }));

    expect(
      within(panel).getByText(
        t('trajectory.endQuestionNext', { date: dayWithYearOf(waiting.startDate, 'en') }),
      ),
    ).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'asks first, in %s, before removing the waiting next trajectory, then ends it with the slot "next"',
    async (language) => {
      const { fake, panel, t, user } = await pageOf(
        language,
        { ...nothing, trajectory: running, next: waiting },
        noContentAnswer(204),
        clientOverviewAnswer({ ...nothing, trajectory: running }),
        feedAnswer({ items: [], hasMore: false }),
      );
      const next = within(panel).getByRole('region', { name: t('trajectory.next') });

      await user.click(within(next).getByRole('button', { name: t('trajectory.remove') }));
      expect(within(next).getByText(t('trajectory.removeQuestion'))).toBeVisible();
      expect(sentAfterLoading(fake)).toEqual([]);
      await user.click(within(next).getByRole('button', { name: t('trajectory.removeConfirm') }));

      await waitFor(() =>
        expect(within(panel).queryByRole('region', { name: t('trajectory.next') })).toBeNull(),
      );
      expect(within(panel).getByRole('button', { name: t('trajectory.startNext') })).toBeVisible();
      expect(sentAfterLoading(fake)).toEqual([
        {
          method: 'POST',
          path: `${trajectoriesPath}/${waiting.id}/end`,
          body: { expectedSlot: 'next' },
        },
        ...reloads,
      ]);
    },
  );

  it('leaves the next trajectory as it is when the person keeps it', async () => {
    const { fake, panel, t, user } = await pageOf('en', {
      ...nothing,
      trajectory: running,
      next: waiting,
    });
    const next = within(panel).getByRole('region', { name: t('trajectory.next') });

    await user.click(within(next).getByRole('button', { name: t('trajectory.remove') }));
    await user.click(within(next).getByRole('button', { name: t('trajectory.removeCancel') }));

    expect(within(next).getByRole('button', { name: t('trajectory.remove') })).toBeVisible();
    expect(sentAfterLoading(fake)).toEqual([]);
  });

  it('removes nothing when the next trajectory was promoted meanwhile: the conflict is said, and the new current one shown', async () => {
    const promoted: TrajectoryView = { ...waiting, slot: 'current', state: 'planned' };
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running, next: waiting },
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({ ...nothing, trajectory: promoted }),
      feedAnswer({ items: [], hasMore: false }),
    );
    const next = within(panel).getByRole('region', { name: t('trajectory.next') });

    await user.click(within(next).getByRole('button', { name: t('trajectory.remove') }));
    await user.click(within(next).getByRole('button', { name: t('trajectory.removeConfirm') }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      t('trajectory.conflict.remove'),
    );
    expect(
      await within(panel).findByText(
        t('trajectory.planned', { date: dayWithYearOf(promoted.startDate, 'en') }),
      ),
    ).toBeVisible();
    expect(within(panel).queryByRole('region', { name: t('trajectory.next') })).toBeNull();
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(sentAfterLoading(fake)).toEqual([
      {
        method: 'POST',
        path: `${trajectoriesPath}/${waiting.id}/end`,
        body: { expectedSlot: 'next' },
      },
      ...reloads,
    ]);
  });

  it.each([
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s when an end fails, loads nothing again, and offers "End trajectory" again',
    async (code, answer) => {
      const { fake, panel, t, user } = await pageOf(
        'en',
        { ...nothing, trajectory: running },
        answer,
      );

      await user.click(within(panel).getByRole('button', { name: t('trajectory.end') }));
      await user.click(within(panel).getByRole('button', { name: t('trajectory.endConfirm') }));

      expect(await within(panel).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(within(panel).getByRole('button', { name: t('trajectory.end') })).toBeVisible();
      expect(sentAfterLoading(fake)).toHaveLength(1);
    },
  );

  it('says an end refused as conflict in its own words, and shows the trajectory as it is now', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running },
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({ ...nothing, trajectory: ended }),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.end') }));
    await user.click(within(panel).getByRole('button', { name: t('trajectory.endConfirm') }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(t('trajectory.conflict.end'));
    expect(
      await within(panel).findByText(
        t('trajectory.ended', { name: 'Kees Kracht', when: momentOf(endedAt, 'en') }),
      ),
    ).toBeVisible();
    expect(within(panel).getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(sentAfterLoading(fake)).toEqual([
      {
        method: 'POST',
        path: `${trajectoriesPath}/${running.id}/end`,
        body: { expectedSlot: 'current' },
      },
      ...reloads,
    ]);
  });
});

describe('what the panel says after a refusal', () => {
  it('closes the form of a change answered not_found, says the trajectory changed, and shows the trajectories as they are now', async () => {
    const { fake, panel, t, user } = await pageOf(
      'en',
      { ...nothing, trajectory: running },
      errorOf('not_found', leakedMessage),
      clientOverviewAnswer(nothing),
      feedAnswer({ items: [], hasMore: false }),
    );

    await user.click(within(panel).getByRole('button', { name: t('trajectory.change') }));
    const form = within(panel).getByRole('form', { name: t('trajectory.change') });
    await user.click(within(form).getByRole('button', { name: t('trajectory.form.save') }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      t('trajectory.conflict.change'),
    );
    expect(await within(panel).findByText(t('trajectory.none'))).toBeVisible();
    expect(within(panel).queryByRole('form')).toBeNull();
    expect(sentAfterLoading(fake).slice(1)).toEqual(reloads);
  });

  it.each([
    ['a form', 'trajectory.change'],
    ['a question', 'trajectory.end'],
  ] as const)(
    'takes the notice of an earlier conflict away once %s is opened',
    async (_what, button) => {
      const { panel, t, user } = await pageOf(
        'en',
        { ...nothing, trajectory: running, next: waiting },
        errorOf('conflict', leakedMessage),
        clientOverviewAnswer({ ...nothing, trajectory: running }),
        feedAnswer({ items: [], hasMore: false }),
      );
      const next = within(panel).getByRole('region', { name: t('trajectory.next') });
      await user.click(within(next).getByRole('button', { name: t('trajectory.remove') }));
      await user.click(within(next).getByRole('button', { name: t('trajectory.removeConfirm') }));
      expect(await within(panel).findByRole('alert')).toHaveTextContent(
        t('trajectory.conflict.remove'),
      );
      await waitFor(() =>
        expect(within(panel).queryByRole('region', { name: t('trajectory.next') })).toBeNull(),
      );

      await user.click(within(panel).getByRole('button', { name: t(button) }));

      expect(within(panel).queryByRole('alert')).toBeNull();
    },
  );
});
