import { createTranslator, type Language } from '@herstelcoach/shared';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../language/language-provider.tsx';
import { routes } from '../../router.tsx';

function renderAddress(address: string, preferred: Language) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([preferred]);
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
  return router;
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
    (language) => {
      const t = createTranslator(language).t;
      renderAddress('/no-such-page', language);

      const main = screen.getByRole('main');
      expect(
        within(main).getByRole('heading', { level: 1, name: t('notFound.heading') }),
      ).toBeVisible();
      expect(within(main).getByRole('link', { name: t('notFound.toStart') })).toHaveAttribute(
        'href',
        '/',
      );
    },
  );

  it('is shown inside the public layout, for an address at any depth', () => {
    const t = createTranslator('nl').t;
    renderAddress('/a/b/c?d=e', 'nl');

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t('notFound.heading') })).toBeVisible();
  });

  it('is not shown at the start address', () => {
    const t = createTranslator('nl').t;
    renderAddress('/', 'nl');

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('notFound.heading') })).toBeNull();
  });

  it('leads to the start address from the keyboard', async () => {
    const t = createTranslator('nl').t;
    const user = userEvent.setup();
    const router = renderAddress('/no-such-page', 'nl');
    const link = screen.getByRole('link', { name: t('notFound.toStart') });

    link.focus();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByRole('heading', { name: t('notFound.heading') })).toBeNull();
  });
});
