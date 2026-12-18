import {
  type Account,
  makeExercise,
  makeMembership,
  makeSchemaVersion,
  makeTrajectory,
  schemaDocumentWith,
} from '@herstelcoach/api/test-support/factories.ts';
import type { Language, SchemaDocument } from '@herstelcoach/shared';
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

/**
 * Hands the browser the cookies of a person signed in earlier, in place of whoever is signed in
 * now: each person keeps their own session, as on a device of their own. A second sign-in of a
 * practitioner would need a new authenticator code, which the server refuses within the 30 seconds
 * of the one already used.
 */
async function switchTo(context: BrowserContext, cookies: Cookie[]): Promise<void> {
  await context.clearCookies();
  await context.addCookies(cookies);
}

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
}

/**
 * The text for `key` in `language` with `values`, split at the value named `slot`: the words before
 * it and the words after it.
 */
function wordsAround(
  language: Language,
  key: string,
  values: Record<string, string>,
  slot: string,
): [string, string] {
  const marker = 'SLOT-OF-THE-VALUE';
  const [before = '', after = ''] = textIn(language, key, { ...values, [slot]: marker }).split(
    marker,
  );
  return [before, after];
}

function escaped(words: string): string {
  return words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The row of the client called `name` on the client list. */
function clientRow(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) });
}

/**
 * The client list as a screen reader gives it for `client`, once the list is loaded: the row's
 * badge read as "<n> open item(s)" — its digit is hidden from screen readers — and the count beside
 * the "Open items" filter; with no open item, neither the badge's text nor a digit.
 */
async function expectListedOpen(
  page: Page,
  language: Language,
  client: Account,
  open: number,
): Promise<void> {
  const main = page.getByRole('main');
  const row = clientRow(page, client.name);
  await expect(row).toBeVisible();
  const heard = textIn(language, open === 1 ? 'clients.openItems_one' : 'clients.openItems_other', {
    count: String(open),
  });
  const badge = row.getByText(heard, { exact: true });
  await expect(badge).toHaveCount(open === 0 ? 0 : 1);
  await expect(
    main.getByRole('group', { name: textIn(language, 'clients.filters') }).getByRole('button', {
      name: `${textIn(language, 'clients.filter.open')} ${open}`,
      exact: true,
    }),
  ).toBeVisible();
}

