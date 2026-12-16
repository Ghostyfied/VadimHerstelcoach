import { makeSecondStepLink } from '@herstelcoach/api/test-support/factories.ts';
import {
  expect,
  expectNoTranslationKey,
  expectTenRecoveryCodes,
  makePerson,
  newestEmailTo,
  setUpSecondStep,
  signIn,
  test,
} from './fixtures.ts';

// Each test makes an organisation and a practitioner without a second step of its own, in the
// language of the browser of its project.

const oneHour = 60 * 60 * 1000;

test.describe('a second-step setup link', () => {
  test('a practitioner without a second step signs in, opens the setup link from the email and sets up the second step', async ({
    page,
    language,
    text,
  }) => {
    const practitioner = await makePerson('practitioner without a second step', language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await expect(page.getByRole('status')).toHaveText(text('signIn.setupLinkSent'));

    const email = await newestEmailTo(practitioner.email);
    expect(email.template).toBe('second-step-setup');
    await page.goto(email.link);
    await expect(page).toHaveURL('/setup-link');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('setupLink.heading'));
    await expectNoTranslationKey(page);

    await page.getByRole('button', { name: text('setupLink.submit') }).click();
    await expect(page).toHaveURL('/setup');
    const codes = await setUpSecondStep(page, language);
    expectTenRecoveryCodes(codes);

    await page.getByRole('button', { name: text('setup.saved') }).click();
    await expect(page).toHaveURL('/clients');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
    await expect(page.getByRole('banner').getByText(practitioner.name)).toBeVisible();
  });

  test('a used setup link shows the text for an invalid link once the button is pressed', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/links/setup/open',
    );
    const practitioner = await makePerson('practitioner without a second step', language);
    const now = new Date();
    const { token } = await makeSecondStepLink(practitioner, {
      createdAt: now,
      expiresAt: new Date(now.getTime() + oneHour),
      usedAt: now,
    });

    await page.goto(`/setup-link#${token}`);
    await expect(page).toHaveURL('/setup-link');
    await page.getByRole('button', { name: text('setupLink.submit') }).click();

    await expect(page.getByRole('alert')).toHaveText(text('errors.link_invalid'));
    await expect(page.getByRole('button', { name: text('setupLink.submit') })).toHaveCount(0);
    await expect(page.getByRole('link', { name: text('links.toSignIn') })).toBeVisible();
    await expectNoTranslationKey(page);
  });

  test('on the setup screen, a code that is not accepted shows its text and keeps what was typed', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/auth/setup/confirm',
    );
    const practitioner = await makePerson('practitioner without a second step', language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await expect(page.getByRole('status')).toHaveText(text('signIn.setupLinkSent'));
    await page.goto((await newestEmailTo(practitioner.email)).link);
    await page.getByRole('button', { name: text('setupLink.submit') }).click();
    const code = page.getByLabel(text('setup.code'), { exact: true });

    await code.fill('geen code');
    await page.getByRole('button', { name: text('setup.submit') }).click();

    await expect(page.getByRole('alert')).toHaveText(text('errors.code_not_accepted'));
    await expect(page).toHaveURL('/setup');
    await expect(code).toHaveValue('geen code');
    await expect(page.getByRole('figure', { name: text('setup.key') })).toBeVisible();
  });

  test('on the setup screen, "cancel" signs out', async ({ page, language, text }) => {
    const practitioner = await makePerson('practitioner without a second step', language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await expect(page.getByRole('status')).toHaveText(text('signIn.setupLinkSent'));
    await page.goto((await newestEmailTo(practitioner.email)).link);
    await page.getByRole('button', { name: text('setupLink.submit') }).click();
    await expect(page.getByRole('figure', { name: text('setup.key') })).toBeVisible();

    await page.getByRole('button', { name: text('setup.cancel') }).click();

    await expect(page).toHaveURL('/sign-in');
    await page.goto('/setup');
    await expect(page).toHaveURL('/sign-in');
  });
});
