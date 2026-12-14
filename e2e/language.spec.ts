import type { Language } from '@herstelcoach/shared';
import type { Page } from '@playwright/test';
import {
  expect,
  expectNoTranslationKey,
  giveCode,
  makePerson,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

async function expectSignInScreenIn(page: Page, language: Language): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'signIn.heading'),
  );
  await expect(page.getByLabel(textIn(language, 'signIn.email'), { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await expect(page).toHaveTitle(textIn(language, 'app.title'));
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

    test('no visible text on the second screen and the client list equals a translation key', async ({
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
        textIn(language, 'clients.heading'),
      );
      await expect(
        page.getByRole('main').getByText(textIn(language, 'clients.empty')),
      ).toBeVisible();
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