test('a client logs a training; a practitioner on the team sees it open in the list and on the client’s page; a colleague on the team marks the client handled, and the first sees it open no more', async ({
  page,
  context,
  hasTouch,
  pageWatch,
  language,
  text,
}) => {
  const {
    practitioner: pim,
    colleagues: [kees],
    client,
  } = await makePractice(language, {
    practitioner: 'Pim Fysio',
    colleagues: ['Kees Kracht'],
    client: 'Chris Cliënt',
  });
  if (client === undefined || kees === undefined) {
    throw new Error('The practice has no client, or no colleague.');
  }
  await makeMembership(client, kees);
  const [workout] = schemaDocumentWith(await makeExercise(pim)).workouts;
  if (workout === undefined) {
    throw new Error('The schema document has no workout.');
  }
  // Every day of the week, so the workout is today's whatever day the test runs on.
  const document: SchemaDocument = {
    workouts: [{ ...workout, name: WORKOUT, weekdays: [1, 2, 3, 4, 5, 6, 7] }],
  };
  await makeSchemaVersion(client, pim, { document });
  // A client logs only while their trajectory runs: this one has run since 5 January 2026.
  await makeTrajectory(client, pim);
  const main = page.getByRole('main');
  const summary = `/clients/${client.id}`;
  const handle = main.getByRole('button', { name: text('overview.handle'), exact: true });
  const openBar = main.getByText(textIn(language, 'overview.open_one', { count: '1' }), {
    exact: true,
  });
  const openItems = main.getByRole('region', { name: text('overview.items'), exact: true });
  const trajectoryHeading = main.getByRole('heading', {
    name: text('trajectory.heading'),
    exact: true,
  });
  const [handledBefore] = wordsAround(language, 'overview.handledBy', { name: kees.name }, 'when');

  // Before the client logs anything, nothing of theirs is open for Pim.
  await signInToClientList(page, pim, language);
  await expectListedOpen(page, language, client, 0);
  await page.goto(summary);
  await expect(trajectoryHeading).toBeVisible();
  await expect(handle).toHaveCount(0);
  await expect(openItems).toHaveCount(0);
  const pimSession = await context.cookies();

  // The client logs today's training on a device of their own.
  await context.clearCookies();
  await page.goto('/sign-in');
  await signIn(page, client, language);
  await expect(page).toHaveURL('/');
  const card = main.getByRole('region', { name: WORKOUT });
  const start = card.getByRole('link', { name: text('today.start') });
  await (hasTouch ? start.tap() : start.click());
  await expect(page).toHaveURL(`/training/${workout.key}`);
  await main.getByRole('button', { name: text('training.save') }).click();
  await expect(page).toHaveURL('/');
  await expect(card).toBeVisible();

  // Pim sees the training open in the list, and on the client's page with "Handled".
  await switchTo(context, pimSession);
  await page.goto('/clients');
  await expectListedOpen(page, language, client, 1);
  await expectNoTranslationKey(page);
  await clientRow(page, client.name).getByRole('link', { name: client.name }).click();
  await expect(page).toHaveURL(summary);
  await expect(openBar).toBeVisible();
  await expect(handle).toBeVisible();
  await expect(openItems.getByRole('link', { name: WORKOUT, exact: true })).toBeVisible();
  await expectNoTranslationKey(page);

  // Kees, on the same team, marks the client handled on a device of their own.
  await context.clearCookies();
  await signInToClientList(page, kees, language);
  await expectListedOpen(page, language, client, 1);
  await page.goto(summary);
  await expect(openBar).toBeVisible();
  await handle.click();
  await expect(main.getByText(new RegExp(`^${escaped(handledBefore)}`))).toBeVisible();
  await expect(handle).toHaveCount(0);
  await expect(openBar).toHaveCount(0);

  // Pim, back on their own device, no longer sees anything open: in the list nor on the page.
  await switchTo(context, pimSession);
  await page.goto('/clients');
  await expectListedOpen(page, language, client, 0);
  await page.goto(summary);
  await expect(main.getByText(new RegExp(`^${escaped(handledBefore)}`))).toBeVisible();
  await expect(handle).toHaveCount(0);
  await expect(openBar).toHaveCount(0);
  await expect(openItems).toHaveCount(0);
  await expectNoTranslationKey(page);
  expect(pageWatch.problems()).toEqual([]);
});

// The locale `apps/web/src/language/locales.ts` gives each interface language.
const LOCALES: Readonly<Record<Language, string>> = { nl: 'nl-NL', en: 'en-GB' };

test('a client whose trajectory was ended sees on today’s screen the day it ended, with its year, and no workout to start', async ({
  page,
  pageWatch,
  language,
  text,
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
  // A workout on every day: were the trajectory running, it would be today's to start.
  const document: SchemaDocument = {
    workouts: [{ ...workout, name: WORKOUT, weekdays: [1, 2, 3, 4, 5, 6, 7] }],
  };
  await makeSchemaVersion(client, practitioner, { document });
  // Ended at midday, so the day it ended is the same in the organisation's time zone.
  const endedOn = '2026-03-27';
  await makeTrajectory(client, practitioner, { endedAt: new Date(`${endedOn}T12:00:00.000Z`) });

  await page.goto('/sign-in');
  await signIn(page, client, language);
  await expect(page).toHaveURL('/');
  // The date as the browser writes it in the interface's locale, with the options of the web
  // app's `dayWithYearOf`: weekday, day, month and year of the calendar date as written.
  const date = await page.evaluate(
    ([day, locale]) =>
      new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${day}T00:00:00Z`)),
    [endedOn, LOCALES[language]] as const,
  );
  expect(date).toContain('2026');
  const [before, after] = wordsAround(language, 'today.trajectoryEnded', {}, 'date');

  const main = page.getByRole('main');
  await expect(main.getByText(`${before}${date}${after}`, { exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: text('today.start') })).toHaveCount(0);
  await expect(main.getByRole('region', { name: WORKOUT })).toHaveCount(0);
  await expect(main.getByRole('progressbar')).toHaveCount(0);
  await expect(main.getByRole('link', { name: text('today.myTrainings') })).toHaveAttribute(
    'href',
    '/trainings',
  );
  await expectNoTranslationKey(page);
  expect(pageWatch.problems()).toEqual([]);
});
