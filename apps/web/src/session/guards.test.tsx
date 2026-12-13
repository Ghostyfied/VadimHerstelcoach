import type { MeResponse } from '@herstelcoach/shared';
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
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { renderApp } from '../../test-support/render-app.tsx';
import { addressFor } from './guards.tsx';

const person: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: false,
  language: 'nl',
};

/** The answers with which the session provider learns of each state. */
const answersFor: Record<'signed-out' | 'second-step' | 'setup' | 'full', Answer[]> = {
  'signed-out': [signedOutAnswer],
  'second-step': [sessionAnswer({ kind: 'second-step' })],
  setup: [sessionAnswer({ kind: 'setup' })],
  full: [sessionAnswer({ kind: 'full' }), meAnswer(person)],
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('addressFor', () => {
  it.each([
    ['signed-out', '/sign-in'],
    ['second-step', '/sign-in/code'],
    ['setup', '/setup'],
    ['full', '/'],
  ] as const)('sends a person whose session is %s to %s', (status, address) => {
    expect(addressFor(status)).toBe(address);
  });
});

describe('the guards', () => {
  it.each([
    ['signed-out', '/', '/sign-in'],
    ['signed-out', '/sign-in/code', '/sign-in'],
    ['signed-out', '/sign-in', '/sign-in'],
    ['second-step', '/', '/sign-in/code'],
    ['second-step', '/sign-in', '/sign-in/code'],
    ['second-step', '/sign-in/code', '/sign-in/code'],
    ['setup', '/', '/setup'],
    ['setup', '/sign-in', '/setup'],
    ['setup', '/sign-in/code', '/setup'],
    ['full', '/sign-in', '/'],
    ['full', '/sign-in/code', '/'],
    ['full', '/', '/'],
  ] as const)('send a %s person from %s to %s', async (status, from, to) => {
    fakeApi(...answersFor[status]);

    const { router } = renderApp(from);

    await waitFor(() => expect(router.state.location.pathname).toBe(to));
  });

  it.each(['/', '/sign-in', '/sign-in/code'])(
    'show that the session is being checked at %s, and not the page, while the answer is awaited',
    (address) => {
      fakeApi(pendingAnswer);

      const { router, t } = renderApp(address);

      const main = screen.getByRole('main');
      expect(within(main).getByText(t('session.checking'))).toBeVisible();
      expect(within(main).queryByRole('heading')).toBeNull();
      expect(router.state.location.pathname).toBe(address);
    },
  );

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'show the error notice and "try again" when %s, and go on once an answer comes',
    async (_, failure, code) => {
      const user = userEvent.setup();
      const fake = fakeApi(failure, signedOutAnswer);
      const { router, t } = renderApp('/');

      const main = await screen.findByRole('main');
      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(router.state.location.pathname).toBe('/');

      await user.click(within(main).getByRole('button', { name: t('session.retry') }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
      expect(fake).toHaveBeenCalledTimes(2);
    },
  );

  it('leave the not-found page to anyone', async () => {
    fakeApi(...answersFor.full);

    const { router, t } = renderApp('/no-such-page');

    expect(await screen.findByRole('heading', { name: t('notFound.heading') })).toBeVisible();
    expect(router.state.location.pathname).toBe('/no-such-page');
  });
});
