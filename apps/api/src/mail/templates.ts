import { createTranslator, type Language } from '@herstelcoach/shared';

export const templateNames = ['invitation', 'password-reset', 'second-step-setup'] as const;

export type TemplateName = (typeof templateNames)[number];

/** A plain-text email: a fixed subject, and a body that holds the name and the link once each. */
export type Email = { readonly subject: string; readonly text: string };

const translators: Record<Language, ReturnType<typeof createTranslator>> = {
  nl: createTranslator('nl'),
  en: createTranslator('en'),
};

// Whitespace, control characters and the characters that turn the direction of text.
const breaks = /[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu;

/** `text` on one line: each run of whitespace, control and direction characters is one space. */
export function oneLine(text: string): string {
  return text.replace(breaks, ' ').trim();
}

/**
 * The email `template` in `language`, built from the translation files. The name is put in on one
 * line, so that a typed name cannot add a paragraph of its own to the fixed text.
 */
export function buildEmail(
  template: TemplateName,
  language: Language,
  values: { readonly name: string; readonly link: string },
): Email {
  const translator = translators[language];
  return {
    subject: translator.t(`emails.${template}.subject`),
    text: translator.t(`emails.${template}.body`, {
      name: oneLine(values.name),
      link: values.link,
    }),
  };
}
