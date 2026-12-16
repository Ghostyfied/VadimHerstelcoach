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
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  invitationAcceptAnswer,
  invitationInspectAnswer,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { keptInBrowser } from '../../../test-support/kept-in-browser.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

// A token's shape: 43 characters of base64url. The page treats it as an opaque text.
const token = 'Tq7v0Zx3Kc9LmN2pQr5sTu8vWx1yZa4bCd6eFg0hIjk';
const leakedMessage = 'A developer message that must never reach the screen';
const password = 'een lang en ongewoon wachtwoord';
const client: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Kim Proef',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

const inspected = invitationInspectAnswer({ name: 'Olga Proef', language: 'en' });

/**
 * The invitation page opened from the link in the email, for a person without a session. The page
 * asks about its link as it opens, before the session provider asks for the session: a page's
 * effects run before those of the provider around it.
 */
async function invitationPage({
  preferred = 'nl',
  inspect = inspected,
  session = signedOutAnswer,
  answers = [],
}: {
  preferred?: Language;
  inspect?: Answer;
  session?: Answer;
  answers?: Answer[];
} = {}) {
  const fake = fakeApi(inspect, session, ...answers);
  const rendered = renderApp(`/invitation#${token}`, { preferred });
  const main = await screen.findByRole('main');
  return { ...rendered, fake, main };
}

