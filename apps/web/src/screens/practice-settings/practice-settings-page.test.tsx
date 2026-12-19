import {
  createTranslator,
  type Language,
  MAX_INACTIVITY_DAYS,
  type MeResponse,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  practiceSettingsAnswer,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { giveCode } from '../../../test-support/give-code.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';

function ownerIn(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Olga Eigenaar',
    role: 'practitioner',
    isOwner: true,
    language,
  };
}

/**
 * The practice settings page of the owner, whose account is in `language`, in a browser that
 * prefers the other language, once the practice's inactivity days, `days`, are shown; `t` gives
 * the texts in the account's language.
 */
async function settingsPage(language: Language, answers: Answer[] = [], days = 7) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(ownerIn(language)),
    practiceSettingsAnswer({ inactivityDays: days }),
    ...answers,
  );
  renderApp('/practice', { preferred: language === 'nl' ? 'en' : 'nl' });
  const { t } = createTranslator(language);
  const main = await screen.findByRole('main');
  const form = await within(main).findByRole('form', { name: t('practiceSettings.inactivity') });
  return {
    fake,
    main,
    form,
    field: within(form).getByLabelText(t('practiceSettings.inactivityDays')),
    save: within(form).getByRole('button', { name: t('practiceSettings.save') }),
    t,
    user: userEvent.setup(),
  };
}

type Page = Awaited<ReturnType<typeof settingsPage>>;

/** Types `text` into the field in place of what it held, and presses save. */
async function saveDays({ field, save, user }: Page, text: string) {
  await user.clear(field);
  if (text !== '') {
    await user.type(field, text);
  }
  await user.click(save);
}

function changeRequests(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).filter(({ method }) => method !== 'GET');
}

