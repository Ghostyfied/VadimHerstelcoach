import {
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

// A token's shape: 43 characters of base64url. The page treats it as an opaque text.
const token = 'Rk2v9Zx3Kc9LmN2pQr5sTu8vWx1yZa4bCd6eFg0hIjq';
const leakedMessage = 'A developer message that must never reach the screen';
const password = 'een nieuw en ongewoon wachtwoord';
const client: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Kim Proef',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

/** The reset page opened from the link in the email, once it shows its form. */
async function resetPage({
  preferred = 'nl',
  session = [signedOutAnswer],
  answers = [],
}: {
  preferred?: Language;
  session?: Answer[];
  answers?: Answer[];
} = {}) {
  const fake = fakeApi(...session, ...answers);
  const rendered = renderApp(`/reset-password#${token}`, { preferred });
  const { t } = rendered;
  const main = await screen.findByRole('main');
  const submit = await within(main).findByRole('button', { name: t('resetPassword.submit') });
  await waitFor(() => expect(fake).toHaveBeenCalledTimes(session.length));
  return {
    ...rendered,
    fake,
    main,
    submit,
    passwordField: within(main).getByLabelText(t('resetPassword.password')),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the reset page', () => {
  it('takes the token from the address, removes it from there in place of the entry, keeps it nowhere and asks only for the session', async () => {
    const page = await resetPage();

    expect(page.router.state.location.pathname).toBe('/reset-password');
    expect(page.router.state.location.hash).toBe('');
    expect(page.router.state.historyAction).toBe('REPLACE');
    expect(keptInBrowser(page.router)).not.toContain(token);
    expect(requestsTo(page.fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('still holds the token, out of the address, where React runs effects twice', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(signedOutAnswer, signedOutAnswer, pendingAnswer);
    const { router, t } = renderApp(`/reset-password#${token}`, { strict: true });
    const main = await screen.findByRole('main');
    const passwordField = await within(main).findByLabelText(t('resetPassword.password'));
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(2));
    expect(router.state.location.hash).toBe('');

    await user.type(passwordField, password);
    await user.click(within(main).getByRole('button', { name: t('resetPassword.submit') }));

    await waitFor(() =>
      expect(requestsTo(fake).at(-1)).toEqual({
        method: 'POST',
        path: '/api/links/password-reset/complete',
        body: { token, password },
      }),
    );
  });

  it.each(['nl', 'en'] as const)(
    'shows its heading, the new password’s field and its rule, in %s',
    async (preferred) => {
      const page = await resetPage({ preferred });

      expect(
        within(page.main).getByRole('heading', { level: 1, name: page.t('resetPassword.heading') }),
      ).toBeVisible();
      expect(page.passwordField).toHaveAttribute('type', 'password');
      expect(page.passwordField).toHaveAttribute('autocomplete', 'new-password');
      expect(within(page.main).getByText(page.t('newPassword.rule', lengths))).toBeVisible();
    },
  );

  it('sets the password on a press, asks for the session again and only then goes to sign in, which says the password was changed', async () => {
    const user = userEvent.setup();
    const page = await resetPage({ answers: [noContentAnswer(204), signedOutAnswer] });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(page.router.state.historyAction).toBe('REPLACE');
    expect(requestsTo(page.fake).slice(1)).toEqual([
      { method: 'POST', path: '/api/links/password-reset/complete', body: { token, password } },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
    const main = screen.getByRole('main');
    expect(await within(main).findByRole('status')).toHaveTextContent(
      page.t('signIn.passwordReset'),
    );
    expect(keptInBrowser(page.router)).not.toContain(password);
    expect(keptInBrowser(page.router)).not.toContain(token);
  });

  it('for a person who was signed in, learns that every session of the account is over and goes to sign in', async () => {
    const user = userEvent.setup();
    const page = await resetPage({
      session: [sessionAnswer({ kind: 'full' }), meAnswer(client)],
      answers: [noContentAnswer(204), signedOutAnswer],
    });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake).at(-1)?.path).toBe('/api/auth/session');
    expect(await within(screen.getByRole('main')).findByRole('status')).toHaveTextContent(
      page.t('signIn.passwordReset'),
    );
  });

  it.each([
    ['11 characters', 'elf tekens!'],
    ['129 characters', 'x'.repeat(129)],
    // Six characters that a form field's own length check would count as twelve.
    ['six emoji', '🙂🙂🙂🙂🙂🙂'],
  ])(
    'refuses a password of %s with the rule’s text, sends nothing and keeps it',
    async (_, typed) => {
      const user = userEvent.setup();
      const page = await resetPage();

      await user.type(page.passwordField, typed);
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t('newPassword.wrongLength', lengths),
      );
      expect(page.passwordField).toHaveValue(typed);
      expect(page.fake).toHaveBeenCalledTimes(1);
    },
  );

  const stillUsable: ErrorCode[] = [
    'invalid_input',
    'password_too_common',
    'too_many_attempts',
    'unexpected',
  ];

  it.each(stillUsable)(
    'shows the text for %s, never the envelope’s message, keeps the password and the form',
    async (code) => {
      const user = userEvent.setup();
      const page = await resetPage({
        preferred: 'en',
        answers: [errorOf(code, leakedMessage), pendingAnswer],
      });
      await user.type(page.passwordField, password);
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(page.passwordField).toHaveValue(password);
      expect(page.router.state.location.pathname).toBe('/reset-password');

      // The link still works: a second press sends it again.
      await user.click(page.submit);
      await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(3));
      expect(requestsTo(page.fake)[2]).toEqual(requestsTo(page.fake)[1]);
    },
  );

  it('shows the text for unreachable when no answer came, and keeps the password', async () => {
    const user = userEvent.setup();
    const page = await resetPage({ answers: [noAnswer] });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.passwordField).toHaveValue(password);
  });

  it('shows the text for link_invalid, no form any more, and the ways to a new link and to sign in', async () => {
    const user = userEvent.setup();
    const page = await resetPage({ preferred: 'en', answers: [errorOf('link_invalid')] });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.link_invalid'),
    );
    expect(within(page.main).queryByLabelText(page.t('resetPassword.password'))).toBeNull();
    expect(within(page.main).queryByRole('button')).toBeNull();
    expect(
      within(page.main).getByRole('link', { name: page.t('resetPassword.newLink') }),
    ).toHaveAttribute('href', '/forgot-password');
    expect(within(page.main).getByRole('link', { name: page.t('links.toSignIn') })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await resetPage({ answers: [pendingAnswer] });
    await user.type(page.passwordField, password);
    await user.click(page.submit);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(2);
  });

  it('asks nothing about a link when the address holds no token, says to open the email’s link again, and offers a new link', async () => {
    const fake = fakeApi(signedOutAnswer);
    const { t } = renderApp('/reset-password');

    const main = await screen.findByRole('main');
    expect(await within(main).findByText(t('links.missing'))).toBeVisible();
    expect(within(main).queryByRole('button')).toBeNull();
    expect(within(main).getByRole('link', { name: t('resetPassword.newLink') })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(requestsTo(fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });
});
