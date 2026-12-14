import { randomUUID } from 'node:crypto';
import { makePasswordReset } from '@herstelcoach/api/test-support/factories.ts';
import {
  COMMON_PASSWORD,
  expect,
  expectNoTranslationKey,
  makePerson,
  newestEmailTo,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

// Each test makes an organisation and a client of its own, in the language of the browser of its
// project. The reset link a person follows is the one from the email the server sent; a factory
// makes one only for a link that must already be used.

const oneHour = 60 * 60 * 1000;
const NEW_PASSWORD = 'een nieuw wachtwoord na het vergeten';

test.describe('a forgotten password', () => {
  test('a client asks for a link from the sign-in screen, follows it from the email, is refused a common password, sets a new one and signs in with it', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/links/password-reset/complete',
    );
    const client = await makePerson('client', language);
    await page.goto('/sign-in');

    await page.getByRole('link', { name: text('signIn.forgotPassword') }).click();
    await expect(page).toHaveURL('/forgot-password');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      text('forgotPassword.heading'),
    );
    await expectNoTranslationKey(page);
    await page.getByLabel(text('forgotPassword.email'), { exact: true }).fill(client.email);
    await page.getByRole('button', { name: text('forgotPassword.submit') }).click();
    await expect(page.getByRole('status')).toHaveText(text('forgotPassword.sent'));
    await expectNoTranslationKey(page);

    const email = await newestEmailTo(client.email);
    expect(email.template).toBe('password-reset');
    expect(email.language).toBe(language);
    await page.goto(email.link);
    await expect(page).toHaveURL('/reset-password');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('resetPassword.heading'));
    await expectNoTranslationKey(page);

    const password = page.getByLabel(text('resetPassword.password'), { exact: true });
    await password.fill(COMMON_PASSWORD);
    await page.getByRole('button', { name: text('resetPassword.submit') }).click();
    await expect(page.getByRole('alert')).toHaveText(text('errors.password_too_common'));
    await expect(password).toHaveValue(COMMON_PASSWORD);
    await expect(page).toHaveURL('/reset-password');

    await password.fill(NEW_PASSWORD);
    await page.getByRole('button', { name: text('resetPassword.submit') }).click();
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('status')).toHaveText(text('signIn.passwordReset'));
    await expectNoTranslationKey(page);

    await signIn(page, client, language, NEW_PASSWORD);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(language, 'home.greeting', { name: client.name }),
    );
    // The client home screen; nobody is on this client's team.
    await expect(page.getByRole('main').getByText(textIn(language, 'home.noTeam'))).toBeVisible();
  });

  test('an address without an account is shown the same message', async ({ page, text }) => {
    await page.goto('/forgot-password');

    await page
      .getByLabel(text('forgotPassword.email'), { exact: true })
      .fill(`nobody-${randomUUID()}@example.test`);
    await page.getByRole('button', { name: text('forgotPassword.submit') }).click();

    await expect(page.getByRole('status')).toHaveText(text('forgotPassword.sent'));
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('an address the server refuses shows the text for it and keeps what was typed', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/password-resets',
    );
    // Longer than any stored address can be.
    const typed = `${'a'.repeat(250)}@example.test`;
    await page.goto('/forgot-password');
    const address = page.getByLabel(text('forgotPassword.email'), { exact: true });

    await address.fill(typed);
    await page.getByRole('button', { name: text('forgotPassword.submit') }).click();

    await expect(page.getByRole('alert')).toHaveText(text('errors.invalid_input'));
    await expect(page.getByRole('status')).toHaveCount(0);
    await expect(address).toHaveValue(typed);
  });

  test('a used reset link shows the text for an invalid link once the button is pressed, and the ways on', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/links/password-reset/complete',
    );
    const client = await makePerson('client', language);
    const now = new Date();
    const { token } = await makePasswordReset(client, {
      createdAt: now,
      expiresAt: new Date(now.getTime() + oneHour),
      usedAt: now,
    });

    await page.goto(`/reset-password#${token}`);
    await expect(page).toHaveURL('/reset-password');
    await page.getByLabel(text('resetPassword.password'), { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole('button', { name: text('resetPassword.submit') }).click();

    await expect(page.getByRole('alert')).toHaveText(text('errors.link_invalid'));
    await expect(page.getByRole('button', { name: text('resetPassword.submit') })).toHaveCount(0);
    await expect(page.getByRole('link', { name: text('links.toSignIn') })).toBeVisible();
    await expectNoTranslationKey(page);
    await page.getByRole('link', { name: text('resetPassword.newLink') }).click();
    await expect(page).toHaveURL('/forgot-password');
  });
});
