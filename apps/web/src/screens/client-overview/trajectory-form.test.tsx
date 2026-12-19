import {
  type ClientOverview,
  createTranslator,
  endDateForWeeks,
  type Language,
  MAX_TRAJECTORY_WEEKS,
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
  requestsTo,
  sessionAnswer,
  trajectoryStartAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayWithYearOf } from '../client-home/when.ts';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const trajectoriesPath = `/api/clients/${clientId}/trajectories`;
const sam = { id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', name: 'Sam Proef' };

const nothing: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

/**
 * The form that starts a client's first trajectory, opened on the client's page for Sam, whose
 * account is in `language`; what is asked after the page's first five requests is answered with
 * `more`.
 */
async function startForm(language: Language, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...sam, role: 'practitioner', isOwner: false, language }),
    clientSummaryAnswer({
      name: 'Chris Cliënt',
      state: 'active',
      team: [{ ...sam, roleLabel: 'physio', active: true }],
    }),
    clientOverviewAnswer(nothing),
    feedAnswer({ items: [], hasMore: false }),
    ...more,
  );
  renderApp(`/clients/${clientId}`, { preferred: language === 'nl' ? 'en' : 'nl' });
  const { t } = createTranslator(language);
  const user = userEvent.setup();
  const main = await screen.findByRole('main');
  const panel = await within(main).findByRole('region', { name: t('trajectory.heading') });
  await user.click(within(panel).getByRole('button', { name: t('trajectory.start') }));
  const form = within(panel).getByRole('form', { name: t('trajectory.start') });
  return {
    fake,
    form,
    start: within(form).getByLabelText(t('trajectory.form.startDate')),
    save: within(form).getByRole('button', { name: t('trajectory.form.save') }),
    t,
    user,
  };
}

type Form = Awaited<ReturnType<typeof startForm>>;

/** Types `text` into `field` in place of what it held. */
async function typeInto({ user }: Form, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text !== '') {
    await user.type(field, text);
  }
}

async function byEndDate(form: Form) {
  await form.user.click(
    within(form.form).getByRole('radio', { name: form.t('trajectory.form.byEndDate') }),
  );
  return within(form.form).getByLabelText(form.t('trajectory.form.endDate'));
}

function weeksField(form: Form) {
  return within(form.form).getByLabelText(form.t('trajectory.form.weeks'));
}

