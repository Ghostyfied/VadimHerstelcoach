import type { ErrorCode, Language } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';

/** The forgot-password screen for a person without a session: its field and its button. */
async function forgotScreen(preferred: Language = 'nl', ...answers: Answer[]) {
  const fake = fakeApi(signedOutAnswer, ...answers);
  const rendered = renderApp('/forgot-password', { preferred });
  const { t } = rendered;
  const main = await screen.findByRole('main');
  const submit = await within(main).findByRole('button', { name: t('forgotPassword.submit') });
  return {
    ...rendered,
    fake,
    main,
    submit,
    emailField: within(main).getByLabelText(t('forgotPassword.email')),
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the forgot-password screen', () => {
  it.each(['nl', 'en'] as const)(
    'shows its heading, what it does, the address field, the button and the way back to sign in, in %s',
    async (language) => {
      const page = await forgotScreen(language);

      expect(
        within(page.main).getByRole('heading', {
          level: 1,
          name: page.t('forgotPassword.heading'),
        }),
      ).toBeVisible();
      expect(within(page.main).getByText(page.t('forgotPassword.help'))).toBeVisible();
      expect(page.emailField).toHaveAttribute('type', 'email');
      expect(page.emailField).toHaveAttribute('autocomplete', 'username');
      expect(
        within(page.main).getByRole('link', { name: page.t('forgotPassword.toSignIn') }),
      ).toHaveAttribute('href', '/sign-in');
      expect(
        within(screen.getByRole('banner')).getByRole('button', { name: page.t('language.switch') }),
      ).toBeVisible();
    },
  );

  it('asks nothing but the session as it opens, also where React runs effects twice', async () => {
    const fake = fakeApi(signedOutAnswer, signedOutAnswer);
    const { t } = renderApp('/forgot-password', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findByLabelText(t('forgotPassword.email'))).toBeVisible();
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(2));
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/auth/session',
    ]);
  });

  // An email field drops the plain spaces around its value itself, but keeps a no-break space.
  it('sends the address without the spaces around it, shows the message and keeps what was typed', async () => {
    const user = userEvent.setup();
    const page = await forgotScreen('nl', noContentAnswer(202));
    const typed = ' sam@example.test ';

    await user.type(page.emailField, typed);
    await user.click(page.submit);

    expect(await within(page.main).findByRole('status')).toHaveTextContent(
      page.t('forgotPassword.sent'),
    );
    expect(requestsTo(page.fake)[1]).toEqual({
      method: 'POST',
      path: '/api/password-resets',
      body: { email: 'sam@example.test' },
    });
    expect(page.emailField).toHaveValue(typed);
    expect(page.router.state.location.pathname).toBe('/forgot-password');
  });

  it.each(['sam@example.test', 'nobody-has-this@example.test', 'not an address'])(
    'shows the one same message after the 202 for %s, and nothing else',
    async (address) => {
      const user = userEvent.setup();
      const page = await forgotScreen('en', noContentAnswer(202));

      await user.type(page.emailField, address);
      await user.click(page.submit);

      const message = await within(page.main).findByRole('status');
      expect(message.textContent).toBe(page.t('forgotPassword.sent'));
      expect(within(page.main).queryByRole('alert')).toBeNull();
    },
  );

  const refusals: ErrorCode[] = ['invalid_input', 'too_many_attempts', 'unexpected'];

  it.each(refusals)(
    'shows the text for %s, never the envelope’s message nor the message for a sent link, and keeps the address',
    async (code) => {
      const user = userEvent.setup();
      const page = await forgotScreen('en', errorOf(code, leakedMessage));

      await user.type(page.emailField, 'sam@example.test');
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(within(page.main).queryByRole('status')).toBeNull();
      expect(page.emailField).toHaveValue('sam@example.test');
    },
  );

  it('shows the text for unreachable when no answer came, and keeps the address', async () => {
    const user = userEvent.setup();
    const page = await forgotScreen('nl', noAnswer);

    await user.type(page.emailField, 'sam@example.test');
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.emailField).toHaveValue('sam@example.test');
  });

  it('takes the message away when a later try fails', async () => {
    const user = userEvent.setup();
    const page = await forgotScreen('nl', noContentAnswer(202), errorOf('unexpected'));
    await user.type(page.emailField, 'sam@example.test');
    await user.click(page.submit);
    await within(page.main).findByRole('status');

    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unexpected'),
    );
    expect(within(page.main).queryByRole('status')).toBeNull();
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await forgotScreen('nl', pendingAnswer);
    await user.type(page.emailField, 'sam@example.test');
    await user.click(page.submit);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(2);
  });
});
