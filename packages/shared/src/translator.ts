import { createInstance, type i18n } from 'i18next';
import type { Language } from './languages.ts';
import en from './translations/en.json' with { type: 'json' };
import nl from './translations/nl.json' with { type: 'json' };

export function createTranslator(language: Language): i18n {
  const translator = createInstance();
  void translator.init({
    lng: language,
    resources: { nl: { translation: nl }, en: { translation: en } },
    initAsync: false,
    interpolation: { escapeValue: false },
    saveMissing: true,
    missingKeyHandler: (_languages, _namespace, key) => {
      throw new Error(`No translation for the key ${key}`);
    },
  });
  return translator;
}
