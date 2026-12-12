import { createTranslator, type MeResponse } from '@herstelcoach/shared';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useTranslation } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  fakeApi,
  malformedAnswer,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { LanguageProvider } from '../language/language-provider.tsx';
import { SessionProvider, type SessionState, useMe, useSession } from './session-provider.tsx';

const dutchClient: MeResponse = {
  name: 'Sam Proef',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

let refresh: (() => Promise<void>) | undefined;

function ShowsSession() {
  const session = useSession();
  refresh = session.refresh;
  const { t } = useTranslation();
  return (
    <>
      <p data-testid="state">{summaryOf(session.state)}</p>
      <p data-testid="text">{t('errors.unexpected')}</p>
    </>
  );
}

function summaryOf(state: SessionState): string {
  switch (state.status) {
    case 'full':
      return `full ${state.me.name} ${state.me.language}`;
    case 'failed':
      return `failed ${state.code}`;
    default:
      return state.status;
  }
}

function renderProvider() {
  render(
    <LanguageProvider>
      <SessionProvider>
        <ShowsSession />
      </SessionProvider>
    </LanguageProvider>,
  );
}

async function expectState(text: string): Promise<void> {
  await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(text));
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-GB']);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SessionProvider', () => {
  it('is checking while the first answer is awaited', () => {
    fakeApi(pendingAnswer);
    renderProvider();

    expect(screen.getByTestId('state')).toHaveTextContent('checking');
  });

  it('asks for the session’s kind, and is signed out on not_signed_in, asking nothing more', async () => {
    const fake = fakeApi(signedOutAnswer);
    renderProvider();

    await expectState('signed-out');
    expect(requestsTo(fake)).toEqual([
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('asks for /me when the kind is full, and holds the person', async () => {
    const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(dutchClient));
    renderProvider();

    await expectState('full Sam Proef nl');
    expect(requestsTo(fake).map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /api/auth/session',
      'GET /api/me',
    ]);
  });

  it.each(['second-step', 'setup'] as const)(
    'is %s for that kind, without asking for /me',
    async (kind) => {
      const fake = fakeApi(sessionAnswer({ kind }));
      renderProvider();

      await expectState(kind);
      expect(fake).toHaveBeenCalledTimes(1);
    },
  );

  it('is signed out when /me answers not_signed_in: the session ended in between', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), signedOutAnswer);
    renderProvider();

    await expectState('signed-out');
  });

  it.each([
    ['the request gets no answer', noAnswer, 'unreachable'],
    ['the server fails', errorOf('unexpected'), 'unexpected'],
    // Deliberately malformed: a proxy's error page, which the API never sends.
    [
      'the answer is not the API’s',
      malformedAnswer(502, '<html>Bad gateway</html>', 'text/html'),
      'unexpected',
    ],
  ])('has failed, with the code, when %s', async (_, answer, code) => {
    fakeApi(answer);
    renderProvider();

    await expectState(`failed ${code}`);
  });

  it('has failed when /me fails with anything but not_signed_in', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), errorOf('unexpected'));
    renderProvider();

    await expectState('failed unexpected');
  });

  it('asks again on refresh, and holds the new answer', async () => {
    const fake = fakeApi(signedOutAnswer, sessionAnswer({ kind: 'full' }), meAnswer(dutchClient));
    renderProvider();
    await expectState('signed-out');

    await act(async () => refresh?.());

    await expectState('full Sam Proef nl');
    expect(fake).toHaveBeenCalledTimes(3);
  });

  it('keeps what it holds while a refresh is awaited', async () => {
    fakeApi(signedOutAnswer, pendingAnswer);
    renderProvider();
    await expectState('signed-out');

    act(() => {
      void refresh?.();
    });

    expect(screen.getByTestId('state')).toHaveTextContent('signed-out');
  });

  it('is checking again on a refresh after a failure', async () => {
    fakeApi(noAnswer, pendingAnswer);
    renderProvider();
    await expectState('failed unreachable');

    act(() => {
      void refresh?.();
    });

    await expectState('checking');
  });

  it('holds only the answer to the latest request when two cross', async () => {
    let answerFirst: ((response: Response) => void) | undefined;
    fakeApi(
      signedOutAnswer,
      () =>
        new Promise<Response>((resolve) => {
          answerFirst = resolve;
        }),
      sessionAnswer({ kind: 'second-step' }),
    );
    renderProvider();
    await expectState('signed-out');

    act(() => {
      void refresh?.();
    });
    await act(async () => refresh?.());
    await expectState('second-step');
    await act(async () => {
      answerFirst?.(
        new Response(JSON.stringify({ kind: 'setup' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    expect(screen.getByTestId('state')).toHaveTextContent('second-step');
  });

  it('shows every text in the account’s language while full, and the browser’s once signed out', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(dutchClient), signedOutAnswer);
    localStorage.setItem('herstelcoach.language', 'en');
    renderProvider();

    await expectState('full Sam Proef nl');
    expect(screen.getByTestId('text')).toHaveTextContent(
      createTranslator('nl').t('errors.unexpected'),
    );
    expect(document.documentElement.lang).toBe('nl');
    expect(localStorage.getItem('herstelcoach.language')).toBe('en');

    await act(async () => refresh?.());

    await expectState('signed-out');
    expect(screen.getByTestId('text')).toHaveTextContent(
      createTranslator('en').t('errors.unexpected'),
    );
    expect(document.documentElement.lang).toBe('en');
  });
});

function ShowsMe() {
  return <p data-testid="me">{useMe().name}</p>;
}

function MeWhenFull() {
  return useSession().state.status === 'full' ? <ShowsMe /> : null;
}

describe('useMe', () => {
  it('gives the signed-in person under a full session', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(dutchClient));
    render(
      <LanguageProvider>
        <SessionProvider>
          <ShowsSession />
          <MeWhenFull />
        </SessionProvider>
      </LanguageProvider>,
    );

    expect(await screen.findByTestId('me')).toHaveTextContent('Sam Proef');
  });

  it('refuses to be asked outside a full session', () => {
    fakeApi(pendingAnswer);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() =>
      render(
        <LanguageProvider>
          <SessionProvider>
            <ShowsMe />
          </SessionProvider>
        </LanguageProvider>,
      ),
    ).toThrow('full session');
  });
});

describe('useSession', () => {
  it('refuses to be asked outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<ShowsSession />)).toThrow('SessionProvider');
  });
});
