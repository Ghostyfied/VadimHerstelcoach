import { makeExercise } from '@herstelcoach/api/test-support/factories.ts';
import type { Page } from '@playwright/test';
import {
  answerWithEmptyPage,
  expect,
  giveCode,
  makePractice,
  PLAYER_ADDRESS,
  signIn,
  test,
  textIn,
  VIDEO_ID,
} from './fixtures.ts';

// The video as a person pastes it, in a form `docs/references/video-embeds.md` lists. The test
// answers the player's address itself, with `pageWatch.answerWithEmptyPage`: nothing reaches
// YouTube. That address's form is from the same reference; the empty answer is no source —
// implementation-derived.
const PASTED_LINK = `https://www.youtube.com/watch?v=${VIDEO_ID}&t=42s`;

// A host the web app's policy does not name; `.test` never resolves to a real one.
const UNNAMED_FRAME = 'https://elsewhere.test/a-player';

/** Waits until a frame on `page` holds the player's address and its document has loaded. */
async function expectPlayerLoaded(page: Page): Promise<void> {
  await expect.poll(() => page.frame({ url: PLAYER_ADDRESS }) !== null).toBe(true);
  await page.frame({ url: PLAYER_ADDRESS })?.waitForLoadState('load');
}

test('a practitioner reaches the library from the navigation, makes an exercise with a YouTube link, finds it under Mine and under Favourites, and opens it with its player under the policy', async ({
  page,
  pageWatch,
  language,
  text,
}) => {
  const name = 'Squat met halter';
  const {
    practitioner,
    colleagues: [colleague],
  } = await makePractice(language, { colleagues: ['Kees Kracht'] });
  if (colleague === undefined) {
    throw new Error('The practice has no colleague.');
  }
  const colleaguesExercise = 'Kniebuiging';
  await makeExercise(colleague, { name: colleaguesExercise });
  const answered = await pageWatch.answerWithEmptyPage(PLAYER_ADDRESS);
  await page.goto('/sign-in');
  await signIn(page, practitioner, language);
  await giveCode(page, language);
  await expect(page).toHaveURL('/clients');
  const main = page.getByRole('main');
  const filters = main.getByRole('group', { name: text('library.filters') });
  const card = (exercise: string) => main.getByRole('listitem').filter({ hasText: exercise });

  await page
    .getByRole('navigation', { name: text('rail.label') })
    .getByRole('link', { name: text('rail.library') })
    .click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('library.heading'));

  await main.getByRole('link', { name: text('library.new') }).click();
  await main.getByRole('textbox', { name: text('exerciseForm.name') }).fill(name);
  await main.getByRole('textbox', { name: text('exerciseForm.video.label') }).fill(PASTED_LINK);
  await main.getByRole('button', { name: text('exerciseForm.create') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  // The new exercise's page opens its player once.
  await expect.poll(() => answered.length).toBe(1);
  await main.getByRole('link', { name: text('exercise.toLibrary') }).click();

  await filters.getByRole('button', { name: text('library.filter.all') }).click();
  await expect(main.getByRole('listitem')).toHaveCount(2);
  await filters.getByRole('button', { name: text('library.filter.mine') }).click();
  await expect(main.getByRole('listitem')).toHaveCount(1);
  await expect(card(name)).toContainText(text('library.hasVideo'));

  const star = main.getByRole('button', { name: textIn(language, 'library.favourite', { name }) });
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await filters.getByRole('button', { name: text('library.filter.all') }).click();
  await expect(main.getByRole('listitem')).toHaveCount(2);
  await filters.getByRole('button', { name: text('library.filter.favourites') }).click();
  await expect(main.getByRole('listitem')).toHaveCount(1);
  await expect(card(name)).toBeVisible();
  await expect(card(colleaguesExercise)).toHaveCount(0);

  await main.getByRole('link', { name }).click();

  await expect(page).toHaveURL(/^[^#?]*\/library\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  const player = main.locator('iframe');
  await expect(player).toHaveAttribute('src', PLAYER_ADDRESS);
  await expect(player).toHaveAttribute('title', text('videoPlayer.title'));
  await expectPlayerLoaded(page);
  expect(answered.length).toBe(2);
  // The frame tells the player's host the app's origin, and nothing more of the page's address.
  for (const request of answered) {
    expect(await request.headerValue('referer')).toBe(`${new URL(page.url()).origin}/`);
  }
  expect(pageWatch.problems()).toEqual([]);
});

test("a frame from a host the preview's policy does not name is refused and reported, and nothing reaches that host", async ({
  context,
}) => {
  // The page watch fails a test on every violation, so this one is made on a page of its own in
  // the same browser, which the watch does not follow. Any page of the app is under the policy.
  const other = await context.newPage();
  const unnamed = await answerWithEmptyPage(other, UNNAMED_FRAME);
  await other.goto('/sign-in');

  const violation = await other.evaluate(
    (address) =>
      new Promise<{ directive: string; blocked: string } | string>((resolve) => {
        setTimeout(() => resolve('no violation within 5 seconds'), 5_000);
        document.addEventListener(
          'securitypolicyviolation',
          (event) => resolve({ directive: event.effectiveDirective, blocked: event.blockedURI }),
          { once: true },
        );
        const frame = document.createElement('iframe');
        frame.src = address;
        document.body.append(frame);
      }),
    UNNAMED_FRAME,
  );

  // The browser reports a blocked address of another host by its origin alone.
  expect(violation).toEqual({ directive: 'frame-src', blocked: new URL(UNNAMED_FRAME).origin });
  expect(unnamed).toEqual([]);
});
