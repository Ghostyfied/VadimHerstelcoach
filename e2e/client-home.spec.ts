import { randomUUID } from 'node:crypto';
import type { Language } from '@herstelcoach/shared';
import type { Page } from '@playwright/test';
import {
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

// No screen creates a client yet, so the practitioner creates one through the route the web app
// will use, from the signed-in page: the request is the browser's own, with the session's cookie.

/** Creates a client through `POST /api/clients` as the signed-in practitioner; the server answers. */
async function createClient(
  page: Page,
  client: { name: string; email: string; language: Language },
): Promise<{ status: number; body: unknown }> {
  return page.evaluate(async (body) => {
    const response = await fetch('/api/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }, client);
}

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

      const created = await createClient(page, client);
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ emailSent: true });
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
