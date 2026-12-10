import { createTranslator, type Language } from '@herstelcoach/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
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
  language: Language;
  setLanguage: (language: Language) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [picked] = useState(() => pickLanguage(navigator.languages, readStoredLanguage()));
  const [translator] = useState(() => createTranslator(picked));
  const [language, setCurrentLanguage] = useState(picked);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = translator.t('app.title', { lng: language });
  }, [language, translator]);

  const setLanguage = useCallback(
    (next: Language) => {
      void translator.changeLanguage(next);
      storeLanguage(next);
      setCurrentLanguage(next);
    },
    [translator],
  );

  const value = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);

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