const saveOf = (inactivityDays: number) => ({
  method: 'PUT',
  path: '/api/practice-settings',
  body: { inactivityDays },
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the practice settings page', () => {
  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the practice settings once as it opens, also where React runs an effect twice', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      meAnswer(ownerIn('en')),
      practiceSettingsAnswer({ inactivityDays: 10 }),
      practiceSettingsAnswer({ inactivityDays: 11 }),
    );
    const { t } = createTranslator('en');

    renderApp('/practice', { strict: true });

    expect(await screen.findByLabelText(t('practiceSettings.inactivityDays'))).toHaveValue('10');
    expect(requestsTo(fake).filter(({ path }) => path === '/api/practice-settings')).toHaveLength(
      1,
    );
  });

  it.each(['nl', 'en'] as const)(
    'shows, in the account’s language %s, the inactivity days the practice holds in their one field, with its unit',
    async (language) => {
      const { main, form, field, t } = await settingsPage(language, [], 12);

      expect(
        within(main).getByRole('heading', { level: 1, name: t('practiceSettings.heading') }),
      ).toBeVisible();
      expect(
        within(form).getByRole('heading', { level: 2, name: t('practiceSettings.inactivity') }),
      ).toBeVisible();
      expect(field).toHaveValue('12');
      expect(field).not.toHaveAttribute('aria-invalid', 'true');
      expect(within(form).getByText(t('practiceSettings.daysUnit', { count: 12 }))).toBeVisible();
      expect(within(form).queryByRole('alert')).toBeNull();
      expect(within(form).queryByRole('status')).toBeNull();
    },
  );

  it.each(['nl', 'en'] as const)(
    'saves, in %s, the number typed, and says it was saved',
    async (language) => {
      const page = await settingsPage(language, [noContentAnswer(204)]);

      await saveDays(page, '14');

      expect(await within(page.form).findByRole('status')).toHaveTextContent(
        page.t('practiceSettings.saved'),
      );
      expect(changeRequests(page.fake)).toEqual([saveOf(14)]);
      expect(page.field).toHaveValue('14');
    },
  );

  it.each([
    ['1', 1],
    [String(MAX_INACTIVITY_DAYS), MAX_INACTIVITY_DAYS],
    ['90', 90],
    [' 30 ', 30],
  ])('sends %j, a whole number from 1 to 90, as %i', async (typed, sent) => {
    const page = await settingsPage('en', [noContentAnswer(204)]);

    await saveDays(page, typed);

    expect(await within(page.form).findByRole('status')).toBeVisible();
    expect(changeRequests(page.fake)).toEqual([saveOf(sent)]);
  });

  it.each([
    ['0', 'below one'],
    [String(MAX_INACTIVITY_DAYS + 1), 'above the most'],
    ['91', 'above 90'],
    ['-5', 'negative'],
    ['7.5', 'not whole'],
    ['7,5', 'not whole, with a decimal comma'],
    ['1e1', 'written as a power'],
    ['zeven', 'not a number'],
    ['', 'empty'],
  ])(
    'refuses %j (%s) before sending it, marks the field, and keeps what was typed',
    async (typed) => {
      const page = await settingsPage('en');

      await saveDays(page, typed);

      expect(within(page.form).getByRole('alert')).toHaveTextContent(
        page.t('practiceSettings.wrongDays', { max: MAX_INACTIVITY_DAYS }),
      );
      expect(page.field).toHaveAttribute('aria-invalid', 'true');
      expect(page.field).toHaveValue(typed);
      expect(changeRequests(page.fake)).toEqual([]);
      expect(within(page.form).queryByRole('status')).toBeNull();
    },
  );

  it.each([
    ['nl', 'dag', 'dagen'],
    ['en', 'day', 'days'],
  ] as const)(
    'says, in %s, one day in the singular and every other number in the plural, loaded or typed',
    async (language, one, other) => {
      const page = await settingsPage(language, [], 1);
      /** The unit beside the field, read as the whole of its text. */
      const unit = () => within(page.form).getByText(new RegExp(`^(${one}|${other})$`));

      expect(unit().textContent).toBe(one);
      expect(unit().textContent).toBe(page.t('practiceSettings.daysUnit', { count: 1 }));

      await page.user.clear(page.field);
      await page.user.type(page.field, '2');
      expect(unit().textContent).toBe(other);

      await page.user.clear(page.field);
      await page.user.type(page.field, '1');
      expect(unit().textContent).toBe(one);
    },
  );

  it('replaces the failure of a save with the notice about the number, once a wrong number is saved', async () => {
    const page = await settingsPage('en', [errorOf('unexpected', leakedMessage)]);
    await saveDays(page, '14');
    expect(await within(page.form).findByRole('alert')).toHaveTextContent(
      page.t('errors.unexpected'),
    );

    await saveDays(page, '0');

    const alerts = within(page.form).getAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      page.t('practiceSettings.wrongDays', { max: MAX_INACTIVITY_DAYS }),
    ]);
    expect(changeRequests(page.fake)).toEqual([saveOf(14)]);
  });

  it('takes the mark away once a right number is saved', async () => {
    const page = await settingsPage('en', [noContentAnswer(204)]);
    await saveDays(page, '0');

    await saveDays(page, '21');

    expect(await within(page.form).findByRole('status')).toBeVisible();
    expect(page.field).not.toHaveAttribute('aria-invalid', 'true');
    expect(within(page.form).queryByRole('alert')).toBeNull();
    expect(changeRequests(page.fake)).toEqual([saveOf(21)]);
  });

  it.each([
    ['invalid_input', errorOf('invalid_input', leakedMessage)],
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s when the save fails, keeps the number typed, and says nothing was saved',
    async (code, answer) => {
      const page = await settingsPage('en', [answer]);

      await saveDays(page, '14');

      expect(await within(page.form).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage)).toBeNull();
      expect(page.field).toHaveValue('14');
      expect(within(page.form).queryByRole('status')).toBeNull();
      expect(changeRequests(page.fake)).toEqual([saveOf(14)]);
    },
  );

  it('asks for a code when the server wants a fresh one, and saves once it is given', async () => {
    const page = await settingsPage('en', [
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
    ]);

    await saveDays(page, '14');
    await giveCode(page.t, page.user, { code: '987654' });

    expect(await within(page.form).findByRole('status')).toHaveTextContent(
      page.t('practiceSettings.saved'),
    );
    expect(changeRequests(page.fake)).toEqual([
      saveOf(14),
      { method: 'POST', path: '/api/me/reconfirm', body: { code: '987654' } },
      saveOf(14),
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(page.form).queryByRole('alert')).toBeNull();
  });

  it('changes nothing and shows no error when the owner closes the dialog without a code, and keeps the number typed', async () => {
    const page = await settingsPage('en', [errorOf('second_step_required')]);
    await saveDays(page, '14');

    const dialog = await screen.findByRole('dialog', { name: page.t('reconfirm.heading') });
    await page.user.click(within(dialog).getByRole('button', { name: page.t('reconfirm.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changeRequests(page.fake)).toEqual([saveOf(14)]);
    expect(within(page.form).queryByRole('alert')).toBeNull();
    expect(within(page.form).queryByRole('status')).toBeNull();
    expect(page.field).toHaveValue('14');
  });

  it('no longer says a number was saved once the field is changed again', async () => {
    const page = await settingsPage('en', [noContentAnswer(204)]);
    await saveDays(page, '14');
    expect(await within(page.form).findByRole('status')).toBeVisible();

    await page.user.type(page.field, '0');

    expect(within(page.form).queryByRole('status')).toBeNull();
  });

  it('shows the text of a failed load, and loads the settings again on "try again"', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      errorOf('unexpected', leakedMessage),
      practiceSettingsAnswer({ inactivityDays: 9 }),
    );
    const { t } = createTranslator('en');
    renderApp('/practice', { preferred: 'en' });

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage)).toBeNull();
    expect(within(main).queryByLabelText(t('practiceSettings.inactivityDays'))).toBeNull();
    await user.click(within(main).getByRole('button', { name: t('practiceSettings.retry') }));

    expect(await within(main).findByLabelText(t('practiceSettings.inactivityDays'))).toHaveValue(
      '9',
    );
    await waitFor(() =>
      expect(requestsTo(fake).filter(({ path }) => path === '/api/practice-settings')).toHaveLength(
        2,
      ),
    );
  });

  it.each(['nl', 'en'] as const)('has a text for each of its keys in %s', (language) => {
    const { t } = createTranslator(language);

    for (const key of [
      'practiceSettings.heading',
      'practiceSettings.loading',
      'practiceSettings.retry',
      'practiceSettings.inactivity',
      'practiceSettings.inactivityHelp',
      'practiceSettings.inactivityDays',
      'practiceSettings.daysUnit_one',
      'practiceSettings.daysUnit_other',
      'practiceSettings.wrongDays',
      'practiceSettings.save',
      'practiceSettings.saved',
    ]) {
      expect(t(key)).not.toBe(key);
    }
  });
});