/** The page once it shows the form, with its password field and its button. */
async function invitationForm(options: Parameters<typeof invitationPage>[0] = {}) {
  const page = await invitationPage(options);
  const submit = await within(page.main).findByRole('button', {
    name: page.t('invitation.submit'),
  });
  return {
    ...page,
    submit,
    passwordField: within(page.main).getByLabelText(page.t('invitation.password')),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the invitation page', () => {
  it('takes the token from the address, removes it from there in place of the entry, and keeps it nowhere in the browser', async () => {
    const page = await invitationForm();

    expect(page.router.state.location.pathname).toBe('/invitation');
    expect(page.router.state.location.hash).toBe('');
    expect(page.router.state.historyAction).toBe('REPLACE');
    expect(requestsTo(page.fake)[0]).toEqual({
      method: 'POST',
      path: '/api/links/invitation/inspect',
      body: { token },
    });
    expect(keptInBrowser(page.router)).not.toContain(token);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks about its link once and still holds the token where React runs effects twice', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(inspected, signedOutAnswer, signedOutAnswer, pendingAnswer);
    const { router, t } = renderApp(`/invitation#${token}`, { strict: true });
    const main = await screen.findByRole('main');
    const passwordField = await within(main).findByLabelText(t('invitation.password'));
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(3));

    expect(router.state.location.hash).toBe('');
    expect(requestsTo(fake).filter(({ path }) => path === '/api/links/invitation/inspect')).toEqual(
      [{ method: 'POST', path: '/api/links/invitation/inspect', body: { token } }],
    );

    await user.type(passwordField, 'een wachtwoord van lengte');
    await user.click(within(main).getByRole('button', { name: t('invitation.submit') }));

    await waitFor(() =>
      expect(requestsTo(fake).at(-1)).toEqual({
        method: 'POST',
        path: '/api/links/invitation/accept',
        body: { token, password: 'een wachtwoord van lengte' },
      }),
    );
  });

  it.each(['nl', 'en'] as const)(
    'shows the invited name and the account’s language in the words of %s, and the password field',
    async (preferred) => {
      const page = await invitationForm({ preferred });

      expect(
        within(page.main).getByRole('heading', { level: 1, name: page.t('invitation.heading') }),
      ).toBeVisible();
      expect(
        within(page.main).getByText(page.t('invitation.greeting', { name: 'Olga Proef' })),
      ).toBeVisible();
      expect(
        within(page.main).getByText(
          page.t('invitation.language', { language: page.t('languages.en') }),
        ),
      ).toBeVisible();
      expect(page.passwordField).toHaveAttribute('type', 'password');
      expect(page.passwordField).toHaveAttribute('autocomplete', 'new-password');
      expect(within(page.main).getByText(page.t('newPassword.rule', lengths))).toBeVisible();
      // Nobody is signed in here, so nothing is replaced by going on.
      expect(within(page.main).queryByText(page.t('links.replacesSession'))).toBeNull();
    },
  );

  it('uses nothing up as it opens: it asks only about its link until the button is pressed', async () => {
    const page = await invitationForm();

    expect(requestsTo(page.fake).map(({ path }) => path)).toEqual([
      '/api/links/invitation/inspect',
      '/api/auth/session',
    ]);
  });

  it.each([
    // The setup screen then asks for its key, which this test leaves unanswered.
    [
      'for a practitioner, to the setup',
      'setup',
      [sessionAnswer({ kind: 'setup' }), pendingAnswer],
      '/setup',
    ],
    // The client's start page asks for the client's own summary.
    [
      'for a client, home',
      'home',
      [
        sessionAnswer({ kind: 'full' }),
        meAnswer(client),
        clientSummaryAnswer({ name: client.name, state: 'active', team: [] }),
      ],
      '/',
    ],
  ] as const)(
    'sets the password on a press, asks for the session again and goes %s in place of this page',
    async (_, next, afterwards, address) => {
      const user = userEvent.setup();
      const page = await invitationForm({
        answers: [invitationAcceptAnswer({ next }), ...afterwards],
      });

      await user.type(page.passwordField, password);
      await user.click(page.submit);

      await waitFor(() => expect(page.router.state.location.pathname).toBe(address));
      expect(page.router.state.historyAction).toBe('REPLACE');
      expect(requestsTo(page.fake).slice(2, 4)).toEqual([
        {
          method: 'POST',
          path: '/api/links/invitation/accept',
          body: { token, password },
        },
        { method: 'GET', path: '/api/auth/session', body: undefined },
      ]);
    },
  );

  it.each([
    ['11 characters', 'elf tekens!'],
    ['129 characters', 'x'.repeat(129)],
    // Six characters that a form field's own length check would count as twelve.
    ['six emoji', '🙂🙂🙂🙂🙂🙂'],
  ])(
    'refuses a password of %s with the rule’s text, sends nothing and keeps it',
    async (_, typed) => {
      const user = userEvent.setup();
      const page = await invitationForm();

      await user.type(page.passwordField, typed);
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t('newPassword.wrongLength', lengths),
      );
      expect(page.passwordField).toHaveValue(typed);
      expect(page.fake).toHaveBeenCalledTimes(2);
    },
  );

  it('accepts a password of twelve emoji, as the server counts them', async () => {
    const user = userEvent.setup();
    const page = await invitationForm({ answers: [pendingAnswer] });

    await user.type(page.passwordField, '🙂'.repeat(12));
    await user.click(page.submit);

    await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(3));
    expect(requestsTo(page.fake)[2]?.path).toBe('/api/links/invitation/accept');
  });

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
      const page = await invitationForm({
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
      expect(page.router.state.location.pathname).toBe('/invitation');

      // The link still works: a second press sends it again.
      await user.click(page.submit);
      await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(4));
      expect(requestsTo(page.fake)[3]).toEqual(requestsTo(page.fake)[2]);
    },
  );

  it('shows the text for unreachable when no answer came, and keeps the password', async () => {
    const user = userEvent.setup();
    const page = await invitationForm({ answers: [noAnswer] });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.passwordField).toHaveValue(password);
  });

  it('shows the text for link_invalid on accepting, no form any more, and the way to sign in', async () => {
    const user = userEvent.setup();
    const page = await invitationForm({ answers: [errorOf('link_invalid')] });

    await user.type(page.passwordField, password);
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.link_invalid'),
    );
    expect(within(page.main).queryByLabelText(page.t('invitation.password'))).toBeNull();
    expect(within(page.main).queryByRole('button')).toBeNull();
    expect(within(page.main).getByRole('link', { name: page.t('links.toSignIn') })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await invitationForm({ answers: [pendingAnswer] });
    await user.type(page.passwordField, password);
    await user.click(page.submit);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(3);
  });

  it('shows the text for link_invalid when the link cannot be used, and no form', async () => {
    const page = await invitationPage({ preferred: 'en', inspect: errorOf('link_invalid') });

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.link_invalid'),
    );
    expect(within(page.main).queryByLabelText(page.t('invitation.password'))).toBeNull();
    expect(within(page.main).queryByRole('button')).toBeNull();
    expect(within(page.main).getByRole('link', { name: page.t('links.toSignIn') })).toBeVisible();
  });

  it('shows that the link is being looked at, and no form, while the answer is awaited', async () => {
    const page = await invitationPage({ inspect: pendingAnswer });

    expect(within(page.main).getByText(page.t('invitation.checking'))).toBeVisible();
    expect(within(page.main).queryByLabelText(page.t('invitation.password'))).toBeNull();
  });

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'shows the text and "try again" when %s on opening, and asks again on a press',
    async (_, failure, code) => {
      const user = userEvent.setup();
      const page = await invitationPage({ inspect: failure, answers: [inspected] });

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      await user.click(within(page.main).getByRole('button', { name: page.t('links.retry') }));

      expect(await within(page.main).findByLabelText(page.t('invitation.password'))).toBeVisible();
      expect(requestsTo(page.fake)[2]).toEqual({
        method: 'POST',
        path: '/api/links/invitation/inspect',
        body: { token },
      });
    },
  );

  it('asks nothing about a link when the address holds no token, and says to open the email’s link again', async () => {
    const fake = fakeApi(signedOutAnswer);
    const { t } = renderApp('/invitation');

    const main = await screen.findByRole('main');
    expect(await within(main).findByText(t('links.missing'))).toBeVisible();
    expect(within(main).queryByRole('button')).toBeNull();
    expect(requestsTo(fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });

  it('stays for a person who is signed in, so that the link is not lost, and says that going on replaces that session', async () => {
    const page = await invitationForm({
      session: sessionAnswer({ kind: 'full' }),
      answers: [meAnswer(client)],
    });

    await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(3));
    expect(page.router.state.location.pathname).toBe('/invitation');
    expect(within(page.main).getByLabelText(page.t('invitation.password'))).toBeVisible();
    expect(await within(page.main).findByText(page.t('links.replacesSession'))).toBeVisible();
  });
});
