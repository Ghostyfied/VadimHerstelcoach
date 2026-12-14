import { randomUUID } from 'node:crypto';
import {
  createClient,
  expect,
  expectNoTranslationKey,
  giveCode,
  makePerson,
  newestEmailTo,
  PASSWORD,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

for (const language of ['nl', 'en'] as const) {
  test.describe(`in ${language === 'nl' ? 'Dutch' : 'English'}`, () => {
    test.use({ locale: language === 'nl' ? 'nl-NL' : 'en-GB' });

    test('a client accepts the invitation the server sent, lands on the client home screen showing their team, and signs out', async ({
      page,
    }) => {
      const practitioner = await makePerson('practitioner', language);
      await page.goto('/sign-in');
      await signIn(page, practitioner, language);
      await giveCode(page, language);
      await expect(page).toHaveURL('/clients');
      const client = {
        name: 'Chris Cliënt',
        email: `client-${randomUUID()}@example.test`,
        language,
      };

      await createClient(page, client, language);
      await page
        .getByRole('banner')
        .getByRole('button', { name: textIn(language, 'signedIn.signOut') })
        .click();
      await expect(page).toHaveURL('/sign-in');

      const email = await newestEmailTo(client.email);
      expect(email.template).toBe('invitation');
      await page.goto(email.link);
      await expect(page).toHaveURL('/invitation');
      await expect(
        page.getByText(textIn(language, 'invitation.greeting', { name: client.name })),
      ).toBeVisible();
      await page
        .getByLabel(textIn(language, 'invitation.password'), { exact: true })
        .fill(PASSWORD);
      await page.getByRole('button', { name: textIn(language, 'invitation.submit') }).click();

      await expect(page).toHaveURL('/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'home.greeting', { name: client.name }),
      );
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 2 })).toHaveText(
        textIn(language, 'home.team'),
      );
      // The practitioner who created the client is the team's one member, active.
      const member = main.getByRole('listitem');
      await expect(member).toHaveCount(1);
      await expect(member.getByText(practitioner.name, { exact: true })).toBeVisible();
      await expect(
        member.getByText(textIn(language, `roleLabels.${practitioner.roleLabel}`)),
      ).toBeVisible();
      await expect(member.getByText(textIn(language, 'home.inactive'))).toHaveCount(0);
      await expect(main.getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expectNoTranslationKey(page);

      await page
        .getByRole('banner')
        .getByRole('button', { name: textIn(language, 'signedIn.signOut') })
        .click();
      await expect(page).toHaveURL('/sign-in');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'signIn.heading'),
      );
      await page.goto('/');
      await expect(page).toHaveURL('/sign-in');
    });
  });
}
