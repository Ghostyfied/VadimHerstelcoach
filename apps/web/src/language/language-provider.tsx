import { createTranslator, type Language } from '@herstelcoach/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { I18nextProvider } from 'react-i18next';
import { pickLanguage } from './pick-language.ts';

const storageKey = 'herstelcoach.language';

// A browser that blocks storage throws on reading and writing it, and on a write when it is full.
function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function storeLanguage(language: Language): void {
  try {
    localStorage.setItem(storageKey, language);
  } catch {
    // The choice then holds for this visit only.
  }
}

interface LanguageContextValue {
  /** The language every text is shown in: the account's while one is followed, else the browser's choice. */
  language: Language;
  /** Whether the language is an account's, which no switch on the page changes. */
  followsAccount: boolean;
  /** The choice on a public screen: stored in the browser, and shown while no account is followed. */
  setLanguage: (language: Language) => void;
  /** The signed-in account's language, or `null` when nobody is signed in; nothing is stored. */
  followAccount: (language: Language | null) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [picked] = useState(() => pickLanguage(navigator.languages, readStoredLanguage()));
  const [translator] = useState(() => createTranslator(picked));
  const [chosen, setChosen] = useState(picked);
  const [accountLanguage, followAccount] = useState<Language | null>(null);
  const language = accountLanguage ?? chosen;

  // Before the browser paints, so that no text is shown in the language it is leaving.
  useLayoutEffect(() => {
    if (translator.language !== language) {
      void translator.changeLanguage(language);
    }
    document.documentElement.lang = language;
    document.title = translator.t('app.title', { lng: language });
  }, [language, translator]);

  const setLanguage = useCallback((next: Language) => {
    storeLanguage(next);
    setChosen(next);
  }, []);

  const value = useMemo(
    () => ({ language, followsAccount: accountLanguage !== null, setLanguage, followAccount }),
    [language, accountLanguage, setLanguage],
  );

  return (
    <LanguageContext value={value}>
      <I18nextProvider i18n={translator}>{children}</I18nextProvider>
    </LanguageContext>
  );
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (value === null) {
    throw new Error('useLanguage is called outside a LanguageProvider');
  }
  return value;
}
