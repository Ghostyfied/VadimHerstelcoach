import { randomUUID } from 'node:crypto';
import {
  makeExercise,
  makeSchemaVersion,
  makeTrajectory,
  schemaDocumentWith,
} from '@herstelcoach/api/test-support/factories.ts';
import type { SchemaDocument } from '@herstelcoach/shared';
import {
  createClient,
  expect,
  expectNoTranslationKey,
  giveCode,
  makePerson,
  makePractice,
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
      // A new client has no trajectory yet: the today screen says so, above the team.
      await expect(main.getByText(textIn(language, 'today.noTrajectory'))).toBeVisible();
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

    test('a client with a schema sees today’s workout to start, what changed with "got it", every workout to log, and their trainings', async ({
      page,
    }) => {
      const { practitioner, client } = await makePractice(language, {
        practitioner: 'Pim Fysio',
        client: 'Chris Cliënt',
      });
      if (client === undefined) {
        throw new Error('The practice has no client.');
      }
      const [workout] = schemaDocumentWith(await makeExercise(practitioner)).workouts;
      if (workout === undefined) {
        throw new Error('The schema document has no workout.');
      }
      // Every day of the week, so the workout is today's whatever day the test runs on.
      const document: SchemaDocument = {
        workouts: [{ ...workout, name: 'Training A', weekdays: [1, 2, 3, 4, 5, 6, 7] }],
      };
      await makeSchemaVersion(client, practitioner, { document });
      // A client logs only while their trajectory runs: this one has run since 5 January 2026.
      await makeTrajectory(client, practitioner);

      await page.goto('/sign-in');
      await signIn(page, client, language);
      await expect(page).toHaveURL('/');

      const main = page.getByRole('main');
      const card = main.getByRole('region', { name: 'Training A' });
      await expect(card.getByText(textIn(language, 'today.todaysWorkout'))).toBeVisible();
      await expect(
        card.getByRole('link', { name: textIn(language, 'today.start') }),
      ).toHaveAttribute('href', `/training/${workout.key}`);
      // The running trajectory's week, with its bar, below today's workout.
      await expect(main.getByRole('progressbar')).toBeVisible();
      const updates = main.getByRole('list', { name: textIn(language, 'today.updates') });
      await expect(updates.getByRole('listitem')).toHaveCount(1);
      await expect(updates.getByRole('listitem')).toContainText(practitioner.name);
      await expect(main.getByRole('heading', { level: 2 }).last()).toHaveText(
        textIn(language, 'home.team'),
      );
      await expectNoTranslationKey(page);

      await main.getByRole('button', { name: textIn(language, 'today.gotIt') }).click();

      await expect(updates).toHaveCount(0);
      await page.reload();
      await expect(main.getByRole('region', { name: 'Training A' })).toBeVisible();
      await expect(updates).toHaveCount(0);

      const logAnother = textIn(language, 'today.logAnother');
      await main.getByRole('button', { name: logAnother }).click();
      await expect(main.getByRole('list', { name: logAnother }).getByRole('link')).toHaveAttribute(
        'href',
        `/training/${workout.key}`,
      );
      await expect(
        main.getByRole('link', { name: textIn(language, 'today.myTrainings') }),
      ).toHaveAttribute('href', '/trainings');
    });
  });
}
