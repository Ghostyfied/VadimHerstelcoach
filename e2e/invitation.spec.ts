import type { Account } from '@herstelcoach/api/test-support/factories.ts';
import {
  makeAccount,
  makeInvitation,
  makeOrganisation,
} from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import {
  COMMON_PASSWORD,
  expect,
  expectNoTranslationKey,
  expectTenRecoveryCodes,
  PASSWORD,
  setUpSecondStep,
  test,
  textIn,
} from './fixtures.ts';

// Each test makes an organisation and an invited account of its own, in the language of the
// browser of its project, with an invitation the factories make: the first run already follows an
// invitation from the email the server sent.

const sevenDays = 7 * 24 * 60 * 60 * 1000;

/** A new invited account of `role` and its invitation's token, unused unless `used` is given. */
async function invited(
  role: 'client' | 'practitioner',
  language: Language,
  { used }: { used?: Date } = {},
): Promise<{ account: Account; token: string }> {
  const organisation = await makeOrganisation({ name: 'Praktijk Browsertest' });
  const account = await makeAccount(organisation, { role, language, state: 'invited' });
  const { token } = await makeInvitation(account, {
    expiresAt: new Date(Date.now() + sevenDays),
    usedAt: used ?? null,
  });
  return { account, token };
}

test.describe('an invitation', () => {
  test('an invited practitioner sets a password and the second step, sees ten recovery codes once and reaches their client list', async ({
    page,
    language,
    text,
  }) => {
    const { account, token } = await invited('practitioner', language);

    await page.goto(`/invitation#${token}`);
    await expect(page).toHaveURL('/invitation');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('invitation.heading'));
    await expect(
      page.getByText(textIn(language, 'invitation.greeting', { name: account.name })),
    ).toBeVisible();
    await expect(
      page.getByText(
        textIn(language, 'invitation.language', { language: text(`languages.${language}`) }),
      ),
    ).toBeVisible();
    await expectNoTranslationKey(page);

    await page.getByLabel(text('invitation.password'), { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: text('invitation.submit') }).click();
    await expect(page).toHaveURL('/setup');
    await expect(page.getByRole('img', { name: text('setup.scanLabel') })).toBeVisible();
    await expect(page.getByRole('figure', { name: text('setup.key') })).toBeVisible();
    await expectNoTranslationKey(page);

    const codes = await setUpSecondStep(page, language);
    expectTenRecoveryCodes(codes);
    await expectNoTranslationKey(page);

    await page.getByRole('button', { name: text('setup.saved') }).click();
    await expect(page).toHaveURL('/clients');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
    await expect(page.getByRole('banner').getByText(account.name)).toBeVisible();
    await expectNoTranslationKey(page);

    await page.goto('/setup');
    await expect(page).toHaveURL('/clients');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
    await expect(page.getByText(codes[0] ?? '')).toHaveCount(0);
  });

  test('an invited client refused a common password keeps what was typed, and with another is signed in', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/links/invitation/accept',
    );
    const { account, token } = await invited('client', language);
    await page.goto(`/invitation#${token}`);
    const password = page.getByLabel(text('invitation.password'), { exact: true });

    await password.fill(COMMON_PASSWORD);
    await page.getByRole('button', { name: text('invitation.submit') }).click();
    await expect(page.getByRole('alert')).toHaveText(text('errors.password_too_common'));
    await expect(password).toHaveValue(COMMON_PASSWORD);
    await expect(page).toHaveURL('/invitation');

    await password.fill(PASSWORD);
    await page.getByRole('button', { name: text('invitation.submit') }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(language, 'home.greeting', { name: account.name }),
    );
    // The client home screen; nobody is on this client's team.
    await expect(page.getByRole('main').getByText(textIn(language, 'home.noTeam'))).toBeVisible();
  });

  test('a used invitation shows the text for an invalid link and the way to sign in', async ({
    page,
    pageWatch,
    text,
    language,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/links/invitation/inspect',
    );
    const { token } = await invited('practitioner', language, { used: new Date() });

    await page.goto(`/invitation#${token}`);

    await expect(page.getByRole('alert')).toHaveText(text('errors.link_invalid'));
    await expect(page.getByLabel(text('invitation.password'), { exact: true })).toHaveCount(0);
    await expectNoTranslationKey(page);
    await page.getByRole('link', { name: text('links.toSignIn') }).click();
    await expect(page).toHaveURL('/sign-in');
  });

  test('after a reload the address holds no token, and the page says to open the link again', async ({
    page,
    language,
    text,
  }) => {
    const { token } = await invited('client', language);
    await page.goto(`/invitation#${token}`);
    await expect(page.getByLabel(text('invitation.password'), { exact: true })).toBeVisible();

    await page.reload();

    await expect(page).toHaveURL('/invitation');
    await expect(page.getByText(text('links.missing'))).toBeVisible();
    await expectNoTranslationKey(page);
  });
});
