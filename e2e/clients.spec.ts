import { randomUUID } from 'node:crypto';
import type { Language } from '@herstelcoach/shared';
import type { Locator, Page } from '@playwright/test';
import {
  createClient,
  expect,
  expectNoTranslationKey,
  giveCode,
  makePractice,
  newestEmailTo,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

/** Signs `practitioner` in through both steps, in `language`, and waits for their client list. */
async function signInToClientList(
  page: Page,
  practitioner: { email: string },
  language: Language,
): Promise<void> {
  await page.goto('/sign-in');
  await signIn(page, practitioner, language);
  await giveCode(page, language);
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'clients.heading'),
  );
}

/** The row of the team member called `name` on a client's summary. */
function memberRow(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** The names of the team's members on a client's summary, in order. */
function memberNames(page: Page): Locator {
  return page.getByRole('main').getByRole('listitem').locator('strong');
}

const newAddress = () => `client-${randomUUID()}@example.test`;

for (const language of ['nl', 'en'] as const) {
  test.describe(`in ${language === 'nl' ? 'Dutch' : 'English'}`, () => {
    test.use({ locale: language === 'nl' ? 'nl-NL' : 'en-GB' });

    test('a practitioner creates a client, adds a colleague to the team and removes them, and the removed colleague is refused the client', async ({
      page,
      pageWatch,
    }) => {
      const { practitioner, colleagues } = await makePractice(language, {
        practitioner: 'Sam Proef',
        colleagues: ['Kees Kracht'],
      });
      const [kees] = colleagues;
      if (kees === undefined) {
        throw new Error('The practice has no colleague.');
      }
      await signInToClientList(page, practitioner, language);
      const client = { name: 'Chris Cliënt', email: newAddress(), language };

      const summary = await createClient(page, client, language);
      await expectNoTranslationKey(page);
      const email = await newestEmailTo(client.email);
      expect(email.template).toBe('invitation');
      const main = page.getByRole('main');
      await expect(
        main.getByText(
          textIn(language, 'clientSummary.state', {
            state: textIn(language, 'accountStates.invited'),
          }),
        ),
      ).toBeVisible();
      // The creator is the team's one member, the last active one: their leaving is not offered.
      await expect(memberNames(page)).toHaveText([practitioner.name]);
      await expect(memberRow(page, practitioner.name).getByRole('button')).toHaveCount(0);

      await main.getByRole('button', { name: textIn(language, 'teamPanel.add') }).click();
      const adding = main.getByRole('form', { name: textIn(language, 'addMember.heading') });
      await adding.getByRole('radio', { name: new RegExp(`^${kees.name} `) }).check();
      await expectNoTranslationKey(page);
      await adding.getByRole('button', { name: textIn(language, 'addMember.submit') }).click();
      // The server lists the team by name.
      await expect(memberNames(page)).toHaveText([kees.name, practitioner.name]);
      await expect(adding).toHaveCount(0);

      await memberRow(page, kees.name)
        .getByRole('button', { name: textIn(language, 'teamPanel.remove') })
        .click();
      await expect(memberNames(page)).toHaveText([practitioner.name]);
      await expect(main.getByRole('alert')).toHaveCount(0);

      await page
        .getByRole('banner')
        .getByRole('button', { name: textIn(language, 'signedIn.signOut') })
        .click();
      await expect(page).toHaveURL('/sign-in');
      await signInToClientList(page, kees, language);
      await expect(main.getByText(textIn(language, 'clients.empty'))).toBeVisible();

      pageWatch.expectConsoleError(/the server responded with a status of 404/, `/api${summary}`);
      await page.goto(summary);
      await expect(main.getByRole('alert')).toHaveText(textIn(language, 'errors.not_found'));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'clientSummary.heading'),
      );
      await expect(main.getByText(client.name)).toHaveCount(0);
      await expect(main.getByRole('list')).toHaveCount(0);
      await expect(main.getByRole('button')).toHaveCount(0);
      await expectNoTranslationKey(page);
    });

    test('a failing save keeps what was typed: a new client’s address, and the correction of an invitation’s address, that has an account already', async ({
      page,
      pageWatch,
    }) => {
      pageWatch.expectConsoleError(/the server responded with a status of 409/, '/api/clients');
      const { practitioner, colleagues } = await makePractice(language, {
        colleagues: ['Kees Kracht'],
      });
      const taken = colleagues[0]?.email ?? '';
      await signInToClientList(page, practitioner, language);
      const main = page.getByRole('main');

      await main.getByRole('button', { name: textIn(language, 'clients.create') }).click();
      const form = main.getByRole('form', { name: textIn(language, 'createClient.heading') });
      const name = form.getByLabel(textIn(language, 'createClient.name'), { exact: true });
      const address = form.getByLabel(textIn(language, 'createClient.email'), { exact: true });
      const other: Language = language === 'nl' ? 'en' : 'nl';
      const choice = form.getByRole('radio', { name: textIn(language, `languages.${other}`) });
      await name.fill('Chris Cliënt');
      await address.fill(taken);
      await choice.check();
      await expectNoTranslationKey(page);
      await form.getByRole('button', { name: textIn(language, 'createClient.submit') }).click();

      await expect(form.getByRole('alert')).toHaveText(
        textIn(language, 'errors.email_unavailable'),
      );
      await expect(name).toHaveValue('Chris Cliënt');
      await expect(address).toHaveValue(taken);
      await expect(choice).toBeChecked();
      await expect(page).toHaveURL('/clients');
      await form.getByRole('button', { name: textIn(language, 'createClient.cancel') }).click();

      const summary = await createClient(
        page,
        { name: 'Chris Cliënt', email: newAddress(), language },
        language,
      );
      pageWatch.expectConsoleError(
        /the server responded with a status of 409/,
        `/api${summary}/invitation`,
      );
      const invitation = main.getByRole('form', {
        name: textIn(language, 'clientSummary.invitation'),
      });
      const corrected = invitation.getByLabel(textIn(language, 'clientSummary.correctedEmail'), {
        exact: true,
      });
      await corrected.fill(taken);
      await invitation
        .getByRole('button', { name: textIn(language, 'clientSummary.correct') })
        .click();

      await expect(main.getByRole('alert')).toHaveText(
        textIn(language, 'errors.email_unavailable'),
      );
      await expect(corrected).toHaveValue(taken);
      await expectNoTranslationKey(page);
    });
  });
}
