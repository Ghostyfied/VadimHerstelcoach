import { localDay, type Weekday } from '@herstelcoach/api/src/training/today.rules.ts';
import { makeExercise } from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { BrowserContext, Cookie, Page } from '@playwright/test';
import {
  expect,
  expectNoTranslationKey,
  giveCode,
  makePractice,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

const WORKOUT = 'Training A';
const BLOCK = 'Kracht';
const EXERCISE = 'Kniebuiging met band';

/** What a line of `sets` × `amount` repetitions reads on the training screen, in `language`. */
function prescribed(language: Language, sets: number, amount: number): string {
  return textIn(language, 'training.prescription.repetitions', {
    sets: String(sets),
    amount: String(amount),
  });
}

/**
 * Hands the browser the cookies of a person signed in earlier, in place of whoever is signed in
 * now: the practitioner and the client each keep their own session, as on two devices. A second
 * sign-in of the practitioner would need a new authenticator code, which the server refuses within
 * the 30 seconds of the one already used.
 */
async function switchTo(context: BrowserContext, cookies: Cookie[]): Promise<void> {
  await context.clearCookies();
  await context.addCookies(cookies);
}

/**
 * The exercise's row on the training screen, open, with the prescription `sets` × `amount` beside
 * its name and its sets filled with it.
 */
async function expectTraining(
  page: Page,
  language: Language,
  { sets, amount }: { sets: number; amount: number },
): Promise<void> {
  const main = page.getByRole('main');
  await expect(page).toHaveURL(/^[^#?]*\/training\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(WORKOUT);
  await expect(main.getByRole('heading', { level: 2, name: BLOCK })).toBeVisible();
  const row = main.getByRole('button', { name: EXERCISE });
  await expect(row).toContainText(prescribed(language, sets, amount));
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  for (let number = 1; number <= sets; number += 1) {
    await expect(
      main.getByRole('textbox', {
        name: textIn(language, 'training.fields.repetitions', { number: String(number) }),
      }),
    ).toHaveValue(String(amount));
  }
}

test('a practitioner saves a schema through "Schema" with a workout on today’s weekday; the client starts it from today in one tap, saves it, and finds it in their trainings; a changed schema reaches the client’s next training', async ({
  page,
  context,
  pageWatch,
  language,
  text,
}) => {
  const { organisation, practitioner, client } = await makePractice(language, {
    practitioner: 'Pim Fysio',
    client: 'Chris Cliënt',
  });
  if (client === undefined) {
    throw new Error('The practice has no client.');
  }
  await makeExercise(practitioner, { name: EXERCISE });
  const main = page.getByRole('main');
  const editorHeading = textIn(language, 'schemaEditor.headingOf', { name: client.name });
  const saveSchema = main.getByRole('button', { name: text('schemaEditor.save'), exact: true });
  const todayCard = main.getByRole('region', { name: WORKOUT });
  // Today as the server reckons it, in the organisation's time zone; the day after it too, so the
  // workout is still today's should midnight pass there while the test runs.
  const today = localDay(new Date(), organisation.timeZone).weekday;
  const trainingDays: Weekday[] = [today, ((today % 7) + 1) as Weekday];

  await page.goto('/sign-in');
  await signIn(page, practitioner, language);
  await giveCode(page, language);
  await expect(page).toHaveURL('/clients');
  await main.getByRole('link', { name: client.name }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(client.name);
  await main.getByRole('link', { name: text('clientSummary.schema') }).click();

  await expect(page).toHaveURL(`/clients/${client.id}/schema`);
  const editor = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(editorHeading);
  await expect(main.getByText(text('schemaEditor.noSchema'))).toBeVisible();
  await main.getByRole('button', { name: text('schemaEditor.addWorkout') }).click();
  await main.getByRole('textbox', { name: text('schemaEditor.workoutName') }).fill(WORKOUT);
  const workout = main.getByRole('region', { name: WORKOUT });
  for (const day of trainingDays) {
    const toggle = workout.getByRole('button', {
      name: text(`schemaEditor.weekdayNames.${day}`),
      exact: true,
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  }
  await workout.getByRole('button', { name: text('schemaEditor.addBlock') }).click();
  await workout.getByRole('textbox', { name: text('schemaEditor.blockName') }).fill(BLOCK);
  const block = workout.getByRole('region', { name: BLOCK });
  await block.getByRole('button', { name: text('schemaEditor.addExercise') }).click();
  const picker = page.getByRole('dialog', {
    name: textIn(language, 'schemaEditor.picker.heading', { block: BLOCK }),
  });
  await picker
    .getByRole('button', { name: textIn(language, 'schemaEditor.picker.add', { name: EXERCISE }) })
    .click();
  await expect(picker).toHaveCount(0);
  const amount = block.getByRole('textbox', {
    name: textIn(language, 'schemaEditor.fields.repetitions', { name: EXERCISE }),
  });
  await expect(
    block.getByRole('textbox', {
      name: textIn(language, 'schemaEditor.fields.sets', { name: EXERCISE }),
    }),
  ).toHaveValue('3');
  await expect(amount).toHaveValue('10');
  await expectNoTranslationKey(page);
  await saveSchema.click();
  // Saved, the editor opens the version it saved, which the draft no longer differs from.
  await expect(main.getByText(text('schemaEditor.unchanged'))).toBeVisible();
  await expect(saveSchema).toBeDisabled();
  const practitionerSession = await context.cookies();

  // The client opens the app on a device of their own and signs in.
  await context.clearCookies();
  await page.goto('/');
  await expect(page).toHaveURL('/sign-in');
  await signIn(page, client, language);
  // Today's workout is on the screen the app opens to; one tap starts it.
  await expect(page).toHaveURL('/');
  await expect(todayCard.getByText(text('today.todaysWorkout'))).toBeVisible();
  await expect(todayCard).toContainText(textIn(language, 'today.exercises_one', { count: '1' }));
  await todayCard.getByRole('link', { name: text('today.start') }).click();
  await expectTraining(page, language, { sets: 3, amount: 10 });
  await expectNoTranslationKey(page);
  await main.getByRole('button', { name: text('training.save') }).click();

  await expect(page).toHaveURL('/');
  await expect(todayCard.getByRole('link', { name: text('today.logAgain') })).toBeVisible();
  await expect(todayCard.getByRole('link', { name: text('today.start') })).toHaveCount(0);
  await main.getByRole('link', { name: text('today.myTrainings') }).click();
  await expect(page).toHaveURL('/trainings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('trainings.heading'));
  const trainings = main.getByRole('listitem');
  await expect(trainings).toHaveCount(1);
  await expect(trainings).toContainText(WORKOUT);
  const clientSession = await context.cookies();

  // The practitioner, still signed in on their own device, changes the amount and saves again.
  await switchTo(context, practitionerSession);
  await page.goto(editor);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(editorHeading);
  await expect(amount).toHaveValue('10');
  await amount.fill('12');
  await expect(saveSchema).toBeEnabled();
  await saveSchema.click();
  await expect(main.getByText(text('schemaEditor.unchanged'))).toBeVisible();
  await expect(amount).toHaveValue('12');

  // The client's next training of the workout follows the newest schema.
  await switchTo(context, clientSession);
  await page.goto('/');
  await todayCard.getByRole('link', { name: text('today.logAgain') }).click();
  await expectTraining(page, language, { sets: 3, amount: 12 });
  expect(pageWatch.problems()).toEqual([]);
});
