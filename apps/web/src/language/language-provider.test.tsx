import { createTranslator } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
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
});
