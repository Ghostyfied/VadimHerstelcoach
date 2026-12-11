import { createTranslator, type Language } from '@herstelcoach/shared';

export const templateNames = ['invitation', 'password-reset', 'second-step-setup'] as const;

export type TemplateName = (typeof templateNames)[number];

/** A plain-text email: a fixed subject, and a body that holds the name and the link once each. */
export type Email = { readonly subject: string; readonly text: string };

const translators: Record<Language, ReturnType<typeof createTranslator>> = {
  nl: createTranslator('nl'),
  en: createTranslator('en'),
};

/** The email `template` in `language`, built from the translation files. */
export function buildEmail(
  template: TemplateName,
  language: Language,
  values: { readonly name: string; readonly link: string },
): Email {
  const translator = translators[language];
  return {
    subject: translator.t(`emails.${template}.subject`),
    text: translator.t(`emails.${template}.body`, { name: values.name, link: values.link }),
  };
}
