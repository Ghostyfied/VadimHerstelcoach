import type { ErrorCode, Language, MeResponse } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientListAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  secondStepAnswer,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const practitioner: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: false,
  language: 'en',
};

/** The second screen for a person holding a second-step session. */
async function secondScreen(preferred: Language = 'nl', ...answers: Answer[]) {
  const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), ...answers);
  const rendered = renderApp('/sign-in/code', { preferred });
  const { t } = rendered;
  const main = await screen.findByRole('main');
  const submit = await within(main).findByRole('button', { name: t('secondStep.submit') });
  return {
    ...rendered,
    fake,
    main,
    submit,
    codeField: within(main).getByLabelText(t('secondStep.code')),
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the second screen', () => {
  it.each(['nl', 'en'] as const)(
    'shows its heading, one field for both kinds of code and its help, in %s',
    async (language) => {
      const { main, t, codeField } = await secondScreen(language);

      expect(
        within(main).getByRole('heading', { level: 1, name: t('secondStep.heading') }),
      ).toBeVisible();
      expect(codeField).toHaveAttribute('type', 'text');
      expect(codeField).toHaveAttribute('autocomplete', 'one-time-code');
      expect(within(main).getAllByRole('textbox')).toEqual([codeField]);
      expect(within(main).getByText(t('secondStep.help'))).toBeVisible();
    },
  );

  it.each([
    ['an authenticator code', '123456'],
    ['a recovery code as the setup screen shows it', 'ABCD EFGH IJKL MNOP'],
  ])(
    'sends %s as typed, then asks for the session again and goes on to the client list',
    async (_, code) => {
      const user = userEvent.setup();
      const page = await secondScreen(
        'nl',
        secondStepAnswer({ next: 'home' }),
        sessionAnswer({ kind: 'full' }),
        meAnswer(practitioner),
        clientListAnswer({ clients: [] }),
      );

      await user.type(page.codeField, code);
      await user.click(page.submit);

      await waitFor(() => {
        expect(page.router.state.location.pathname).toBe('/clients');
        expect(requestsTo(page.fake).slice(1)).toEqual([
          { method: 'POST', path: '/api/auth/second-step', body: { code } },
          { method: 'GET', path: '/api/auth/session', body: undefined },
          { method: 'GET', path: '/api/me', body: undefined },
          { method: 'GET', path: '/api/clients', body: undefined },
        ]);
      });
    },
  );

  const codes: ErrorCode[] = [
    'code_not_accepted',
    'too_many_attempts',
    'invalid_input',
    'unexpected',
  ];

  it.each(codes)(
    'shows the text for %s, never the envelope’s message, and keeps the code',
    async (code) => {
      const user = userEvent.setup();
      const page = await secondScreen('en', errorOf(code, leakedMessage));

      await user.type(page.codeField, '123456');
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(page.codeField).toHaveValue('123456');
      expect(page.router.state.location.pathname).toBe('/sign-in/code');
    },
  );

  it('shows the text for unreachable when no answer came, and keeps the code', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', noAnswer);

    await user.type(page.codeField, '123456');
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.codeField).toHaveValue('123456');
  });

  it('takes the error away when the next try starts', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', errorOf('code_not_accepted'), pendingAnswer);
    await user.type(page.codeField, '123456');
    await user.click(page.submit);
    expect(await within(page.main).findByRole('alert')).toBeVisible();

    await user.click(page.submit);

    await waitFor(() => expect(within(page.main).queryByRole('alert')).toBeNull());
    expect(page.fake).toHaveBeenCalledTimes(3);
  });

  // A code sent twice is refused the second time as already used, and counted as a wrong answer.
  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', pendingAnswer);
    await user.type(page.codeField, '123456');
    await user.click(page.submit);

    await user.click(page.submit);
    await user.click(within(page.main).getByRole('button', { name: page.t('secondStep.cancel') }));

    expect(requestsTo(page.fake)).toEqual([
      { method: 'GET', path: '/api/auth/session', body: undefined },
      { method: 'POST', path: '/api/auth/second-step', body: { code: '123456' } },
    ]);
  });

  it('sends the person to sign in again when the session is over (not_signed_in)', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', errorOf('not_signed_in'), signedOutAnswer);

    await user.type(page.codeField, '123456');
    await user.click(page.submit);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
  });

  it('signs out on "cancel" and goes back to the sign-in screen', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', noContentAnswer(204), signedOutAnswer);

    await user.click(within(page.main).getByRole('button', { name: page.t('secondStep.cancel') }));

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake)[1]).toEqual({
      method: 'POST',
      path: '/api/auth/sign-out',
      body: undefined,
    });
  });

  it('goes back to sign in on "cancel" when the session was already over', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', errorOf('not_signed_in'), signedOutAnswer);

    await user.click(within(page.main).getByRole('button', { name: page.t('secondStep.cancel') }));

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
  });

  it('shows the text when "cancel" fails otherwise, and stays', async () => {
    const user = userEvent.setup();
    const page = await secondScreen('nl', noAnswer);

    await user.click(within(page.main).getByRole('button', { name: page.t('secondStep.cancel') }));

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.router.state.location.pathname).toBe('/sign-in/code');
  });
});
