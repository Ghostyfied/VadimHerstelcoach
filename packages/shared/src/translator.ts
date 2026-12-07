import { createInstance, type i18n } from 'i18next';
import type { Language } from './languages.ts';
import en from './translations/en.json' with { type: 'json' };
import nl from './translations/nl.json' with { type: 'json' };

export function createTranslator(language: Language): i18n {
  const translator = createInstance();
  // With the texts given as resources and initAsync off, init finishes before it returns,
  // so the translator is usable at once and the promise it returns holds nothing to await.
  void translator.init({
    lng: language,
    resources: { nl: { translation: nl }, en: { translation: en } },
    initAsync: false,
    interpolation: { escapeValue: false },
    // i18next calls missingKeyHandler only while saveMissing is on; the two together
    // make a missing key throw instead of showing the key.
    saveMissing: true,
    missingKeyHandler: (_languages, _namespace, key) => {
      throw new Error(`No translation for the key ${key}`);
    },
  });
  return translator;
}
