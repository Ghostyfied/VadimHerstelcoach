import { localDay, type Weekday } from '@herstelcoach/api/src/training/today.rules.ts';
import { makeExercise, makeTrajectory } from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { BrowserContext, Cookie, Locator, Page } from '@playwright/test';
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

/** The date it is now in `timeZone`, as the server reckons a day. */
function dateIn(timeZone: string): string {
  return localDay(new Date(), timeZone).date;
}

/** One tap on `target`: a touch on a touch screen, a click elsewhere. */
async function tap(target: Locator, hasTouch: boolean): Promise<void> {
  await (hasTouch ? target.tap() : target.click());
}

/** Either link on today's card to a training of its workout: "Log again" or "Start training". */
function nextTrainingLink(card: Locator, text: (key: string) => string): Locator {
  return card
    .getByRole('link', { name: text('today.logAgain') })
    .or(card.getByRole('link', { name: text('today.start') }));
}

/**
 * The link to the next training of the workout on today's card, once the card shows one, checked
 * against the day the training was logged on and the day the card was shown on: "Log again" on the
 * same day, "Start training" on a later one. Either day is null when midnight passed in the
 * organisation's time zone while it was reckoned; the server's day is then not known, and the link
 * the card shows is taken as it is.
 */
async function nextTraining(
  card: Locator,
  text: (key: string) => string,
  { loggedOn, shownOn }: { loggedOn: string | null; shownOn: string | null },
): Promise<Locator> {
  const logAgain = card.getByRole('link', { name: text('today.logAgain') });
  const start = card.getByRole('link', { name: text('today.start') });
  if (loggedOn === null || shownOn === null) {
    return nextTrainingLink(card, text);
  }
  const [shown, gone] = loggedOn === shownOn ? [logAgain, start] : [start, logAgain];
  await expect(shown).toBeVisible();
  await expect(gone).toHaveCount(0);
  return shown;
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
  hasTouch,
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
  // A client logs only while their trajectory runs: this one has run since 5 January 2026.
  await makeTrajectory(client, practitioner);
  await makeExercise(practitioner, { name: EXERCISE });
  const main = page.getByRole('main');
  const editorHeading = textIn(language, 'schemaEditor.headingOf', { name: client.name });
  const saveSchema = main.getByRole('button', { name: text('schemaEditor.save'), exact: true });
  const todayCard = main.getByRole('region', { name: WORKOUT });
  const zone = organisation.timeZone;
  // Today as the server reckons it, in the organisation's time zone; the day after it too, so the
  // workout keeps its card on today's screen should midnight pass there while the test runs.
  // Whether the card then offers "Log again" or "Start training" is `nextTraining`'s to check.
  const today = localDay(new Date(), zone).weekday;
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
  await expectNoTranslationKey(page);
  await tap(todayCard.getByRole('link', { name: text('today.start') }), hasTouch);
  await expectTraining(page, language, { sets: 3, amount: 10 });
  await expectNoTranslationKey(page);
  // The days the training may have been logged on, and the card shown on, are read around each.
  const savedFrom = dateIn(zone);
  await main.getByRole('button', { name: text('training.save') }).click();
  await expect(page).toHaveURL('/');
  const savedTo = dateIn(zone);
  await expect(nextTrainingLink(todayCard, text)).toBeVisible();
  const firstShownTo = dateIn(zone);
  const loggedOn = savedFrom === savedTo ? savedFrom : null;

  await nextTraining(todayCard, text, {
    loggedOn,
    shownOn: savedFrom === firstShownTo ? savedFrom : null,
  });
  await expectNoTranslationKey(page);
  // The list proves the save whatever day the card counts it on.
  await main.getByRole('link', { name: text('today.myTrainings') }).click();
  await expect(page).toHaveURL('/trainings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('trainings.heading'));
  const trainings = main.getByRole('listitem');
  await expect(trainings).toHaveCount(1);
  await expect(trainings).toContainText(WORKOUT);
  await expectNoTranslationKey(page);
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
  const openedFrom = dateIn(zone);
  await page.goto('/');
  await expect(nextTrainingLink(todayCard, text)).toBeVisible();
  const openedTo = dateIn(zone);
  const next = await nextTraining(todayCard, text, {
    loggedOn,
    shownOn: openedFrom === openedTo ? openedFrom : null,
  });
  await tap(next, hasTouch);
  await expectTraining(page, language, { sets: 3, amount: 12 });
  expect(pageWatch.problems()).toEqual([]);
});
