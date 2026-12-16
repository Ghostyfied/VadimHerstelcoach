import { makeExercise } from '@herstelcoach/api/test-support/factories.ts';
import type { Page } from '@playwright/test';
import {
  answerWithEmptyPage,
  expect,
  giveCode,
  makePractice,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

// One YouTube video as a person pastes it, and the privacy-enhanced player's address for it
// (`docs/references/video-embeds.md`). The test answers the player's address itself with an empty
// page: nothing reaches YouTube, and nothing of YouTube's answer is imitated.
const VIDEO = 'aqz-KE-bpKQ';
const PASTED_LINK = `https://www.youtube.com/watch?v=${VIDEO}&t=42s`;
const PLAYER_HOST = 'https://www.youtube-nocookie.com';
const PLAYER_ADDRESS = `${PLAYER_HOST}/embed/${VIDEO}`;

// A host the web app's policy does not name; `.test` never resolves to a real one.
const UNNAMED_FRAME = 'https://elsewhere.test/a-player';

/** The document the frame on `page` holds, once its address is `address`. */
async function frameDocument(page: Page, address: string) {
  const handle = await page.getByRole('main').locator('iframe').elementHandle();
  await expect.poll(async () => (await handle?.contentFrame())?.url()).toBe(address);
  const frame = await handle?.contentFrame();
  if (frame === null || frame === undefined) {
    throw new Error('The frame holds no document.');
  }
  return frame;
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
  pageWatch.answersItself(PLAYER_HOST);
  const answered = await answerWithEmptyPage(page, PLAYER_ADDRESS);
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

  const openedBefore = answered.length;
  await main.getByRole('link', { name }).click();

  await expect(page).toHaveURL(/^[^#?]*\/library\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  const player = main.locator('iframe');
  await expect(player).toHaveAttribute('src', PLAYER_ADDRESS);
  await expect(player).toHaveAttribute('title', text('videoPlayer.title'));
  const frame = await frameDocument(page, PLAYER_ADDRESS);
  expect(await frame.evaluate(() => document.readyState)).toBe('complete');
  expect(answered.length).toBe(openedBefore + 1);
  // The frame tells the player's host the app's origin, and nothing more of the page's address.
  for (const request of answered) {
    expect(await request.headerValue('referer')).toBe(`${new URL(page.url()).origin}/`);
  }
  expect(pageWatch.problems()).toEqual([]);

  // A frame from a host the policy does not name is refused and reported. The page watch fails a
  // test on every violation, so this one is made on a second page of the same browser, with the
  // same exercise open, which the watch does not follow.
  const second = await page.context().newPage();
  await answerWithEmptyPage(second, PLAYER_ADDRESS);
  const unnamed = await answerWithEmptyPage(second, UNNAMED_FRAME);
  await second.goto(page.url());
  await expect(second.getByRole('heading', { level: 1 })).toHaveText(name);
  const violation = await second.getByRole('main').evaluate(
    (inside, address) =>
      new Promise<{ directive: string; blocked: string }>((resolve) => {
        document.addEventListener(
          'securitypolicyviolation',
          (event) => resolve({ directive: event.effectiveDirective, blocked: event.blockedURI }),
          { once: true },
        );
        const other = document.createElement('iframe');
        other.src = address;
        inside.append(other);
      }),
    UNNAMED_FRAME,
  );

  // The browser reports a blocked address of another host by its origin alone.
  expect(violation).toEqual({ directive: 'frame-src', blocked: new URL(UNNAMED_FRAME).origin });
  expect(unnamed).toEqual([]);
  await second.close();
});
