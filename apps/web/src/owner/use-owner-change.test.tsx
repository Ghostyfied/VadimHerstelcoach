import { createTranslator } from '@herstelcoach/shared';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { apiRequest } from '../api/api-client.ts';
import { SessionProvider, useSession } from '../session/session-provider.tsx';
import { useOwnerChange } from './use-owner-change.ts';

type Action = 'deactivate' | 'reactivate';

let run: ReturnType<typeof useOwnerChange<Action>>['run'] | undefined;
const reload = vi.fn(async () => {});
const { t } = createTranslator('en');

/** A screen reduced to what the hook gives it: the session, the conflict, the failure, the dialog. */
function Screen() {
  const change = useOwnerChange<Action>(reload);
  run = change.run;
  return (
    <>
      <p data-testid="session">{useSession().state.status}</p>
      <p data-testid="conflict">{change.conflict ?? 'none'}</p>
      <p data-testid="failure">{change.failure ?? 'none'}</p>
      {change.dialog}
    </>
  );
}

const change = () => apiRequest(null, '/change', { method: 'POST' });

/** The screen, once the session is known, with the API answering `answers` after the session. */
async function renderScreen(...answers: Answer[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en']);
  const fake = fakeApi(sessionAnswer({ kind: 'second-step' }), ...answers);
  const { unmount } = render(
    <SessionProvider>
      <Screen />
    </SessionProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second-step'));
  return { fake, user: userEvent.setup(), unmount };
}

/** Starts the change, which is not awaited: it waits for the dialog. Returns the dialog. */
async function startChange(action: Action = 'deactivate'): Promise<HTMLElement> {
  act(() => {
    void run?.(action, change);
  });
  return screen.findByRole('dialog', { name: t('reconfirm.heading') });
}

async function giveCode(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  code = '123456',
) {
  const field = within(dialog).getByLabelText(t('reconfirm.code'));
  await user.clear(field);
  await user.type(field, code);
  await user.click(within(dialog).getByRole('button', { name: t('reconfirm.submit') }));
}

function pathsOf(fake: ReturnType<typeof fakeApi>): string[] {
  return requestsTo(fake)
    .slice(1)
    .map(({ path }) => path);
}

beforeEach(() => {
  localStorage.clear();
  reload.mockClear();
  run = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useOwnerChange', () => {
  it('sends the change once, and asks for no code, when the server takes it', async () => {
    const { fake } = await renderScreen(noContentAnswer(204));

    await act(async () => run?.('deactivate', change));

    expect(pathsOf(fake)).toEqual(['/api/change']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
  });

  it('asks for a code when the server wants a fresh one, re-confirms with it, and then sends the change once more', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
    );

    const dialog = await startChange();
    expect(pathsOf(fake)).toEqual(['/api/change']);
    await giveCode(dialog, user, '654321');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(requestsTo(fake).slice(1)).toEqual([
        { method: 'POST', path: '/api/change', body: undefined },
        { method: 'POST', path: '/api/me/reconfirm', body: { code: '654321' } },
        { method: 'POST', path: '/api/change', body: undefined },
      ]),
    );
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
    expect(reload).not.toHaveBeenCalled();
  });

  it('holds a conflict answered to the second sending as the action’s, and loads again, as for the first', async () => {
    const { user } = await renderScreen(
      errorOf('second_step_required'),
      noContentAnswer(204),
      errorOf('conflict'),
    );

    await giveCode(await startChange('reactivate'), user);

    await waitFor(() => expect(screen.getByTestId('conflict')).toHaveTextContent('reactivate'));
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads again with nothing to say when the second sending is answered not_found, as for the first', async () => {
    const { user } = await renderScreen(
      errorOf('second_step_required'),
      noContentAnswer(204),
      errorOf('not_found'),
    );

    await giveCode(await startChange(), user);

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
  });

  it('sends the change once more only: a second want of a fresh code is a failure, with no second dialog', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      noContentAnswer(204),
      errorOf('second_step_required'),
    );

    await giveCode(await startChange(), user);

    await waitFor(() =>
      expect(screen.getByTestId('failure')).toHaveTextContent('second_step_required'),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pathsOf(fake)).toEqual(['/api/change', '/api/me/reconfirm', '/api/change']);
  });

  it.each([
    ['its cancel button', 'button'],
    ['Escape', 'escape'],
  ] as const)(
    'changes nothing and shows no error when the dialog is closed without a code, by %s',
    async (_by, how) => {
      const { fake, user } = await renderScreen(errorOf('second_step_required'));
      const dialog = await startChange();

      if (how === 'button') {
        await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));
      } else {
        await user.keyboard('{Escape}');
      }

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(pathsOf(fake)).toEqual(['/api/change']);
      expect(screen.getByTestId('failure')).toHaveTextContent('none');
      expect(screen.getByTestId('conflict')).toHaveTextContent('none');
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it('can run again after the dialog was closed without a code: it asks again, and goes on once a code is given', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
    );
    const first = await startChange();
    await user.click(within(first).getByRole('button', { name: t('reconfirm.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pathsOf(fake)).toEqual(['/api/change']));

    await giveCode(await startChange(), user);

    await waitFor(() =>
      expect(pathsOf(fake)).toEqual([
        '/api/change',
        '/api/change',
        '/api/me/reconfirm',
        '/api/change',
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(screen.getByTestId('conflict')).toHaveTextContent('none');
  });

  it('sends the change no second time when the page has gone by the time the code is accepted', async () => {
    let answer: ((response: Response) => void) | undefined;
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const { fake, user, unmount } = await renderScreen(
      errorOf('second_step_required'),
      held,
      noContentAnswer(204),
    );
    let ended: Promise<void> | undefined;
    act(() => {
      ended = run?.('deactivate', change);
    });
    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
    await giveCode(dialog, user);
    await waitFor(() => expect(pathsOf(fake)).toEqual(['/api/change', '/api/me/reconfirm']));

    unmount();
    answer?.(await noContentAnswer(204)());
    await ended;

    expect(pathsOf(fake)).toEqual(['/api/change', '/api/me/reconfirm']);
    expect(reload).not.toHaveBeenCalled();
  });

  it('runs one change at a time: while the dialog is open, another change sends nothing', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
    );
    const dialog = await startChange();

    await act(async () => run?.('reactivate', change));
    expect(pathsOf(fake)).toEqual(['/api/change']);

    await giveCode(dialog, user);
    await waitFor(() =>
      expect(pathsOf(fake)).toEqual(['/api/change', '/api/me/reconfirm', '/api/change']),
    );
  });

  it('keeps the dialog open after a code that was not accepted, and goes on with the next one', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      errorOf('code_not_accepted'),
      noContentAnswer(204),
      noContentAnswer(204),
    );
    const dialog = await startChange();

    await giveCode(dialog, user, '111111');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      t('errors.code_not_accepted'),
    );
    await giveCode(dialog, user, '222222');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(pathsOf(fake)).toEqual([
        '/api/change',
        '/api/me/reconfirm',
        '/api/me/reconfirm',
        '/api/change',
      ]),
    );
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
  });

  it('hands over to the session when the fifth wrong code ends it: no more sending, and the person is signed out', async () => {
    const { fake, user } = await renderScreen(
      errorOf('second_step_required'),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );

    await giveCode(await startChange(), user);

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('signed-out'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pathsOf(fake)).toEqual(['/api/change', '/api/me/reconfirm', '/api/auth/session']);
    expect(screen.getByTestId('failure')).toHaveTextContent('none');
    expect(reload).not.toHaveBeenCalled();
  });
});
