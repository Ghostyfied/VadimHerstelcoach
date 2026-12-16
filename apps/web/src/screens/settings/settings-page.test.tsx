import {
  createTranslator,
  type ErrorCode,
  type Language,
  type MeResponse,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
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
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { keptInBrowser } from '../../../test-support/kept-in-browser.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const current = 'het huidige wachtwoord van Sam';
const next = 'een nieuw en ongewoon wachtwoord';
const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

function person(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Sam Proef',
    role: 'client',
    isOwner: false,
    language,
  };
}

/** The settings screen of a signed-in person whose account speaks `language`. */
async function settingsScreen({
  language = 'nl',
  preferred = 'nl',
  answers = [],
}: {
  language?: Language;
  preferred?: Language;
  answers?: Answer[];
} = {}) {
  const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(person(language)), ...answers);
  const rendered = renderApp('/settings', { preferred });
  const t = createTranslator(language).t;
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: t('settings.heading') });
  const languageForm = within(main).getByRole('form', { name: t('settings.language') });
  const passwordForm = within(main).getByRole('form', { name: t('settings.password') });
  return {
    ...rendered,
    t,
    fake,
    main,
    languageForm,
    passwordForm,
    currentField: within(passwordForm).getByLabelText(t('settings.currentPassword')),
    nextField: within(passwordForm).getByLabelText(t('settings.newPassword')),
    passwordSubmit: within(passwordForm).getByRole('button', {
      name: t('settings.passwordSubmit'),
    }),
  };
}

type Page = Awaited<ReturnType<typeof settingsScreen>>;

