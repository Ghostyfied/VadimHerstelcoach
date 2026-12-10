import { createTranslator, type Language } from '@herstelcoach/shared';
import { test as base, expect } from '@playwright/test';

export { expect };

/** What the shared fixture watches on the page, for the whole of a test. */
export type PageWatch = {
  /**
   * Names a console error the test expects: a line matching `line` then passes, and the test
   * fails when no such line appeared. Every other console error fails the test.
   */
  expectConsoleError(line: RegExp): void;
  /** What fails the test, as far as it has been seen. */
  problems(): string[];
};

type Fixtures = {
  pageWatch: PageWatch;
  /** The text for `key` in the language the browser of this project prefers. */
  text: (key: string) => string;
};

// The browser's own line for a request that got no answer.
export const FAILED_REQUEST_LINE = /^Failed to load resource: net::ERR_FAILED$/;

const projectLanguages: Readonly<Record<string, Language>> = { 'nl-NL': 'nl', 'en-GB': 'en' };

/** The text for `key` in `language`, from the app's own translation files. */
export function textIn(language: Language, key: string): string {
  return createTranslator(language).t(key);
}

/** Every key of the translation files, as the app looks texts up. */
export function translationKeys(): string[] {
  const keys: string[] = [];
  const collect = (prefix: string, value: unknown): void => {
    if (typeof value === 'object' && value !== null) {
      for (const [name, inner] of Object.entries(value)) {
        collect(prefix === '' ? name : `${prefix}.${name}`, inner);
      }
    } else {
      keys.push(prefix);
    }
  };
  collect('', createTranslator('nl').getResourceBundle('nl', 'translation'));
  return keys;
}

type ViolationReport = (directive: string, blocked: string) => void;

export const test = base.extend<Fixtures>({
  pageWatch: [
    async ({ page, baseURL }, use) => {
      if (baseURL === undefined) {
        throw new Error('The browser tests need a baseURL: the address of the app.');
      }
      const appHost = new URL(baseURL).host;
      const otherHosts: string[] = [];
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const violations: string[] = [];
      const expected: RegExp[] = [];

      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol !== 'data:' && url.host !== appHost) {
          otherHosts.push(`${url.protocol}//${url.host}`);
        }
      });
      page.on('console', (message) => {
        if (message.type() === 'error') {
          consoleErrors.push(message.text());
        }
      });
      page.on('pageerror', (error) => {
        pageErrors.push(error.name);
      });
      await page.exposeFunction('reportViolation', (directive: string, blocked: string) => {
        violations.push(`${directive} (${blocked})`);
      });
      await page.addInitScript(() => {
        const report = (window as unknown as { reportViolation: ViolationReport }).reportViolation;
        document.addEventListener('securitypolicyviolation', (event) => {
          void report(event.violatedDirective, event.blockedURI);
        });
      });

      const problems = (): string[] => [
        ...otherHosts.map((host) => `a request to another host than the app's own: ${host}`),
        ...consoleErrors
          .filter((line) => !expected.some((pattern) => pattern.test(line)))
          .map((line) => `a console error the test did not expect: ${line}`),
        ...pageErrors.map((name) => `an error nothing on the page caught: ${name}`),
        ...violations.map((violation) => `a content security policy violation: ${violation}`),
      ];

      await use({ expectConsoleError: (line) => expected.push(line), problems });

      const missing = expected
        .filter((pattern) => !consoleErrors.some((line) => pattern.test(line)))
        .map((pattern) => `an expected console error that did not appear: ${pattern}`);
      const found = [...problems(), ...missing];
      if (found.length > 0) {
        throw new Error(`The page watch found:\n${found.join('\n')}`);
      }
    },
    { auto: true },
  ],

  text: async ({ locale }, use) => {
    const language = locale === undefined ? undefined : projectLanguages[locale];
    if (language === undefined) {
      throw new Error(`No language is expected for the browser locale ${locale}.`);
    }
    await use((key) => textIn(language, key));
  },
});
