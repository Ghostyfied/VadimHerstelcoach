import { basename } from 'node:path';
import { makeExercise } from '@herstelcoach/api/test-support/factories.ts';
import { makeSampleVideos } from '@herstelcoach/api/test-support/sample-videos.ts';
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

// How long the form gets, once the file's request is let through, to open the exercise's page: the
// server answers only after it has read the whole file and its ffprobe has judged it.
const UPLOAD_ANSWERED_WITHIN_MS = 30_000;

// How long the exercise's page gets to show the player: the sample's conversion, behind another
// project's in the server's one queue, and the page's checks 5 seconds apart. Playwright's own
// assertions give up after 5 seconds, sooner than one check after another.
const PLAYER_SHOWN_WITHIN_MS = 45_000;

// How long a started video gets to move past its first moment.
const PLAYING_WITHIN_MS = 15_000;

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

test("a practitioner uploads a video with a new exercise, sees it sent, and plays it on the exercise's page once it is prepared", async ({
  page,
  pageWatch,
  language,
  text,
}) => {
  // Above Playwright's 30 seconds: the page's wait for the player and the playback's come on top
  // of signing in and saving.
  test.setTimeout(120_000);
  // The server receives two uploads at once and answers a third `conflict`: this test, run once
  // for each of the two projects, is the suite's only upload, so the two always fit.
  const samples = await makeSampleVideos();
  try {
    // A 1-second H.264 video with sound, made by ffmpeg: the server's real ffprobe and ffmpeg
    // check and convert it.
    const sample = samples.paths.h264Mp4;
    const name = 'Kniebuiging met video';
    const { practitioner } = await makePractice(language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await giveCode(page, language);
    await expect(page).toHaveURL('/clients');
    const main = page.getByRole('main');

    await page.goto('/library/new');
    await main.getByRole('textbox', { name: text('exerciseForm.name') }).fill(name);
    await main.getByLabel(text('exerciseForm.video.choose'), { exact: true }).setInputFiles(sample);
    await expect(
      main.getByText(textIn(language, 'exerciseForm.video.chosen', { name: basename(sample) })),
    ).toBeVisible();

    // A small file on one machine is sent faster than a look at the page can catch, so the
    // file's request is held until the test has seen the progress, then let through unchanged.
    let held = false;
    const release = Promise.withResolvers<void>();
    await page.route(/\/api\/exercises\/[0-9a-f-]{36}\/video-upload$/, async (route) => {
      held = true;
      await release.promise;
      await route.continue();
    });
    await main.getByRole('button', { name: text('exerciseForm.create') }).click();
    await expect.poll(() => held, { message: "the video's upload, held by the test" }).toBe(true);
    await expect(
      main.getByRole('progressbar', { name: text('exerciseForm.video.progress') }),
    ).toBeVisible();
    release.resolve();

    await expect(page).toHaveURL(/^[^#?]*\/library\/[0-9a-f-]{36}$/, {
      timeout: UPLOAD_ANSWERED_WITHIN_MS,
    });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name, {
      timeout: UPLOAD_ANSWERED_WITHIN_MS,
    });
    // A mark on this document, which a reload would lose.
    await page.evaluate(() => {
      (window as { unreloaded?: boolean }).unreloaded = true;
    });
    const preparing = main.getByText(text('exercise.video.preparing'));
    const player = main.locator('video');
    const failed = main.getByText(text('exercise.video.failed'));
    // What the page shows of the video, as one reading.
    const shown = async (): Promise<'being prepared' | 'player' | 'failed' | 'nothing yet'> =>
      (await preparing.isVisible())
        ? 'being prepared'
        : (await player.isVisible())
          ? 'player'
          : (await failed.isVisible())
            ? 'failed'
            : 'nothing yet';
    // The conversion may have ended before the page's first request: then the player shows at
    // once, and the change is the page's component tests' to pin.
    let first = 'nothing yet';
    await expect
      .poll(
        async () => {
          first = await shown();
          return first;
        },
        { message: 'what the page first shows of the video' },
      )
      .not.toBe('nothing yet');
    test.info().annotations.push({
      type: 'video',
      description: first === 'being prepared' ? 'being prepared, then the player' : first,
    });
    // A failed conversion is the end of it: the wait ends there too, and the test says so.
    let last = first;
    await expect
      .poll(
        async () => {
          last = await shown();
          return last;
        },
        { message: 'the player on the exercise page', timeout: PLAYER_SHOWN_WITHIN_MS },
      )
      .toMatch(/^(player|failed)$/);
    expect(last, 'the exercise page says the uploaded video could not be used').toBe('player');
    await expect(preparing).toHaveCount(0);
    expect(await page.evaluate(() => (window as { unreloaded?: boolean }).unreloaded)).toBe(true);
    await expect(player).toHaveAttribute('aria-label', text('videoPlayer.title'));

    // The page does not play on its own; muted, the browser lets a script start it. Its time
    // moves only if the browser, sending the session with each request for a part of the file,
    // gets the converted video and can play it.
    await player.evaluate(async (video: HTMLVideoElement) => {
      video.muted = true;
      await video.play();
    });
    await expect
      .poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime), {
        message: "the video's current time",
        timeout: PLAYING_WITHIN_MS,
      })
      .toBeGreaterThan(0);
    expect(pageWatch.problems()).toEqual([]);
  } finally {
    samples.remove();
  }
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
