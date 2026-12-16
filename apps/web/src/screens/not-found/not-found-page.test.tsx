import { createTranslator, type Language } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, signedOutAnswer } from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

function renderAddress(address: string, preferred: Language) {
  fakeApi(signedOutAnswer);
  return renderApp(address, { preferred }).router;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the not-found page', () => {
  it.each(['nl', 'en'] as const)(
    'shows a heading and a link to the start address for an unknown address, in %s',
    async (language) => {
      const t = createTranslator(language).t;
      renderAddress('/no-such-page', language);

      const main = screen.getByRole('main');
      expect(
        await within(main).findByRole('heading', { level: 1, name: t('notFound.heading') }),
      ).toBeVisible();
      expect(within(main).getByRole('link', { name: t('notFound.toStart') })).toHaveAttribute(
        'href',
        '/',
      );
    },
  );

  it('is shown inside the public layout, for an address at any depth', async () => {
    const t = createTranslator('nl').t;
    renderAddress('/a/b/c?d=e', 'nl');

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: t('notFound.heading') })).toBeVisible();
  });

  it('is not shown at the start address, which sends a signed-out person to /sign-in', async () => {
    const t = createTranslator('nl').t;
    const router = renderAddress('/', 'nl');

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(await screen.findByRole('heading', { name: t('signIn.heading') })).toBeVisible();
    expect(screen.queryByRole('heading', { name: t('notFound.heading') })).toBeNull();
  });

  it('leads to the start address from the keyboard, and on to sign in', async () => {
    const t = createTranslator('nl').t;
    const user = userEvent.setup();
    const router = renderAddress('/no-such-page', 'nl');
    const link = await screen.findByRole('link', { name: t('notFound.toStart') });

    link.focus();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByRole('heading', { name: t('notFound.heading') })).toBeNull();
  });
});
