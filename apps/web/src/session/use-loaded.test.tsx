import {
  type ClientListResponse,
  type ClientRowOverview,
  clientListResponseSchema,
} from '@herstelcoach/shared';
import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientListAnswer,
  errorOf,
  fakeApi,
  noAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { apiRequest } from '../api/api-client.ts';
import { SessionProvider, useSession } from './session-provider.tsx';
import { type Loaded, useLoaded } from './use-loaded.ts';

const nothingOn: ClientRowOverview = { openItems: 0, signals: [], trajectory: null, next: null };
const one: ClientListResponse = {
  clients: [
    {
      id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      name: 'Chris Cliënt',
      state: 'active',
      overview: nothingOn,
    },
  ],
};
const two: ClientListResponse = {
  clients: [
    ...one.clients,
    {
      id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      name: 'Dana Nieuw',
      state: 'invited',
      overview: nothingOn,
    },
  ],
};

let loadAgain: ReturnType<typeof useLoaded>['load'] | undefined;

function shown(state: Loaded<ClientListResponse>): string {
  switch (state.status) {
    case 'loading':
      return 'loading';
    case 'loaded':
      return `loaded ${state.value.clients.map(({ name }) => name).join(', ')}`;
    case 'failed':
      return `failed ${state.code}`;
  }
}

/** A page reduced to what the hook gives it: what it shows, and a way to load again. */
function Page() {
  const { state, load } = useLoaded(() => apiRequest(clientListResponseSchema, '/clients'));
  loadAgain = load;
  return <p data-testid="page">{shown(state)}</p>;
}

/** The page, opened once the session is known, as the guards open a page. */
function OnceTheSessionIsKnown() {
  const { state } = useSession();
  return (
    <>
      <p data-testid="session">{state.status}</p>
      {state.status === 'second-step' && <Page />}
    </>
  );
}

function renderPage({ strict = false } = {}) {
  const app = (
    <SessionProvider>
      <OnceTheSessionIsKnown />
    </SessionProvider>
  );
  render(strict ? <StrictMode>{app}</StrictMode> : app);
}

function asks(fake: ReturnType<typeof fakeApi>): number {
  return requestsTo(fake).filter(({ path }) => path === '/api/clients').length;
}

const page = () => screen.getByTestId('page');

type Respond = (response: Response) => void;

/**
 * The way to answer a held request, once it has been sent. The page shows loading before its
 * effect sends the request, so a test answers only after this, and fails if it is never sent.
 */
function sent(held: () => Respond | undefined): Promise<Respond> {
  return waitFor(() => {
    const respond = held();
    if (respond === undefined) {
      throw new Error('The held request has not been sent yet');
    }
    return respond;
  });
}

beforeEach(() => {
  localStorage.clear();
  loadAgain = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useLoaded', () => {
  it('gives loading while the answer is awaited, then the loaded value, having asked once', async () => {
    let answer: Respond | undefined;
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), held);
    renderPage();

    await waitFor(() => expect(page()).toHaveTextContent('loading'));
    const respond = await sent(() => answer);
    await act(async () => respond(await clientListAnswer(one)()));

    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt'));
    expect(asks(fake)).toBe(1);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks once where React runs effects twice', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      sessionAnswer({ kind: 'second-step' }),
      clientListAnswer(one),
      clientListAnswer(two),
    );
    renderPage({ strict: true });

    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt'));
    expect(asks(fake)).toBe(1);
  });

  it.each([
    ['unexpected', errorOf('unexpected')],
    ['not_found', errorOf('not_found')],
    ['unreachable', noAnswer],
  ] as const)('gives the code %s of a failed request', async (code, failure) => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), failure);
    renderPage();

    await waitFor(() => expect(page()).toHaveTextContent(`failed ${code}`));
  });

  it('asks for the session again when the answer is not_signed_in, and gives no failure', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );
    renderPage();

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('signed-out'));
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/clients',
      '/api/auth/session',
    ]);
  });

  it('shows no failure while the session is asked for again after not_signed_in', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      errorOf('not_signed_in'),
      pendingAnswer,
    );
    renderPage();

    await waitFor(() =>
      expect(requestsTo(fake).map(({ path }) => path)).toEqual([
        '/api/auth/session',
        '/api/clients',
        '/api/auth/session',
      ]),
    );
    // The session's answer is still awaited: the page is as it was, with nothing refused to show.
    expect(page()).toHaveTextContent('loading');
    expect(page()).not.toHaveTextContent('failed');
  });

  it('loads again on request after a failure, showing loading until the new answer comes', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      errorOf('unexpected'),
      pendingAnswer,
    );
    renderPage();
    await waitFor(() => expect(page()).toHaveTextContent('failed unexpected'));

    act(() => void loadAgain?.());

    await waitFor(() => expect(page()).toHaveTextContent('loading'));
    expect(asks(fake)).toBe(2);
  });

  it('loads again on request while a value is shown, keeping it until the new answer comes', async () => {
    let answer: Respond | undefined;
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      clientListAnswer(one),
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    renderPage();
    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt'));

    act(() => void loadAgain?.());
    await waitFor(() => expect(asks(fake)).toBe(2));
    expect(page()).toHaveTextContent('loaded Chris Cliënt');

    const respond = await sent(() => answer);
    await act(async () => respond(await clientListAnswer(two)()));
    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt, Dana Nieuw'));
  });

  it.each([
    ['unexpected', errorOf('unexpected')],
    ['unreachable', noAnswer],
  ] as const)(
    'keeps the value shown, and shows no failure, when a quiet load fails with %s',
    async (_code, failure) => {
      const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), clientListAnswer(one), failure);
      renderPage();
      await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt'));

      await act(async () => loadAgain?.({ quiet: true }));

      expect(asks(fake)).toBe(2);
      expect(page()).toHaveTextContent('loaded Chris Cliënt');
    },
  );

  it('gives the answer of a quiet load that succeeds', async () => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), clientListAnswer(one), clientListAnswer(two));
    renderPage();
    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt'));

    await act(async () => loadAgain?.({ quiet: true }));

    expect(page()).toHaveTextContent('loaded Chris Cliënt, Dana Nieuw');
  });

  it('gives the answer to the latest request, also when an earlier one is answered after it', async () => {
    let first: Respond | undefined;
    fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      clientListAnswer({ clients: [] }),
      () =>
        new Promise<Response>((resolve) => {
          first = resolve;
        }),
      clientListAnswer(two),
    );
    renderPage();
    await waitFor(() => expect(page()).toHaveTextContent('loaded'));

    act(() => void loadAgain?.());
    await act(async () => loadAgain?.());
    await waitFor(() => expect(page()).toHaveTextContent('loaded Chris Cliënt, Dana Nieuw'));

    const answerFirst = await sent(() => first);
    await act(async () => answerFirst(await clientListAnswer(one)()));
    expect(page()).toHaveTextContent('loaded Chris Cliënt, Dana Nieuw');
  });
});
