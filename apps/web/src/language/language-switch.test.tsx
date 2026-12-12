import { createTranslator } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider, useLanguage } from './language-provider.tsx';
import { LanguageSwitch } from './language-switch.tsx';

const dutch = createTranslator('nl');
const english = createTranslator('en');

function ShowsText() {
  const { t } = useTranslation();
  return <p data-testid="text">{t('errors.unexpected')}</p>;
}

function FollowsDutchAccount() {
  const { followAccount } = useLanguage();
  useEffect(() => followAccount('nl'), [followAccount]);
  return null;
}

function renderPage() {
  return render(
    <LanguageProvider>
      <ShowsText />
      <LanguageSwitch />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['nl-NL']);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LanguageSwitch', () => {
  it('names the other language', () => {
    renderPage();

    expect(screen.getByRole('button')).toHaveTextContent(dutch.t('language.switch'));
    expect(dutch.t('language.switch')).not.toBe(english.t('language.switch'));
  });

  it('switches to the other language, stores the choice, and sets lang and title', async () => {
    renderPage();
    document.title = 'not set by the switch yet';

    await userEvent.click(screen.getByRole('button', { name: dutch.t('language.switch') }));

    expect(screen.getByTestId('text')).toHaveTextContent(english.t('errors.unexpected'));
    expect(screen.getByRole('button')).toHaveTextContent(english.t('language.switch'));
    expect(localStorage.getItem('herstelcoach.language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(english.t('app.title'));
  });

  it('still switches for this visit when the browser refuses to store the choice', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const uncaught: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      uncaught.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      renderPage();

      await userEvent.click(screen.getByRole('button', { name: dutch.t('language.switch') }));

      expect(uncaught).toEqual([]);
      expect(screen.getByTestId('text')).toHaveTextContent(english.t('errors.unexpected'));
      expect(screen.getByRole('button')).toHaveTextContent(english.t('language.switch'));
      expect(document.documentElement.lang).toBe('en');
      expect(document.title).toBe(english.t('app.title'));
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('switches back on a second press', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button'));
    await userEvent.click(screen.getByRole('button'));

    expect(screen.getByTestId('text')).toHaveTextContent(dutch.t('errors.unexpected'));
    expect(localStorage.getItem('herstelcoach.language')).toBe('nl');
    expect(document.documentElement.lang).toBe('nl');
  });

  it('leaves a provider made afterwards in the stored language', async () => {
    const first = renderPage();
    await userEvent.click(screen.getByRole('button'));
    first.unmount();

    renderPage();

    expect(screen.getByTestId('text')).toHaveTextContent(english.t('errors.unexpected'));
  });

  it('is not shown while the language is an account’s', () => {
    render(
      <LanguageProvider>
        <FollowsDutchAccount />
        <LanguageSwitch />
      </LanguageProvider>,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });
});
