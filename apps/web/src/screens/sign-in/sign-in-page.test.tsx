import type { ErrorCode, Language, MeResponse } from '@herstelcoach/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  signedOutAnswer,
  signInAnswer,
  todayAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { passwordResetDone } from './sign-in-page.tsx';

const email = 'sam@example.test';
const password = 'a password of some length';
const leakedMessage = 'A developer message that must never reach the screen';

const client: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

/** The sign-in screen for a signed-out person: its form's fields and its button. */
async function signInScreen(preferred: Language = 'nl', ...answers: Answer[]) {
  const fake = fakeApi(signedOutAnswer, ...answers);
  const rendered = renderApp('/sign-in', { preferred });
  const { t } = rendered;
  const main = await screen.findByRole('main');
  const submit = await within(main).findByRole('button', { name: t('signIn.submit') });
  return {
    ...rendered,
    fake,
    main,
    submit,
    emailField: within(main).getByLabelText(t('signIn.email')),
    passwordField: within(main).getByLabelText(t('signIn.password')),
  };
}

async function fillAndSubmit(
  fields: { emailField: HTMLElement; passwordField: HTMLElement; submit: HTMLElement },
  user = userEvent.setup(),
) {
  await user.type(fields.emailField, email);
  await user.type(fields.passwordField, password);
  await user.click(fields.submit);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the sign-in screen', () => {
  it.each(['nl', 'en'] as const)(
    'shows its heading, the two fields, the language switch and "forgot password", in %s',
    async (language) => {
      const { main, t, emailField, passwordField } = await signInScreen(language);

      expect(
        within(main).getByRole('heading', { level: 1, name: t('signIn.heading') }),
      ).toBeVisible();
      expect(emailField).toHaveAttribute('type', 'email');
      expect(emailField).toHaveAttribute('autocomplete', 'username');
      expect(passwordField).toHaveAttribute('type', 'password');
      expect(passwordField).toHaveAttribute('autocomplete', 'current-password');
      expect(within(main).getByRole('link', { name: t('signIn.forgotPassword') })).toHaveAttribute(
        'href',
        '/forgot-password',
      );
      expect(
        within(screen.getByRole('banner')).getByRole('button', { name: t('language.switch') }),
      ).toBeVisible();
    },
  );

  it('sends what was typed to the sign-in route, and asks for the session again after "home"', async () => {
    const page = await signInScreen(
      'nl',
      signInAnswer({ next: 'home' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(client),
      // The client's start page asks for the client's today, then for their own summary.
      todayAnswer({
        date: '2026-12-17',
        weekday: 4,
        schema: null,
        nextTrainingDate: null,
        updates: [],
        trajectory: runningTrajectory,
      }),
      clientSummaryAnswer({ name: client.name, state: 'active', team: [] }),
    );

    await fillAndSubmit(page);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/'));
    await waitFor(() =>
      expect(requestsTo(page.fake)).toEqual([
        { method: 'GET', path: '/api/auth/session', body: undefined },
        { method: 'POST', path: '/api/auth/sign-in', body: { email, password } },
        { method: 'GET', path: '/api/auth/session', body: undefined },
        { method: 'GET', path: '/api/me', body: undefined },
        { method: 'GET', path: '/api/me/today', body: undefined },
        { method: 'GET', path: `/api/clients/${client.id}`, body: undefined },
      ]),
    );
  });

  it('submits with Enter in the password field', async () => {
    const user = userEvent.setup();
    const page = await signInScreen('nl', signInAnswer({ next: 'home' }), pendingAnswer);

    await user.type(page.emailField, email);
    await user.type(page.passwordField, `${password}{Enter}`);

    await waitFor(() =>
      expect(requestsTo(page.fake)[1]).toEqual({
        method: 'POST',
        path: '/api/auth/sign-in',
        body: { email, password },
      }),
    );
  });

  it('goes to the second screen after "second-step"', async () => {
    const page = await signInScreen(
      'nl',
      signInAnswer({ next: 'second-step' }),
      sessionAnswer({ kind: 'second-step' }),
    );

    await fillAndSubmit(page);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in/code'));
  });

  it.each(['nl', 'en'] as const)(
    'says a setup link was sent after "setup-link-sent", stays, keeps the address and empties the password, in %s',
    async (language) => {
      const page = await signInScreen(language, signInAnswer({ next: 'setup-link-sent' }));

      await fillAndSubmit(page);

      expect(await within(page.main).findByText(page.t('signIn.setupLinkSent'))).toBeVisible();
      expect(page.router.state.location.pathname).toBe('/sign-in');
      expect(page.emailField).toHaveValue(email);
      // The password was right and has done its work: it does not stay on a screen left open.
      expect(page.passwordField).toHaveValue('');
      expect(page.fake).toHaveBeenCalledTimes(2);
    },
  );

  const codes: ErrorCode[] = [
    'sign_in_failed',
    'too_many_attempts',
    'invalid_input',
    'not_allowed',
    'unexpected',
  ];

  it.each(codes)(
    'shows the text for %s, never the envelope’s message, and keeps what was typed',
    async (code) => {
      const page = await signInScreen('nl', errorOf(code, leakedMessage));

      await fillAndSubmit(page);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(page.emailField).toHaveValue(email);
      expect(page.passwordField).toHaveValue(password);
      expect(page.router.state.location.pathname).toBe('/sign-in');
    },
  );

  it('shows the text for unreachable when no answer came, and keeps what was typed', async () => {
    const page = await signInScreen('en', noAnswer);

    await fillAndSubmit(page);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.passwordField).toHaveValue(password);
  });

  it('replaces the error with the outcome of the next try', async () => {
    const user = userEvent.setup();
    const page = await signInScreen(
      'nl',
      errorOf('sign_in_failed'),
      signInAnswer({ next: 'setup-link-sent' }),
    );
    await fillAndSubmit(page, user);
    expect(await within(page.main).findByRole('alert')).toBeVisible();

    await user.click(page.submit);

    expect(await within(page.main).findByText(page.t('signIn.setupLinkSent'))).toBeVisible();
    expect(within(page.main).queryByRole('alert')).toBeNull();
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await signInScreen('nl', pendingAnswer);
    await fillAndSubmit(page, user);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(2);
  });

  it('says nothing of a changed password when opened by itself', async () => {
    const page = await signInScreen('nl');

    expect(within(page.main).queryByRole('status')).toBeNull();
  });

  it.each<[string, unknown]>([
    ['another value under the same name', { passwordReset: 'x' }],
    ['the name with nothing under it', { passwordReset: undefined }],
    ['an empty object', {}],
    ['the word alone', 'done'],
    ['a list', ['passwordReset', 'done']],
  ])('says nothing of a changed password for a state that is %s', async (_what, state) => {
    const fake = fakeApi(signedOutAnswer);
    const { router, t } = renderApp('/forgot-password');
    await screen.findByRole('main');
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(1));

    await act(() => router.navigate('/sign-in', { replace: true, state }));

    const main = screen.getByRole('main');
    await within(main).findByRole('button', { name: t('signIn.submit') });
    expect(within(main).queryByRole('status')).toBeNull();
  });

  it.each(['nl', 'en'] as const)(
    'says the password was changed when a reset sent the person here, in %s, until they try to sign in',
    async (language) => {
      const user = userEvent.setup();
      const fake = fakeApi(signedOutAnswer, errorOf('sign_in_failed'));
      const { router, t } = renderApp('/forgot-password', { preferred: language });
      await screen.findByRole('main');
      await waitFor(() => expect(fake).toHaveBeenCalledTimes(1));

      await act(() => router.navigate('/sign-in', { replace: true, state: passwordResetDone }));

      const main = screen.getByRole('main');
      expect(await within(main).findByRole('status')).toHaveTextContent(t('signIn.passwordReset'));
      await user.type(within(main).getByLabelText(t('signIn.email')), email);
      await user.type(within(main).getByLabelText(t('signIn.password')), password);
      await user.click(within(main).getByRole('button', { name: t('signIn.submit') }));
      expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.sign_in_failed'));
      expect(within(main).queryByRole('status')).toBeNull();
    },
  );
});
