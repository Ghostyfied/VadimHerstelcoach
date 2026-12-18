import {
  accountStates,
  type ClientListResponse,
  type ClientRowOverview,
  createTranslator,
  type ErrorCode,
  type Language,
  type MeResponse,
} from '@herstelcoach/shared';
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
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';

function practitionerIn(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Sam Proef',
    role: 'practitioner',
    isOwner: false,
    language,
  };
}

const nothingOn: ClientRowOverview = { openItems: 0, signals: [], trajectory: null, next: null };

const twoClients: ClientListResponse = {
  clients: [
    {
      id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      name: 'Chris Cliënt',
      state: 'active',
      overview: {
        openItems: 2,
        signals: [{ kind: 'morePain' }],
        trajectory: { state: 'running', week: { number: 3, of: 13 } },
        next: null,
      },
    },
    {
      id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      name: 'Dana Nieuw',
      state: 'invited',
      overview: nothingOn,
    },
  ],
};

/**
 * The client list of a practitioner whose account is in `language`, for a browser that prefers the
 * other language, once the session is known; `t` gives the texts in the account's language.
 */
async function clientList(language: Language, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp('/clients', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the client list', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in the account’s language %s, each client’s name and state, the name linked to their summary',
    async (language) => {
      const { main, fake, t } = await clientList(language, clientListAnswer(twoClients));

      expect(
        within(main).getByRole('heading', { level: 1, name: t('clients.heading') }),
      ).toBeVisible();
      const rows = await within(main).findAllByRole('listitem');
      expect(rows).toHaveLength(2);
      const [chris, dana] = rows as [HTMLElement, HTMLElement];
      expect(within(chris).getByRole('link', { name: 'Chris Cliënt' })).toHaveAttribute(
        'href',
        '/clients/0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      );
      expect(within(chris).getByText(t('accountStates.active'))).toBeVisible();
      expect(within(dana).getByRole('link', { name: 'Dana Nieuw' })).toHaveAttribute(
        'href',
        '/clients/7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      );
      expect(within(dana).getByText(t('accountStates.invited'))).toBeVisible();
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: '/api/clients', body: undefined },
      ]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'has a text of its own for every state of an account, in %s',
    (language) => {
      const { t } = createTranslator(language);

      const texts = accountStates.map((state) => t(`accountStates.${state}`));
      expect(new Set(texts).size).toBe(accountStates.length);
    },
  );

  it('opens a client’s summary from their name', async () => {
    const user = userEvent.setup();
    const { main, router } = await clientList('en', clientListAnswer(twoClients));

    await user.click(await within(main).findByRole('link', { name: 'Dana Nieuw' }));

    expect(router.state.location.pathname).toBe('/clients/7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b');
  });

  it('puts a client’s id in the address as one part of it, whatever it holds', async () => {
    const { main } = await clientList(
      'en',
      clientListAnswer({
        clients: [{ id: 'a/b?c#d', name: 'Eva Vreemd', state: 'active', overview: nothingOn }],
      }),
    );

    expect(await within(main).findByRole('link', { name: 'Eva Vreemd' })).toHaveAttribute(
      'href',
      '/clients/a%2Fb%3Fc%23d',
    );
  });

  it.each(['nl', 'en'] as const)(
    'says so, in %s, when the practitioner is on no client’s team',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer({ clients: [] }));

      expect(await within(main).findByText(t('clients.empty'))).toBeVisible();
      expect(within(main).queryByRole('list')).toBeNull();
    },
  );

  it('shows that the clients are being loaded, and no list, while the answer is awaited', async () => {
    const { main, t } = await clientList('nl', pendingAnswer);

    expect(await within(main).findByText(t('clients.loading'))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
    expect(within(main).queryByText(t('clients.empty'))).toBeNull();
  });

  it.each(['unexpected', 'not_allowed'] satisfies ErrorCode[])(
    'shows the text for %s, never the envelope’s message, and loads again on "try again"',
    async (code) => {
      const user = userEvent.setup();
      const { main, fake, t } = await clientList(
        'en',
        errorOf(code, leakedMessage),
        clientListAnswer(twoClients),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

      await user.click(within(main).getByRole('button', { name: t('clients.retry') }));

      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(requestsTo(fake).filter(({ path }) => path === '/api/clients')).toHaveLength(2);
    },
  );

  it('shows the text for unreachable when no answer came', async () => {
    const { main, t } = await clientList('en', noAnswer);

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
  });

  it('asks for the session again when it is over (not_signed_in), and the guard sends the person to sign in', async () => {
    const { router, fake } = await clientList('en', errorOf('not_signed_in'), signedOutAnswer);

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(2)).toEqual([
      { method: 'GET', path: '/api/clients', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the clients once where React runs effects twice, and shows what was answered', async () => {
    const me = practitionerIn('en');
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      meAnswer(me),
      clientListAnswer(twoClients),
      clientListAnswer({ clients: [] }),
    );
    renderApp('/clients', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
    expect(requestsTo(fake).filter(({ path }) => path === '/api/clients')).toHaveLength(1);
  });
});
