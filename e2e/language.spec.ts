import type { Language } from '@herstelcoach/shared';
import type { Page } from '@playwright/test';
import { expect, giveCode, makePerson, signIn, test, textIn, translationKeys } from './fixtures.ts';

async function expectSignInScreenIn(page: Page, language: Language): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'signIn.heading'),
  );
  await expect(page.getByLabel(textIn(language, 'signIn.email'), { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await expect(page).toHaveTitle(textIn(language, 'app.title'));
}

/** Every line of visible text on the page, the buttons' and the title included. */
async function visibleTexts(page: Page): Promise<string[]> {
  // biome-ignore lint/performance/useDomNodeTextContent: the rendered, visible text is what is checked.
  const lines = await page.locator('body').innerText();
  return [await page.title(), ...lines.split('\n')].map((line) => line.trim());
}

async function expectNoTranslationKey(page: Page): Promise<void> {
  const texts = await visibleTexts(page);
  expect(texts.filter((line) => line !== '').length).toBeGreaterThan(2);
  const keys = new Set(translationKeys());
  expect(texts.filter((line) => keys.has(line))).toEqual([]);
}

const preferences: readonly [string, Language][] = [
  ['nl-NL', 'nl'],
  ['en-GB', 'en'],
  ['de-DE', 'nl'],
];

for (const [locale, language] of preferences) {
  test.describe(`for a browser that prefers ${locale}`, () => {
    test.use({ locale });

    test(`the sign-in screen is in ${language === 'nl' ? 'Dutch' : 'English'}`, async ({
      page,
    }) => {
      await page.goto('/');

      await expectSignInScreenIn(page, language);
    });
  });
}

const switches: readonly [string, Language, Language][] = [
  ['nl-NL', 'nl', 'en'],
  ['en-GB', 'en', 'nl'],
];

for (const [locale, from, to] of switches) {
  test.describe(`for a browser that prefers ${locale}`, () => {
    test.use({ locale });

    test('after the switch the sign-in screen is in the other language, also after a reload', async ({
      page,
    }) => {
      await page.goto('/sign-in');
      await expectSignInScreenIn(page, from);

      await page.getByRole('button', { name: textIn(from, 'language.switch') }).click();
      await expectSignInScreenIn(page, to);

      await page.reload();
      await expectSignInScreenIn(page, to);
    });
  });
}

for (const language of ['nl', 'en'] as const) {
  test.describe(`in ${language === 'nl' ? 'Dutch' : 'English'}`, () => {
    test.use({ locale: language === 'nl' ? 'nl-NL' : 'en-GB' });

    test('no visible text on the sign-in screen equals a translation key', async ({ page }) => {
      await page.goto('/sign-in');
      await expectSignInScreenIn(page, language);

      await expectNoTranslationKey(page);
    });

    test('no visible text on the message that a setup link was sent equals a translation key', async ({
      page,
    }) => {
      const practitioner = await makePerson('practitioner without a second step', language);
      await page.goto('/sign-in');

      await signIn(page, practitioner, language);
      await expect(page.getByRole('status')).toHaveText(textIn(language, 'signIn.setupLinkSent'));

      await expectNoTranslationKey(page);
    });

    test('no visible text on the second screen and the signed-in page equals a translation key', async ({
      page,
    }) => {
      const practitioner = await makePerson('practitioner', language);
      await page.goto('/sign-in');
      await signIn(page, practitioner, language);

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'secondStep.heading'),
      );
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expectNoTranslationKey(page);

      await giveCode(page, language);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'home.greeting', { name: practitioner.name }),
      );
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expectNoTranslationKey(page);
    });

    test('no visible text on the not-found page equals a translation key', async ({ page }) => {
      await page.goto('/no-such-page');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'notFound.heading'),
      );

      await expectNoTranslationKey(page);
    });
  });
}
