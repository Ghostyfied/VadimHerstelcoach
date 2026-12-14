import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  fakeApi,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { apiRequest } from '../api/api-client.ts';
import { SessionProvider, useSession } from './session-provider.tsx';
import { useChange } from './use-change.ts';

type Action = 'add' | 'remove';

let run: ReturnType<typeof useChange<Action>>['run'] | undefined;
const reload = vi.fn(async () => {});

/** A screen reduced to what the hook gives it: the session's state, the conflict, the failure, `run`. */
function Screen() {
  const change = useChange<Action>(reload);
  run = change.run;
  return (
    <>
      <p data-testid="session">{useSession().state.status}</p>
      <p data-testid="conflict">{change.conflict ?? 'none'}</p>
      <p data-testid="failure">{change.failure ?? 'none'}</p>
    </>
  );
}

const save = () => apiRequest(null, '/save', { method: 'POST' });

async function renderScreen(): Promise<void> {
  render(
    <SessionProvider>
      <Screen />
    </SessionProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second-step'));
}

beforeEach(() => {
  localStorage.clear();
  reload.mockClear();
  run = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useChange', () => {
  it('runs the request, and holds no conflict and no failure and loads nothing again when it succeeds', async () => {
    const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), noContentAnswer(204));
    await renderScreen();

    await act(async () => run?.('add', save));

    expect(requestsTo(fake).map(({ path }) => path)).toEqual(['/api/auth/session', '/api/save']);
    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(['add', 'remove'] as const)(
    'holds the action %s that was refused as a conflict, as no failure, and loads again',
    async (action) => {
      fakeApi(sessionAnswer({ kind: 'second-step' }), errorOf('conflict'));
      await renderScreen();

      await act(async () => run?.(action, save));

      expect(screen.getByTestId('conflict')).toHaveTextContent(action);
      expect(screen.getByTestId('failure')).toHaveTextContent('none');
      expect(reload).toHaveBeenCalledTimes(1);
    },
  );

  it('loads again, with no conflict and no failure, when the answer is not_found', async () => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), errorOf('not_found'));
    await renderScreen();

    await act(async () => run?.('remove', save));

    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
  });

  it.each([
    ['email_unavailable', errorOf('email_unavailable')],
    ['unexpected', errorOf('unexpected')],
    ['unreachable', noAnswer],
  ] as const)(
    'holds the code %s of any other failure, and loads nothing again',
    async (code, failure) => {
      fakeApi(sessionAnswer({ kind: 'second-step' }), failure);
      await renderScreen();

      await act(async () => run?.('add', save));

      expect(screen.getByTestId('failure')).toHaveTextContent(code);
      expect(screen.getByTestId('conflict')).toHaveTextContent('none');
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it('holds the conflict no longer once the next try starts', async () => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), errorOf('conflict'), errorOf('unexpected'));
    await renderScreen();
    await act(async () => run?.('add', save));
    expect(screen.getByTestId('conflict')).toHaveTextContent('add');

    await act(async () => run?.('remove', save));

    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
    expect(screen.getByTestId('failure')).toHaveTextContent('unexpected');
  });

  it('asks for the session again when the answer is not_signed_in, as every form does', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );
    await renderScreen();

    await act(async () => run?.('add', save));

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('signed-out'));
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/save',
      '/api/auth/session',
    ]);
    expect(reload).not.toHaveBeenCalled();
  });
});
