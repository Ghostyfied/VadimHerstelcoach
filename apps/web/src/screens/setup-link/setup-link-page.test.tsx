import type { ErrorCode, Language, MeResponse } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  setupLinkOpenAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { keptInBrowser } from '../../../test-support/kept-in-browser.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

// A token's shape: 43 characters of base64url. The page treats it as an opaque text.
const token = 'Ab3dEf6hIj9lMn2pQr5tUv8xYz1bCd4fGh7jKl0nOp2';
const leakedMessage = 'A developer message that must never reach the screen';

/** The page that opens a setup link, opened from the link in the email. */
async function setupLinkPage({
  preferred = 'nl',
  session = signedOutAnswer,
  answers = [],
}: {
  preferred?: Language;
  session?: Answer;
  answers?: Answer[];
} = {}) {
  const fake = fakeApi(session, ...answers);
  const rendered = renderApp(`/setup-link#${token}`, { preferred });
  const main = await screen.findByRole('main');
  const submit = await within(main).findByRole('button', { name: rendered.t('setupLink.submit') });
  return { ...rendered, fake, main, submit };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the page that opens a setup link', () => {
  it.each(['nl', 'en'] as const)(
    'shows its heading, what the button does and the button, in %s',
    async (preferred) => {
      const page = await setupLinkPage({ preferred });

      expect(
        within(page.main).getByRole('heading', { level: 1, name: page.t('setupLink.heading') }),
      ).toBeVisible();
      expect(within(page.main).getByText(page.t('setupLink.help'))).toBeVisible();
      // Nobody is signed in here, so nothing is replaced by going on.
      expect(within(page.main).queryByText(page.t('links.replacesSession'))).toBeNull();
    },
  );

  it('takes the token from the address, removes it from there in place of the entry, and keeps it nowhere in the browser', async () => {
    const page = await setupLinkPage();

    await waitFor(() => expect(page.router.state.location.hash).toBe(''));
    expect(page.router.state.location.pathname).toBe('/setup-link');
    expect(page.router.state.historyAction).toBe('REPLACE');
    expect(keptInBrowser(page.router)).not.toContain(token);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('still holds the token, out of the address, where React runs effects twice', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(signedOutAnswer, signedOutAnswer, pendingAnswer);
    const { router, t } = renderApp(`/setup-link#${token}`, { strict: true });
    const main = await screen.findByRole('main');
    const submit = await within(main).findByRole('button', { name: t('setupLink.submit') });
    await waitFor(() => expect(fake).toHaveBeenCalledTimes(2));
    expect(router.state.location.hash).toBe('');

    await user.click(submit);

    await waitFor(() =>
      expect(requestsTo(fake).at(-1)).toEqual({
        method: 'POST',
        path: '/api/links/setup/open',
        body: { token },
      }),
    );
  });

  it('uses nothing up as it opens: it asks only for the session until the button is pressed', async () => {
    const page = await setupLinkPage();

    expect(requestsTo(page.fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });

  it('opens the link on a press, asks for the session again and goes to the setup in place of this page', async () => {
    const user = userEvent.setup();
    // The setup screen then asks for its key, which this test leaves unanswered.
    const page = await setupLinkPage({
      answers: [
        setupLinkOpenAnswer({ next: 'setup' }),
        sessionAnswer({ kind: 'setup' }),
        pendingAnswer,
      ],
    });

    await user.click(page.submit);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/setup'));
    expect(page.router.state.historyAction).toBe('REPLACE');
    expect(requestsTo(page.fake).slice(1, 3)).toEqual([
      { method: 'POST', path: '/api/links/setup/open', body: { token } },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('shows the text for link_invalid, never the envelope’s message, and no button any more', async () => {
    const user = userEvent.setup();
    const page = await setupLinkPage({
      preferred: 'en',
      answers: [errorOf('link_invalid', leakedMessage)],
    });

    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.link_invalid'),
    );
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(within(page.main).queryByRole('button')).toBeNull();
    expect(page.router.state.location.pathname).toBe('/setup-link');
    // Signing in again sends a new link.
    expect(within(page.main).getByRole('link', { name: page.t('links.toSignIn') })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  const others: ErrorCode[] = ['invalid_input', 'too_many_attempts', 'unexpected'];

  it.each(others)('shows the text for %s and keeps the button, which tries again', async (code) => {
    const user = userEvent.setup();
    const page = await setupLinkPage({ answers: [errorOf(code), pendingAnswer] });

    await user.click(page.submit);
    expect(await within(page.main).findByRole('alert')).toHaveTextContent(page.t(`errors.${code}`));

    await user.click(page.submit);
    await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(3));
    expect(requestsTo(page.fake)[2]).toEqual({
      method: 'POST',
      path: '/api/links/setup/open',
      body: { token },
    });
  });

  it('shows the text for unreachable when no answer came', async () => {
    const user = userEvent.setup();
    const page = await setupLinkPage({ answers: [noAnswer] });

    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await setupLinkPage({ answers: [pendingAnswer] });
    await user.click(page.submit);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(2);
  });

  it('asks nothing when the address holds no token, and says to open the email’s link again', async () => {
    const fake = fakeApi(signedOutAnswer);
    const { t } = renderApp('/setup-link');

    const main = await screen.findByRole('main');
    expect(await within(main).findByText(t('links.missing'))).toBeVisible();
    expect(within(main).queryByRole('button')).toBeNull();
    expect(requestsTo(fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });

  it('stays for a person who is signed in, so that the link is not lost, and says that going on replaces that session', async () => {
    const person: MeResponse = {
      id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
      name: 'Sam Proef',
      role: 'practitioner',
      isOwner: false,
      language: 'nl',
    };
    const page = await setupLinkPage({
      session: sessionAnswer({ kind: 'full' }),
      answers: [meAnswer(person)],
    });

    await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(2));
    expect(page.router.state.location.pathname).toBe('/setup-link');
    expect(page.submit).toBeVisible();
    expect(await within(page.main).findByText(page.t('links.replacesSession'))).toBeVisible();
  });
});
