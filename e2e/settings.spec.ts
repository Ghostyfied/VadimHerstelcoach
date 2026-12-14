import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Account } from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { Page } from '@playwright/test';
import {
  COMMON_PASSWORD,
  expect,
  expectNoTranslationKey,
  FAILED_REQUEST_LINE,
  makePerson,
  PASSWORD,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

// Each test makes an organisation and a client of its own, in the language of the browser of its
// project, and signs in through the sign-in screen.

const NEW_PASSWORD = 'een nieuw wachtwoord uit de instellingen';

// Every address a person reaches only with a session. `apps/web/src/router.test.tsx` reads the
// same file and fails when the route table has a page under a guard that is not in it.
const protectedAddresses: string[] = JSON.parse(
  readFileSync(join(import.meta.dirname, 'protected-addresses.json'), 'utf8'),
);

/** A new client, signed in, on the settings screen, which is reached from the top bar. */
async function onSettings(page: Page, language: Language): Promise<Account> {
  const client = await makePerson('client', language);
  await page.goto('/sign-in');
  await signIn(page, client, language);
  await expect(page).toHaveURL('/');
  await page
    .getByRole('banner')
    .getByRole('link', { name: textIn(language, 'signedIn.settings') })
    .click();
  await expect(page).toHaveURL('/settings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'settings.heading'),
  );
  return client;
}

test.describe('the settings', () => {
  test('a client changes the language of their account: the screen, the next page and a reload follow it, and the sign-in screen after sign-out is the browser’s again', async ({
    page,
    language,
  }) => {
    const other: Language = language === 'nl' ? 'en' : 'nl';
    const client = await onSettings(page, language);
    await expectNoTranslationKey(page);
    const form = page.getByRole('form', { name: textIn(language, 'settings.language') });

    await form.getByRole('radio', { name: textIn(language, `languages.${other}`) }).check();
    await form.getByRole('button', { name: textIn(language, 'settings.languageSubmit') }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(other, 'settings.heading'),
    );
    await expect(page.getByRole('status')).toHaveText(textIn(other, 'settings.languageSaved'));
    await expect(page.locator('html')).toHaveAttribute('lang', other);
    await expectNoTranslationKey(page);

    await page.getByRole('link', { name: textIn(other, 'settings.toHome') }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(other, 'home.greeting', { name: client.name }),
    );
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(other, 'home.greeting', { name: client.name }),
    );
    await expect(page.getByRole('main').getByText(textIn(other, 'home.noTeam'))).toBeVisible();

    await page.getByRole('button', { name: textIn(other, 'signedIn.signOut') }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(language, 'signIn.heading'),
    );
  });

  test('the language form keeps the chosen language when saving fails', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(FAILED_REQUEST_LINE, '/api/me/language');
    const other: Language = language === 'nl' ? 'en' : 'nl';
    await onSettings(page, language);
    await page.route('**/api/me/language', (route) => route.abort());
    const form = page.getByRole('form', { name: text('settings.language') });
    const choice = form.getByRole('radio', { name: text(`languages.${other}`) });

    await choice.check();
    await form.getByRole('button', { name: text('settings.languageSubmit') }).click();

    await expect(form.getByRole('alert')).toHaveText(text('errors.unreachable'));
    await expect(choice).toBeChecked();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('settings.heading'));
  });

  test('a client changes their password: refused for a wrong current one and a common new one, keeping what was typed, then changed, and signs in with the new one', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(/the server responded with a status of 400/, '/api/me/password');
    const client = await onSettings(page, language);
    const form = page.getByRole('form', { name: text('settings.password') });
    const current = form.getByLabel(text('settings.currentPassword'), { exact: true });
    const next = form.getByLabel(text('settings.newPassword'), { exact: true });
    const save = form.getByRole('button', { name: text('settings.passwordSubmit') });

    await current.fill(`${PASSWORD} maar fout`);
    await next.fill(NEW_PASSWORD);
    await save.click();
    await expect(form.getByRole('alert')).toHaveText(text('errors.current_password_wrong'));
    await expect(current).toHaveValue(`${PASSWORD} maar fout`);
    await expect(next).toHaveValue(NEW_PASSWORD);

    await current.fill(PASSWORD);
    await next.fill(COMMON_PASSWORD);
    await save.click();
    await expect(form.getByRole('alert')).toHaveText(text('errors.password_too_common'));
    await expect(current).toHaveValue(PASSWORD);
    await expect(next).toHaveValue(COMMON_PASSWORD);

    await next.fill(NEW_PASSWORD);
    await save.click();
    await expect(form.getByRole('status')).toHaveText(text('settings.passwordChanged'));
    await expect(current).toHaveValue('');
    await expect(next).toHaveValue('');
    await expect(page).toHaveURL('/settings');
    await expectNoTranslationKey(page);

    await page.getByRole('button', { name: text('signedIn.signOut') }).click();
    await expect(page).toHaveURL('/sign-in');
    await signIn(page, client, language, NEW_PASSWORD);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(language, 'home.greeting', { name: client.name }),
    );
    // The client home screen; nobody is on this client's team.
    await expect(page.getByRole('main').getByText(textIn(language, 'home.noTeam'))).toBeVisible();
  });
});

test.describe('a person who is not signed in', () => {
  for (const address of protectedAddresses) {
    test(`is sent from ${address} to the sign-in screen`, async ({ page, text }) => {
      await page.goto(address);

      await expect(page).toHaveURL('/sign-in');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
    });
  }
});
