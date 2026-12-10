import { createTranslator, type Language } from '@herstelcoach/shared';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../language/language-provider.tsx';
import { PublicLayout } from './public-layout.tsx';

function renderLayout(preferred: Language) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([preferred]);
  const router = createMemoryRouter([
    {
      element: <PublicLayout />,
      children: [{ index: true, element: <span data-testid="page" /> }],
    },
  ]);
  render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PublicLayout', () => {
  it.each(['nl', 'en'] as const)(
    'shows the top bar with the app’s name and the language switch, in %s',
    (language) => {
      const t = createTranslator(language).t;
      renderLayout(language);

      const banner = screen.getByRole('banner');
      expect(within(banner).getByText(t('app.title'))).toBeInTheDocument();
      expect(within(banner).getByRole('button', { name: t('language.switch') })).toBeVisible();
    },
  );

  it('shows its page inside the main region, outside the top bar', () => {
    renderLayout('nl');

    const page = screen.getByTestId('page');
    expect(within(screen.getByRole('main')).getByTestId('page')).toBe(page);
    expect(within(screen.getByRole('banner')).queryByTestId('page')).toBeNull();
  });
});