async function changePassword(page: Page, user = userEvent.setup(), typedNext = next) {
  await user.type(page.currentField, current);
  await user.type(page.nextField, typedNext);
  await user.click(page.passwordSubmit);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the settings screen', () => {
  it.each([
    ['nl', 'en'],
    ['en', 'nl'],
  ] as const)(
    'shows, in the account’s language %s for a browser preferring %s, the language chosen now, the password fields and the way back',
    async (language, preferred) => {
      const page = await settingsScreen({ language, preferred });

      expect(
        within(page.languageForm).getByRole('radio', { name: page.t(`languages.${language}`) }),
      ).toBeChecked();
      expect(
        within(page.languageForm).getByRole('button', { name: page.t('settings.languageSubmit') }),
      ).toBeVisible();
      expect(page.currentField).toHaveAttribute('type', 'password');
      expect(page.currentField).toHaveAttribute('autocomplete', 'current-password');
      expect(page.nextField).toHaveAttribute('type', 'password');
      expect(page.nextField).toHaveAttribute('autocomplete', 'new-password');
      expect(
        within(page.passwordForm).getByText(page.t('newPassword.rule', lengths)),
      ).toBeVisible();
      expect(
        within(page.main).getByRole('link', { name: page.t('settings.toHome') }),
      ).toHaveAttribute('href', '/');
      expect(within(screen.getByRole('banner')).getByText('Sam Proef')).toBeVisible();
    },
  );

  it('asks nothing of its own as it opens, also where React runs effects twice', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(person('nl')),
      meAnswer(person('nl')),
    );
    const { t } = renderApp('/settings', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findByRole('heading', { name: t('settings.heading') })).toBeVisible();
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(4));
    expect(new Set(requestsTo(fake).map(({ path }) => path))).toEqual(
      new Set(['/api/auth/session', '/api/me']),
    );
  });

  describe('the language', () => {
    it('saves the chosen language with the server, asks for the session again, and every text follows the account, the browser’s choice left alone', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({
        answers: [noContentAnswer(204), sessionAnswer({ kind: 'full' }), meAnswer(person('en'))],
      });

      await user.click(
        within(page.languageForm).getByRole('radio', { name: page.t('languages.en') }),
      );
      await user.click(
        within(page.languageForm).getByRole('button', { name: page.t('settings.languageSubmit') }),
      );

      const en = createTranslator('en').t;
      expect(
        await within(page.main).findByRole('heading', { level: 1, name: en('settings.heading') }),
      ).toBeVisible();
      expect(within(page.main).getByRole('status')).toHaveTextContent(en('settings.languageSaved'));
      expect(requestsTo(page.fake).slice(2)).toEqual([
        { method: 'PUT', path: '/api/me/language', body: { language: 'en' } },
        { method: 'GET', path: '/api/auth/session', body: undefined },
        { method: 'GET', path: '/api/me', body: undefined },
      ]);
      expect(document.documentElement).toHaveAttribute('lang', 'en');
      expect(localStorage.length).toBe(0);
    });

    it.each(['unexpected', 'invalid_input'] as const)(
      'shows the text for %s, never the envelope’s message, and keeps the chosen language',
      async (code) => {
        const user = userEvent.setup();
        const page = await settingsScreen({ answers: [errorOf(code, leakedMessage)] });
        const english = within(page.languageForm).getByRole('radio', {
          name: page.t('languages.en'),
        });

        await user.click(english);
        await user.click(
          within(page.languageForm).getByRole('button', {
            name: page.t('settings.languageSubmit'),
          }),
        );

        expect(await within(page.languageForm).findByRole('alert')).toHaveTextContent(
          page.t(`errors.${code}`),
        );
        expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
        expect(english).toBeChecked();
        expect(within(page.main).queryByRole('status')).toBeNull();
      },
    );

    it('shows the text for unreachable when no answer came, and keeps the chosen language', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [noAnswer] });
      const english = within(page.languageForm).getByRole('radio', {
        name: page.t('languages.en'),
      });

      await user.click(english);
      await user.click(
        within(page.languageForm).getByRole('button', { name: page.t('settings.languageSubmit') }),
      );

      expect(await within(page.languageForm).findByRole('alert')).toHaveTextContent(
        page.t('errors.unreachable'),
      );
      expect(english).toBeChecked();
    });

    it('sends the person to sign in when the session is over (not_signed_in)', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [errorOf('not_signed_in'), signedOutAnswer] });

      await user.click(
        within(page.languageForm).getByRole('radio', { name: page.t('languages.en') }),
      );
      await user.click(
        within(page.languageForm).getByRole('button', { name: page.t('settings.languageSubmit') }),
      );

      await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    });
  });

  describe('the password', () => {
    it('changes it with the current one, stays signed in here, says so and empties both fields', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [noContentAnswer(204)] });

      await changePassword(page, user);

      expect(await within(page.passwordForm).findByRole('status')).toHaveTextContent(
        page.t('settings.passwordChanged'),
      );
      expect(requestsTo(page.fake)[2]).toEqual({
        method: 'POST',
        path: '/api/me/password',
        body: { current, next },
      });
      expect(page.currentField).toHaveValue('');
      expect(page.nextField).toHaveValue('');
      expect(page.router.state.location.pathname).toBe('/settings');
      expect(page.fake).toHaveBeenCalledTimes(3);
      expect(keptInBrowser(page.router)).not.toContain(current);
      expect(keptInBrowser(page.router)).not.toContain(next);
    });

    it.each([
      ['11 characters', 'elf tekens!'],
      ['129 characters', 'x'.repeat(129)],
      ['six emoji', '🙂🙂🙂🙂🙂🙂'],
    ])(
      'refuses a new password of %s with the rule’s text, sends nothing and keeps both fields',
      async (_, typed) => {
        const user = userEvent.setup();
        const page = await settingsScreen();

        await changePassword(page, user, typed);

        expect(await within(page.passwordForm).findByRole('alert')).toHaveTextContent(
          page.t('newPassword.wrongLength', lengths),
        );
        expect(page.currentField).toHaveValue(current);
        expect(page.nextField).toHaveValue(typed);
        expect(page.fake).toHaveBeenCalledTimes(2);
      },
    );

    it.each([
      ['current_password_wrong', 'errors.current_password_wrong'],
      ['password_too_common', 'errors.password_too_common'],
      ['invalid_input', 'errors.invalid_input'],
      // Nothing was judged: another change of the account was running, or the server was busy.
      ['too_many_attempts', 'settings.passwordNotChecked'],
      ['unexpected', 'errors.unexpected'],
    ] satisfies Array<[ErrorCode, string]>)(
      'shows for %s the text %s, never the envelope’s message, keeps both fields and sends nothing more by itself',
      async (code, key) => {
        const user = userEvent.setup();
        const page = await settingsScreen({
          language: 'en',
          answers: [errorOf(code, leakedMessage)],
        });

        await changePassword(page, user);

        expect(await within(page.passwordForm).findByRole('alert')).toHaveTextContent(page.t(key));
        expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
        expect(within(page.passwordForm).queryByRole('status')).toBeNull();
        expect(page.currentField).toHaveValue(current);
        expect(page.nextField).toHaveValue(next);
        expect(page.router.state.location.pathname).toBe('/settings');
        expect(page.fake).toHaveBeenCalledTimes(3);
      },
    );

    it('tells a refusal for too_many_attempts apart from the one sign-in shows', () => {
      for (const language of ['nl', 'en'] as const) {
        const t = createTranslator(language).t;
        expect(t('settings.passwordNotChecked')).not.toBe(t('errors.too_many_attempts'));
      }
    });

    it('shows the text for unreachable when no answer came, and keeps both fields', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [noAnswer] });

      await changePassword(page, user);

      expect(await within(page.passwordForm).findByRole('alert')).toHaveTextContent(
        page.t('errors.unreachable'),
      );
      expect(page.currentField).toHaveValue(current);
      expect(page.nextField).toHaveValue(next);
    });

    it('sends the person to sign in when the session is over (not_signed_in), and the fields are gone', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [errorOf('not_signed_in'), signedOutAnswer] });

      await changePassword(page, user);

      await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
      expect(screen.queryByDisplayValue(current)).toBeNull();
      expect(screen.queryByDisplayValue(next)).toBeNull();
    });

    it('sends one request for a second press while the first is awaited', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({ answers: [pendingAnswer] });
      await changePassword(page, user);

      await user.click(page.passwordSubmit);

      expect(page.fake).toHaveBeenCalledTimes(3);
    });

    it('takes the message that the password was changed away when a later try fails', async () => {
      const user = userEvent.setup();
      const page = await settingsScreen({
        answers: [noContentAnswer(204), errorOf('current_password_wrong')],
      });
      await changePassword(page, user);
      await within(page.passwordForm).findByRole('status');

      await changePassword(page, user);

      expect(await within(page.passwordForm).findByRole('alert')).toHaveTextContent(
        page.t('errors.current_password_wrong'),
      );
      expect(within(page.passwordForm).queryByRole('status')).toBeNull();
    });
  });

  it('is not shown to a person who is not signed in, who is sent to sign in', async () => {
    fakeApi(signedOutAnswer);
    const { router } = renderApp('/settings');

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
  });
});
