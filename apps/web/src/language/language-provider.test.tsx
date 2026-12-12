import { createTranslator } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useTranslation } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider, useLanguage } from './language-provider.tsx';

function ShowsText({ textKey }: { textKey: string }) {
  const { t } = useTranslation();
  return <p data-testid="text">{t(textKey)}</p>;
}

function ShowsLanguage() {
  const { language } = useLanguage();
  return <p data-testid="language">{language}</p>;
}

function SwitchesTo({ language }: { language: 'nl' | 'en' }) {
  const { setLanguage } = useLanguage();
  return (
    <button type="button" onClick={() => setLanguage(language)}>
      {language}
    </button>
  );
}

/** A page under the provider, which is given the signed-in account's language, or none. */
function Page({ account }: { account: 'nl' | 'en' | null }) {
  return (
    <LanguageProvider account={account}>
      <ShowsText textKey="errors.unexpected" />
      <ShowsLanguage />
      <SwitchesTo language="en" />
    </LanguageProvider>
  );
}

function prefer(languages: string[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  document.title = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LanguageProvider', () => {
  it.each([
    [['nl-NL'], 'nl'],
    [['en-GB'], 'en'],
    [['de-DE'], 'nl'],
  ] as const)(
    'for a browser preferring %j shows text, the lang attribute and the title in %s',
    (preferred, language) => {
      prefer([...preferred]);
      const texts = createTranslator(language);

      render(
        <LanguageProvider>
          <ShowsText textKey="errors.unexpected" />
          <ShowsLanguage />
        </LanguageProvider>,
      );

      expect(screen.getByTestId('text')).toHaveTextContent(texts.t('errors.unexpected'));
      expect(screen.getByTestId('language')).toHaveTextContent(language);
      expect(document.documentElement.lang).toBe(language);
      expect(document.title).toBe(texts.t('app.title'));
    },
  );

  it('starts in the stored language over the browser preference', () => {
    prefer(['nl-NL']);
    localStorage.setItem('herstelcoach.language', 'en');

    render(
      <LanguageProvider>
        <ShowsText textKey="errors.unexpected" />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('text')).toHaveTextContent(
      createTranslator('en').t('errors.unexpected'),
    );
  });

  it('starts in the browser preference when the browser refuses to read its storage', () => {
    prefer(['en-GB']);
    localStorage.setItem('herstelcoach.language', 'nl');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    render(
      <LanguageProvider>
        <ShowsText textKey="errors.unexpected" />
        <ShowsLanguage />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('text')).toHaveTextContent(
      createTranslator('en').t('errors.unexpected'),
    );
    expect(screen.getByTestId('language')).toHaveTextContent('en');
  });

  it('fails the render of a component that asks for an unknown key', () => {
    prefer(['nl-NL']);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() =>
      render(
        <LanguageProvider>
          <ShowsText textKey="no.such.key" />
        </LanguageProvider>,
      ),
    ).toThrow('No translation for the key no.such.key');
  });

  it('refuses useLanguage outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<ShowsLanguage />)).toThrow('LanguageProvider');
  });

  describe('while an account’s language is given', () => {
    /** Renders with nobody signed in, as on load, and returns how the session gives an account's language. */
    function renderFollowing(): (account: 'nl' | 'en' | null) => void {
      const { rerender } = render(<Page account={null} />);
      return (account) => rerender(<Page account={account} />);
    }

    it.each([
      [['en-GB'], null, 'nl'],
      [['nl-NL'], 'en', 'nl'],
      [['nl-NL'], null, 'en'],
      [['en-GB'], 'en', 'nl'],
    ] as const)(
      'for a browser preferring %j with %j stored shows the account’s %s, and leaves the stored choice alone',
      (preferred, stored, account) => {
        prefer([...preferred]);
        if (stored !== null) {
          localStorage.setItem('herstelcoach.language', stored);
        }
        const follow = renderFollowing();

        follow(account);

        expect(screen.getByTestId('text')).toHaveTextContent(
          createTranslator(account).t('errors.unexpected'),
        );
        expect(screen.getByTestId('language')).toHaveTextContent(account);
        expect(document.documentElement.lang).toBe(account);
        expect(localStorage.getItem('herstelcoach.language')).toBe(stored);
      },
    );

    it('goes back to the browser’s choice when the account is no longer given', () => {
      prefer(['en-GB']);
      const follow = renderFollowing();
      follow('nl');

      follow(null);

      expect(screen.getByTestId('text')).toHaveTextContent(
        createTranslator('en').t('errors.unexpected'),
      );
      expect(document.documentElement.lang).toBe('en');
      expect(localStorage.getItem('herstelcoach.language')).toBeNull();
    });

    it('stores a choice made meanwhile, and shows it only once the account is no longer given', async () => {
      prefer(['nl-NL']);
      const follow = renderFollowing();
      follow('nl');

      await userEvent.click(screen.getByRole('button', { name: 'en' }));

      expect(screen.getByTestId('text')).toHaveTextContent(
        createTranslator('nl').t('errors.unexpected'),
      );
      expect(localStorage.getItem('herstelcoach.language')).toBe('en');

      follow(null);

      expect(screen.getByTestId('text')).toHaveTextContent(
        createTranslator('en').t('errors.unexpected'),
      );
    });
  });
});
