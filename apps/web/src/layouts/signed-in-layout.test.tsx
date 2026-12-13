import { createTranslator, type MeResponse } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../test-support/fake-api.ts';
import { renderApp } from '../../test-support/render-app.tsx';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: true,
  language: 'en',
};
const t = createTranslator('en').t;

async function signedInPage(...answers: Parameters<typeof fakeApi>) {
  const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me), ...answers);
  const { router } = renderApp('/', { preferred: 'nl' });
  const banner = screen.getByRole('banner');
  await within(banner).findByText(me.name);
  return { fake, router, banner };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SignedInLayout', () => {
  it('shows, in the top bar, the app’s name, the person’s name, settings and sign-out', async () => {
    const { banner } = await signedInPage();

    expect(within(banner).getByText(t('app.title'))).toBeVisible();
    expect(within(banner).getByRole('link', { name: t('signedIn.settings') })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(banner).getByRole('button', { name: t('signedIn.signOut') })).toBeVisible();
  });

  it('shows no language switch: the language is the account’s', async () => {
    const { banner } = await signedInPage();

    expect(within(banner).queryByRole('button', { name: t('language.switch') })).toBeNull();
    expect(
      within(banner).queryByRole('button', { name: createTranslator('nl').t('language.switch') }),
    ).toBeNull();
  });

  it('signs out, asks for the session again, and ends on the sign-in screen', async () => {
    const user = userEvent.setup();
    const { fake, router, banner } = await signedInPage(noContentAnswer(204), signedOutAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(fake).slice(2)).toEqual([
      { method: 'POST', path: '/api/auth/sign-out', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('ends on the sign-in screen when the session was already over at sign-out', async () => {
    const user = userEvent.setup();
    const { router, banner } = await signedInPage(errorOf('not_signed_in'), signedOutAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
  });

  it('shows the text when sign-out fails otherwise, and stays signed in', async () => {
    const user = userEvent.setup();
    const { router, banner } = await signedInPage(noAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    expect(await within(screen.getByRole('main')).findByRole('alert')).toHaveTextContent(
      t('errors.unreachable'),
    );
    expect(router.state.location.pathname).toBe('/');
    expect(within(banner).getByText(me.name)).toBeVisible();
  });
});