function sentAfterLoading(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(5);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the trajectory form', () => {
  it.each(['nl', 'en'] as const)(
    'asks, in %s, for a start date and either a number of weeks or an end date, weeks first',
    async (language) => {
      const form = await startForm(language);

      expect(form.start).toHaveAttribute('type', 'date');
      const weeks = within(form.form).getByRole('radio', {
        name: form.t('trajectory.form.byWeeks'),
      });
      expect(weeks).toBeChecked();
      expect(weeksField(form)).toBeVisible();
      expect(within(form.form).queryByLabelText(form.t('trajectory.form.endDate'))).toBeNull();
      expect(await byEndDate(form)).toHaveAttribute('type', 'date');
      expect(within(form.form).queryByLabelText(form.t('trajectory.form.weeks'))).toBeNull();
    },
  );

  it.each([
    [1, '2027-01-04'],
    [4, '2027-01-04'],
    [MAX_TRAJECTORY_WEEKS, '2027-01-04'],
    [12, '2027-12-27'],
  ])(
    'shows the end date that %i weeks from %s give, as endDateForWeeks gives it',
    async (weeks, startDate) => {
      const form = await startForm('en');

      await typeInto(form, form.start, startDate);
      await typeInto(form, weeksField(form), String(weeks));

      expect(
        within(form.form).getByText(
          form.t('trajectory.form.endsOn', {
            date: dayWithYearOf(endDateForWeeks(startDate, weeks), 'en'),
          }),
        ),
      ).toBeVisible();
    },
  );

  it('shows an end date in the next year with its year: 12 weeks from 27 December 2027', async () => {
    const form = await startForm('en');

    await typeInto(form, form.start, '2027-12-27');
    await typeInto(form, weeksField(form), '12');

    expect(within(form.form).getByText('Ends on Sunday, 19 March 2028.')).toBeVisible();
  });

  it('shows no end date while the start date or the weeks are not complete', async () => {
    const form = await startForm('en');
    const [before = ''] = form.t('trajectory.form.endsOn', { date: '|' }).split('|');
    const endsOn = () =>
      within(form.form).queryByText((text, element) =>
        Boolean(element?.tagName === 'P' && text.startsWith(before)),
      );

    await typeInto(form, weeksField(form), '4');
    expect(endsOn()).toBeNull();
    await typeInto(form, form.start, '2027-01-04');
    await typeInto(form, weeksField(form), '0');
    expect(endsOn()).toBeNull();
    await typeInto(form, weeksField(form), '4');
    expect(endsOn()).toBeVisible();
  });

  it.each([
    ['empty', ''],
    ['before the year 2000', '1999-12-31'],
    ['after the year 2099', '2100-01-01'],
  ])(
    'refuses a start date that is %s before sending, marks it, and keeps what was entered',
    async (_what, startDate) => {
      const form = await startForm('en');

      await typeInto(form, form.start, startDate);
      await typeInto(form, weeksField(form), '4');
      await form.user.click(form.save);

      expect(within(form.form).getByRole('alert')).toHaveTextContent(
        form.t('trajectory.form.wrongStart'),
      );
      expect(form.start).toHaveAttribute('aria-invalid', 'true');
      expect(form.start).toHaveValue(startDate);
      expect(weeksField(form)).toHaveValue('4');
      expect(sentAfterLoading(form.fake)).toEqual([]);
    },
  );

  it.each([
    ['empty', ''],
    ['before the start date', '2027-01-03'],
    ['after the year 2099', '2100-01-01'],
  ])('refuses an end date that is %s before sending, and marks it', async (_what, endDate) => {
    const form = await startForm('en');

    await typeInto(form, form.start, '2027-01-04');
    const end = await byEndDate(form);
    await typeInto(form, end, endDate);
    await form.user.click(form.save);

    expect(within(form.form).getByRole('alert')).toHaveTextContent(
      form.t('trajectory.form.wrongEnd'),
    );
    expect(end).toHaveAttribute('aria-invalid', 'true');
    expect(form.start).not.toHaveAttribute('aria-invalid');
    expect(sentAfterLoading(form.fake)).toEqual([]);
  });

  it('sends an end date on the start date itself, a trajectory of one day', async () => {
    const form = await startForm(
      'en',
      trajectoryStartAnswer({ id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', slot: 'current' }),
      clientOverviewAnswer(nothing),
      feedAnswer({ items: [], hasMore: false }),
    );

    await typeInto(form, form.start, '2027-01-04');
    await typeInto(form, await byEndDate(form), '2027-01-04');
    await form.user.click(form.save);

    await waitFor(() => expect(sentAfterLoading(form.fake)).toHaveLength(3));
    expect(sentAfterLoading(form.fake)[0]?.body).toEqual({
      startDate: '2027-01-04',
      endDate: '2027-01-04',
    });
  });

  it.each([
    ['0', 'none'],
    [String(MAX_TRAJECTORY_WEEKS + 1), 'more than the most'],
    ['2.5', 'not whole'],
    ['twelve', 'not a number'],
    ['', 'empty'],
  ])(
    'refuses %j weeks (%s) before sending, marks the field, and keeps what was typed',
    async (weeks) => {
      const form = await startForm('en');

      await typeInto(form, form.start, '2027-01-04');
      await typeInto(form, weeksField(form), weeks);
      await form.user.click(form.save);

      expect(within(form.form).getByRole('alert')).toHaveTextContent(
        form.t('trajectory.form.wrongWeeks', { max: MAX_TRAJECTORY_WEEKS }),
      );
      expect(weeksField(form)).toHaveAttribute('aria-invalid', 'true');
      expect(weeksField(form)).toHaveValue(weeks);
      expect(sentAfterLoading(form.fake)).toEqual([]);
    },
  );

  it.each([
    ['2099-12-26', '1', 'one week from 26 December 2099, ending on 1 January 2100'],
    ['2099-12-01', '10', 'ten weeks from 1 December 2099'],
  ])(
    'refuses weeks that end after the year 2099 before sending: %s plus %s (%s)',
    async (startDate, weeks) => {
      const form = await startForm('en');

      await typeInto(form, form.start, startDate);
      await typeInto(form, weeksField(form), weeks);
      await form.user.click(form.save);

      expect(within(form.form).getByRole('alert')).toHaveTextContent(
        form.t('trajectory.form.wrongWeeksEnd'),
      );
      expect(weeksField(form)).toHaveAttribute('aria-invalid', 'true');
      expect(sentAfterLoading(form.fake)).toEqual([]);
    },
  );

  it.each([
    ['the first day of 2000 as the start', { startDate: '2000-01-01', weeks: 4 }],
    ['one week ending on the last day of 2099', { startDate: '2099-12-25', weeks: 1 }],
    ['the most weeks', { startDate: '2027-01-04', weeks: MAX_TRAJECTORY_WEEKS }],
  ] as const)('sends %s', async (_case, body) => {
    const form = await startForm(
      'en',
      trajectoryStartAnswer({ id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', slot: 'current' }),
      clientOverviewAnswer(nothing),
      feedAnswer({ items: [], hasMore: false }),
    );

    await typeInto(form, form.start, body.startDate);
    await typeInto(form, weeksField(form), String(body.weeks));
    await form.user.click(form.save);

    await waitFor(() => expect(sentAfterLoading(form.fake)).toHaveLength(3));
    expect(sentAfterLoading(form.fake)[0]).toEqual({
      method: 'POST',
      path: trajectoriesPath,
      body,
    });
  });

  it('sends an end date on the last day of 2099', async () => {
    const form = await startForm(
      'en',
      trajectoryStartAnswer({ id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', slot: 'current' }),
      clientOverviewAnswer(nothing),
      feedAnswer({ items: [], hasMore: false }),
    );

    await typeInto(form, form.start, '2099-12-01');
    await typeInto(form, await byEndDate(form), '2099-12-31');
    await form.user.click(form.save);

    await waitFor(() => expect(sentAfterLoading(form.fake)).toHaveLength(3));
    expect(sentAfterLoading(form.fake)[0]?.body).toEqual({
      startDate: '2099-12-01',
      endDate: '2099-12-31',
    });
  });

  it('replaces the failure of a save with the notice about what is refused, once a wrong value is saved', async () => {
    const form = await startForm('en', errorOf('unexpected', leakedMessage));
    await typeInto(form, form.start, '2027-01-04');
    await typeInto(form, weeksField(form), '12');
    await form.user.click(form.save);
    expect(await within(form.form).findByRole('alert')).toHaveTextContent(
      form.t('errors.unexpected'),
    );

    await typeInto(form, weeksField(form), '0');
    await form.user.click(form.save);

    expect(
      within(form.form)
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual([form.t('trajectory.form.wrongWeeks', { max: MAX_TRAJECTORY_WEEKS })]);
    expect(sentAfterLoading(form.fake)).toHaveLength(1);
  });

  it('sends what is entered once it is right, after a refusal', async () => {
    const form = await startForm(
      'en',
      trajectoryStartAnswer({ id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', slot: 'current' }),
      clientOverviewAnswer(nothing),
      feedAnswer({ items: [], hasMore: false }),
    );
    await typeInto(form, weeksField(form), '0');
    await form.user.click(form.save);
    expect(within(form.form).getAllByRole('alert')).toHaveLength(2);

    await typeInto(form, form.start, '2027-01-04');
    await typeInto(form, weeksField(form), '8');
    await form.user.click(form.save);

    await waitFor(() => expect(sentAfterLoading(form.fake)).toHaveLength(3));
    expect(sentAfterLoading(form.fake)[0]).toEqual({
      method: 'POST',
      path: trajectoriesPath,
      body: { startDate: '2027-01-04', weeks: 8 },
    });
  });

  it.each([
    ['invalid_input', errorOf('invalid_input', leakedMessage)],
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s when the save fails, keeps the form open with what was entered, and loads nothing again',
    async (code, answer) => {
      const form = await startForm('en', answer);

      await typeInto(form, form.start, '2027-01-04');
      await typeInto(form, weeksField(form), '12');
      await form.user.click(form.save);

      expect(await within(form.form).findByRole('alert')).toHaveTextContent(
        form.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(form.form).toBeVisible();
      expect(form.start).toHaveValue('2027-01-04');
      expect(weeksField(form)).toHaveValue('12');
      expect(sentAfterLoading(form.fake)).toEqual([
        { method: 'POST', path: trajectoriesPath, body: { startDate: '2027-01-04', weeks: 12 } },
      ]);
    },
  );
});
