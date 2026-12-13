import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  fakeApi,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { apiRequest } from '../api/api-client.ts';
import { SessionProvider, useSession } from './session-provider.tsx';
import { useSubmit } from './use-submit.ts';

let submit: ReturnType<typeof useSubmit>['submit'] | undefined;

/** A form reduced to what the hook gives it: the session's state, the failure, and `submit`. */
function Form() {
  const form = useSubmit();
  submit = form.submit;
  return (
    <>
      <p data-testid="session">{useSession().state.status}</p>
      <p data-testid="failure">{form.failure ?? 'none'}</p>
    </>
  );
}

const save = () => apiRequest(null, '/save', { method: 'POST' });

async function renderForm(): Promise<void> {
  render(
    <SessionProvider>
      <Form />
    </SessionProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second-step'));
}

function saves(fake: ReturnType<typeof fakeApi>): number {
  return requestsTo(fake).filter(({ path }) => path === '/api/save').length;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSubmit', () => {
  it('runs the request and holds no failure when it succeeds', async () => {
    const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), noContentAnswer(204));
    await renderForm();

    await act(async () => submit?.(save));

    expect(saves(fake)).toBe(1);
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
  });

  it.each(['invalid_input', 'too_many_attempts', 'unexpected'] as const)(
    'holds the code of a request answered %s',
    async (code) => {
      fakeApi(sessionAnswer({ kind: 'second-step' }), errorOf(code));
      await renderForm();

      await act(async () => submit?.(save));

      expect(screen.getByTestId('failure')).toHaveTextContent(code);
    },
  );

  it('holds unreachable when no answer came, and unexpected for anything else a request throws', async () => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), noAnswer);
    await renderForm();

    await act(async () => submit?.(save));
    expect(screen.getByTestId('failure')).toHaveTextContent('unreachable');

    await act(async () =>
      submit?.(() => Promise.reject(new RangeError('not an error of the API'))),
    );
    expect(screen.getByTestId('failure')).toHaveTextContent('unexpected');
  });

  it('takes the failure away as the next try starts', async () => {
    fakeApi(sessionAnswer({ kind: 'second-step' }), errorOf('invalid_input'), pendingAnswer);
    await renderForm();
    await act(async () => submit?.(save));
    expect(screen.getByTestId('failure')).toHaveTextContent('invalid_input');

    act(() => void submit?.(save));

    await waitFor(() => expect(screen.getByTestId('failure')).toHaveTextContent('none'));
  });

  it('sends nothing for a second call while the first is awaited, and sends again once it is over', async () => {
    let answer: ((response: Response) => void) | undefined;
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
      noContentAnswer(204),
    );
    await renderForm();

    let first: Promise<void> | undefined;
    act(() => {
      first = submit?.(save);
    });
    await act(async () => submit?.(save));
    expect(saves(fake)).toBe(1);

    await act(async () => {
      answer?.(new Response(null, { status: 204 }));
      await first;
    });
    await act(async () => submit?.(save));

    expect(saves(fake)).toBe(2);
  });

  it('asks for the session again when a request is answered not_signed_in, and holds no failure', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'second-step' }),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );
    await renderForm();

    await act(async () => submit?.(save));

    expect(screen.getByTestId('session')).toHaveTextContent('signed-out');
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/save',
      '/api/auth/session',
    ]);
  });
});
