import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Language, languages } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildEmail, templateNames } from './templates.ts';

const emailTexts = z.object({ subject: z.string(), body: z.string() });
const translationFile = z.object({
  errors: z.object({ not_found: z.string() }),
  emails: z.object({
    invitation: emailTexts,
    'password-reset': emailTexts,
    'second-step-setup': emailTexts,
  }),
});

// The files as written, read apart from the translator the templates use.
function readTranslations(language: Language): z.infer<typeof translationFile> {
  const path = join(
    import.meta.dirname,
    '../../../../packages/shared/src/translations',
    `${language}.json`,
  );
  return translationFile.parse(JSON.parse(readFileSync(path, 'utf8')));
}

const files = { nl: readTranslations('nl'), en: readTranslations('en') };
const en = files.en;

const cases = languages.flatMap((language) =>
  templateNames.map((template) => ({ language, template })),
);

const name = 'Anna de Vries';
const link = 'https://app.example.test/invitation#token-one';

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe('the email templates', () => {
  it('are the three emails of sign-in', () => {
    expect(templateNames).toEqual(['invitation', 'password-reset', 'second-step-setup']);
  });

  it.each(cases)(
    '$template in $language is its fixed text, the name and the link',
    ({ language, template }) => {
      const texts = files[language].emails[template];

      const email = buildEmail(template, language, { name, link });

      expect(email.subject).toBe(texts.subject);
      expect(email.text).toBe(texts.body.replace('{{name}}', name).replace('{{link}}', link));
    },
  );

  it.each(cases)(
    '$template in $language holds the name and the link once each',
    ({ language, template }) => {
      const email = buildEmail(template, language, { name, link });

      expect(occurrences(email.text, name)).toBe(1);
      expect(occurrences(email.text, link)).toBe(1);
      expect(email.subject).not.toContain(name);
      expect(email.subject).not.toContain(link);
    },
  );

  it.each(cases)(
    '$template in $language varies only in the name and the link',
    ({ language, template }) => {
      const first = buildEmail(template, language, { name, link });
      const second = buildEmail(template, language, {
        name: 'Bram Jansen',
        link: 'https://other.example.test/reset-password#token-two',
      });

      expect(second.subject).toBe(first.subject);
      expect(
        second.text
          .replace('Bram Jansen', '<name>')
          .replace('https://other.example.test/reset-password#token-two', '<link>'),
      ).toBe(first.text.replace(name, '<name>').replace(link, '<link>'));
    },
  );

  it.each(cases)(
    '$template in $language is neither its key nor holds a placeholder',
    ({ language, template }) => {
      const email = buildEmail(template, language, { name, link });

      for (const text of [email.subject, email.text]) {
        expect(text).not.toContain(`emails.${template}`);
        expect(text).not.toContain('{{');
        expect(text).not.toContain('}}');
        expect(text.trim()).not.toBe('');
      }
    },
  );

  it.each(templateNames)('%s has a text of its own in each language', (template) => {
    const dutch = buildEmail(template, 'nl', { name, link });
    const english = buildEmail(template, 'en', { name, link });

    expect(dutch.subject).not.toBe(english.subject);
    expect(dutch.text).not.toBe(english.text);
  });

  it('gives each template a subject of its own', () => {
    for (const language of languages) {
      const subjects = templateNames.map(
        (template) => buildEmail(template, language, { name, link }).subject,
      );
      expect(new Set(subjects).size).toBe(templateNames.length);
    }
  });

  it.each(cases)(
    'the $template text in $language has one name, one link and no other value',
    ({ language, template }) => {
      const { subject, body } = files[language].emails[template];

      expect(subject).not.toContain('{{');
      expect(body.match(/\{\{[^}]*\}\}/g)).toEqual(
        expect.arrayContaining(['{{name}}', '{{link}}']),
      );
      expect(body.match(/\{\{[^}]*\}\}/g)).toHaveLength(2);
      expect(body).not.toContain('$t(');
    },
  );

  it('puts a name or a link that looks like a placeholder or a nested text in as written', () => {
    const odd = '{{link}} $t(errors.not_found) {{name}}';

    const email = buildEmail('invitation', 'en', { name: odd, link: '$t(app.title) {{name}}' });

    expect(email.text).toContain(odd);
    expect(email.text).toContain('$t(app.title) {{name}}');
    expect(email.text).not.toContain(en.errors.not_found);
    expect(occurrences(email.text, odd)).toBe(1);
  });

  it('keeps a name with markup and a line break as plain text', () => {
    const typed = 'Eve <b>"x"</b> &amp;\r\nBcc: other@example.test';

    const email = buildEmail('password-reset', 'nl', { name: typed, link });

    expect(occurrences(email.text, typed)).toBe(1);
  });
});
