import { type Language, languages } from '@herstelcoach/shared';

function asLanguage(value: string): Language | undefined {
  return languages.find((language) => language === value);
}

/** The stored choice when it is a language of the app; otherwise the first preferred one that is; otherwise Dutch. */
export function pickLanguage(preferred: readonly string[], stored: string | null): Language {
  const storedLanguage = stored === null ? undefined : asLanguage(stored);
  if (storedLanguage) {
    return storedLanguage;
  }
  for (const tag of preferred) {
    const language = asLanguage(tag.split('-')[0]?.toLowerCase() ?? '');
    if (language) {
      return language;
    }
  }
  return 'nl';
}
