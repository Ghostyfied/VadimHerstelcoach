import { randomUUID } from 'node:crypto';
import {
  type Account,
  makeAccount,
  makeExercise,
  makeFavourite,
  makeTrajectory,
} from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  giveCode,
  makePerson,
  makePractice,
  PLAYER_ADDRESS,
  signIn,
  test,
  textIn,
  VIDEO_ID,
} from './fixtures.ts';

// The readings of the concept that are binding on the sign-in screen, the client list, the client
// summary and the client home screen (`cross-phase.md`, Design, Verification ground truth); the
// brand colour is not among them, because only its token is.
const INK = 'rgb(28, 33, 38)';
const WHITE = 'rgb(255, 255, 255)';
const LINE = 'rgb(231, 233, 236)';
// The concept's `--surface-3`: the track of a progress bar.
const SURFACE_3 = 'rgb(233, 235, 238)';
// A practitioner's column at 1280 pixels wide, as read from the running page: 60rem, in the middle
// of the 1196 pixels beside the 84-pixel rail.
const MAIN_WIDTH = 960;
const MAIN_X = 202;
// A client's column at 1280 pixels wide: 40rem, in the middle of the window, with no rail beside it.
const CLIENT_MAIN_WIDTH = 640;
const CLIENT_MAIN_X = 320;
// The settings' password field in a client's 40rem column, as read from the running page.
const SETTINGS_FIELD_WIDTH = 558;
// A form's own width, 37.5rem, whichever column it is in.
const FORM_WIDTH = 600;

type Style = Record<string, string>;

async function styleOf(locator: Locator, properties: readonly string[]): Promise<Style> {
  return locator.evaluate((element, names) => {
    const computed = getComputedStyle(element);
    return Object.fromEntries(names.map((name) => [name, computed.getPropertyValue(name)]));
  }, properties);
}

/** Reads the computed style of `locator` for the properties `expected` names, and compares. */
async function expectStyle(locator: Locator, expected: Style): Promise<void> {
  expect(await styleOf(locator, Object.keys(expected))).toEqual(expected);
}

/** The colour `--colour-brand` gives, as the browser computes it for a property that reads it. */
async function brandColour(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--colour-brand)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
}

const borderOf = (width: string, style: string, colour: string): Style =>
  Object.fromEntries(
    ['top', 'right', 'bottom', 'left'].flatMap((side) => [
      [`border-${side}-width`, width],
      [`border-${side}-style`, style],
      [`border-${side}-color`, colour],
    ]),
  );

const radiusOf = (radius: string): Style =>
  Object.fromEntries(
    ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => [
      `border-${corner}-radius`,
      radius,
    ]),
  );

/** Figtree, served by the app, 15px on a 22.5px line, in ink on a white page. */
async function expectTheText(page: Page): Promise<void> {
  const figtreeLoaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some(
      (font) => font.family.replaceAll('"', '') === 'Figtree' && font.status === 'loaded',
    );
  });
  expect(figtreeLoaded).toBe(true);

  await expectStyle(page.locator('body'), {
    'font-size': '15px',
    'line-height': '22.5px',
    color: INK,
    'background-color': WHITE,
  });
  const family = await styleOf(page.locator('body'), ['font-family']);
  expect(family['font-family']?.split(',')[0]?.replaceAll('"', '').trim()).toBe('Figtree');
}

/** White with a 1px line border, ink text, weight 600, 13px, radius 9px. */
async function expectSecondaryButton(button: Locator): Promise<void> {
  await expectStyle(button, {
    'background-color': WHITE,
    color: INK,
    'font-weight': '600',
    'font-size': '13px',
    ...radiusOf('9px'),
    ...borderOf('1px', 'solid', LINE),
  });
}

/** Brand background and border, white text, weight 600, 13px, radius 9px. */
async function expectPrimaryButton(page: Page, button: Locator): Promise<void> {
  const brand = await brandColour(page);
  await expectStyle(button, {
    'background-color': brand,
    color: WHITE,
    'font-weight': '600',
    'font-size': '13px',
    ...radiusOf('9px'),
    ...borderOf('1px', 'solid', brand),
  });
}

/** Radius 16px, padding 18px by 20px. */
async function expectPanel(panel: Locator): Promise<void> {
  await expectStyle(panel, {
    ...radiusOf('16px'),
    'padding-top': '18px',
    'padding-bottom': '18px',
    'padding-left': '20px',
    'padding-right': '20px',
  });
}

/** The page's one heading of the first level: 22px, weight 600. */
async function expectPageHeading(page: Page): Promise<void> {
  await expectStyle(page.getByRole('heading', { level: 1 }), {
    'font-size': '22px',
    'font-weight': '600',
  });
}

/** The page fits its window: nothing makes it scroll sideways. */
async function expectNoSidewaysScrolling(page: Page, width: number): Promise<void> {
  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    window: document.documentElement.clientWidth,
  }));
  expect(widths.window).toBe(width);
  expect(widths.content).toBeLessThanOrEqual(widths.window);
}

/** The box `locator` takes up on the page, in pixels from the top left of the window. */
async function boxOf(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The element takes up no box on the page.');
  }
  return box;
}

/** The settings, reached from the top bar: the measured box of the field for the current password. */
async function passwordFieldOnSettings(page: Page, language: Language) {
  await page
    .getByRole('banner')
    .getByRole('link', { name: textIn(language, 'signedIn.settings') })
    .click();
  await expect(page).toHaveURL('/settings');
  return boxOf(page.getByLabel(textIn(language, 'settings.currentPassword'), { exact: true }));
}

/** The two languages of the interface: the rail's words differ in length between them. */
const bothLanguages = ['en', 'nl'] as const;

/**
 * An owner with one client on their team, signed in through both steps, on the client list: the
 * rail then holds every entry, and the panel a row. The two sign-in screens are in the browser's
 * language, `browser`; what follows is in the account's, `language`, the browser's unless given.
 */
async function openClientList(page: Page, browser: Language, language = browser): Promise<void> {
  const { practitioner: owner, client } = await makePractice(language, {
    practitioner: 'Olga Eigenaar',
    owner: true,
    client: 'Chris Cliënt',
  });
  await page.goto('/sign-in');
  await signIn(page, owner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'clients.heading'),
  );
  const row = page.getByRole('main').getByRole('listitem');
  await expect(row.getByRole('link', { name: client?.name ?? '' })).toBeVisible();
  await expect(row.getByText(textIn(language, 'accountStates.active'))).toBeVisible();
}

/** The client list as `openClientList` opens it, and from there the client's summary, its team shown. */
async function openClientSummary(page: Page, browser: Language): Promise<void> {
  await openClientList(page, browser);
  await page.getByRole('main').getByRole('link', { name: 'Chris Cliënt' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chris Cliënt');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
}

/**
 * A client with a practitioner on their team, signed in, on the client home screen once the team
 * is shown: the panel then holds a list. The sign-in screen is in the browser's language, `browser`;
 * what follows is in the account's, `language`, the browser's unless given.
 */
async function openClientHome(page: Page, browser: Language, language = browser): Promise<void> {
  const { practitioner, client } = await makePractice(language, {
    practitioner: 'Pim Fysio',
    client: 'Chris Cliënt',
  });
  if (client === undefined) {
    throw new Error('The practice has no client.');
  }
  await page.goto('/sign-in');
  await signIn(page, client, browser);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'home.greeting', { name: client.name }),
  );
  await expect(
    page.getByRole('main').getByRole('listitem').getByText(practitioner.name),
  ).toBeVisible();
}

/**
 * The owner, signed in through both steps, on the practitioners page reached from the rail: the
 * owner, an active colleague and an invited practitioner, whose row holds three actions. The sign-in
 * screens are in the browser's language, `browser`; what follows is in the account's, `language`,
 * the browser's unless given.
 */
async function openPractitioners(page: Page, browser: Language, language = browser): Promise<void> {
  const { practitioner: owner } = await makePractice(language, {
    practitioner: 'Olga Eigenaar',
    owner: true,
    colleagues: ['Kees Kracht'],
  });
  await makeAccount(
    { id: owner.organisationId },
    { role: 'practitioner', name: 'Ina Uitgenodigd', language, state: 'invited' },
  );
  await page.goto('/sign-in');
  await signIn(page, owner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await page
    .getByRole('navigation', { name: textIn(language, 'rail.label') })
    .getByRole('link', { name: textIn(language, 'rail.practitioners') })
    .click();
  await expect(page).toHaveURL('/practitioners');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'practitioners.heading'),
  );
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3);
}

/**
 * The owner, signed in through both steps, on the team overview reached from the rail: a client
 * on the owner's team, and one with nobody on it, marked. The sign-in screens are in the browser's
 * language, `browser`; what follows is in the account's, `language`, the browser's unless given.
 */
async function openTeamOverview(page: Page, browser: Language, language = browser): Promise<void> {
  const { practitioner: owner } = await makePractice(language, {
    practitioner: 'Olga Eigenaar',
    owner: true,
    client: 'Chris Cliënt',
  });
  await makeAccount(
    { id: owner.organisationId },
    { role: 'client', name: 'Nora Niemand', language },
  );
  await page.goto('/sign-in');
  await signIn(page, owner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await page
    .getByRole('navigation', { name: textIn(language, 'rail.label') })
    .getByRole('link', { name: textIn(language, 'rail.teamOverview') })
    .click();
  await expect(page).toHaveURL('/team-overview');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'teamOverview.heading'),
  );
  await expect(page.getByRole('main').getByRole('region')).toHaveCount(2);
}

/**
 * The owner, signed in through both steps, on the practice settings reached from the rail, once
 * the practice's inactivity days are shown in their field. The sign-in screens are in the
 * browser's language, `browser`; what follows is in the account's, `language`, the browser's
 * unless given.
 */
async function openPracticeSettings(
  page: Page,
  browser: Language,
  language = browser,
): Promise<void> {
  const { practitioner: owner } = await makePractice(language, {
    practitioner: 'Olga Eigenaar',
    owner: true,
  });
  await page.goto('/sign-in');
  await signIn(page, owner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await page
    .getByRole('navigation', { name: textIn(language, 'rail.label') })
    .getByRole('link', { name: textIn(language, 'rail.practiceSettings') })
    .click();
  await expect(page).toHaveURL('/practice');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'practiceSettings.heading'),
  );
  await expect(
    page.getByRole('main').getByLabel(textIn(language, 'practiceSettings.inactivityDays')),
  ).toHaveValue('7');
}

/**
 * A practitioner, signed in through both steps, on the exercise library reached from the rail: four
 * exercises, theirs and a colleague's, one with a linked video and one marked a favourite. The
 * sign-in screens are in the browser's language, `browser`; what follows is in the account's,
 * `language`, the browser's unless given.
 */
async function openLibrary(page: Page, browser: Language, language = browser): Promise<void> {
  const {
    practitioner,
    colleagues: [colleague],
  } = await makePractice(language, { practitioner: 'Pim Fysio', colleagues: ['Kees Kracht'] });
  if (colleague === undefined) {
    throw new Error('The practice has no colleague.');
  }
  await makeExercise(practitioner, { name: 'Plank', measure: 'seconds' });
  const squat = await makeExercise(colleague, {
    name: 'Squat met halter',
    measure: 'weighted_repetitions',
    videoSite: 'youtube',
    videoRef: VIDEO_ID,
  });
  await makeFavourite(squat, practitioner);
  await makeExercise(colleague, { name: 'Kniebuiging' });
  await makeExercise(practitioner, { name: 'Zijwaartse uitvalspas met een draai van de romp' });
  await page.goto('/sign-in');
  await signIn(page, practitioner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await page
    .getByRole('navigation', { name: textIn(language, 'rail.label') })
    .getByRole('link', { name: textIn(language, 'rail.library') })
    .click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'library.heading'),
  );
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(4);
}

/** The library's cards, in the order of the list, and the box of each. */
async function cardBoxes(page: Page) {
  return Promise.all((await page.getByRole('main').getByRole('listitem').all()).map(boxOf));
}

/** The sign-in screen, once the session check has answered and the form is shown. */
async function openSignIn(page: Page, text: (key: string) => string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
  await expect(page.getByRole('button', { name: text('signIn.submit') })).toBeVisible();
}

test.describe('the look of the sign-in screen at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'The look is pinned at 1280 pixels wide.');

  test.beforeEach(async ({ page, text }) => {
    await openSignIn(page, text);
  });

  test('the text is Figtree, served by the app, 15px on a 22.5px line, in ink on a white page', async ({
    page,
  }) => {
    await expectTheText(page);
  });

  test('the top bar is in the brand colour and 60px tall', async ({ page }) => {
    const brand = await brandColour(page);

    await expectStyle(page.locator('header'), { 'background-color': brand, height: '60px' });
  });

  test('the primary button: brand background and border, white text, weight 600, 13px, radius 9px', async ({
    page,
    text,
  }) => {
    await expectPrimaryButton(page, page.getByRole('button', { name: text('signIn.submit') }));
  });

  test('the secondary button: white with a 1px line border, ink text, weight 600, 13px, radius 9px', async ({
    page,
    text,
  }) => {
    await expectSecondaryButton(page.getByRole('button', { name: text('language.switch') }));
  });

  test('the panel around the form: radius 16px, padding 18px by 20px', async ({ page, text }) => {
    // The form holds the primary button and is the panel's one child.
    const form = page.locator('main form');
    await expect(form.getByRole('button', { name: text('signIn.submit') })).toBeVisible();

    await expectPanel(form.locator('..'));
  });

  test('the page heading: 22px, weight 600', async ({ page }) => {
    await expectPageHeading(page);
  });
});

test.describe('the sign-in screen at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  test('fits without sideways scrolling', async ({ page, text }) => {
    await openSignIn(page, text);

    await expectNoSidewaysScrolling(page, 390);
  });
});

/** A signed-in screen whose binding elements are read alike: how to open it, and where its panel is. */
type SignedInScreen = {
  name: string;
  open: (page: Page, browser: Language) => Promise<void>;
  panel: (page: Page) => Locator;
};

const signedInScreens: SignedInScreen[] = [
  {
    name: 'the client list',
    open: openClientList,
    panel: (page) => page.getByRole('main').getByRole('list').locator('..'),
  },
  {
    name: 'the client summary',
    open: openClientSummary,
    // The team's list and heading are in one block, the panel's one child.
    panel: (page) => page.getByRole('main').getByRole('list').locator('xpath=../..'),
  },
  {
    name: 'the client home screen',
    open: openClientHome,
    // The list and its heading are in one block, the panel's one child.
    panel: (page) => page.getByRole('main').getByRole('list').locator('xpath=../..'),
  },
  {
    name: 'the practitioners page',
    open: openPractitioners,
    // The list and the outcome of the last change are in one block, the panel's one child.
    panel: (page) => page.getByRole('main').getByRole('list').locator('xpath=../..'),
  },
  {
    name: 'the team overview',
    open: openTeamOverview,
    // Each client's block is the one child of a panel of its own.
    panel: (page) => page.getByRole('main').getByRole('region').first().locator('..'),
  },
  {
    name: 'the practice settings',
    open: openPracticeSettings,
    // The form is the panel's one child.
    panel: (page) => page.getByRole('main').getByRole('form').locator('..'),
  },
];

for (const screen of signedInScreens) {
  test.describe(`the look of ${screen.name}, at both widths`, () => {
    test.beforeEach(async ({ page, language }) => {
      await screen.open(page, language);
    });

    test('the text is Figtree, served by the app, 15px on a 22.5px line, in ink on a white page', async ({
      page,
    }) => {
      await expectTheText(page);
    });

    test('the top bar is in the brand colour', async ({ page }) => {
      await expectStyle(page.getByRole('banner'), {
        'background-color': await brandColour(page),
      });
    });

    test('the secondary button, sign-out in the top bar: white with a 1px line border, ink text, weight 600, 13px, radius 9px', async ({
      page,
      text,
    }) => {
      await expectSecondaryButton(
        page.getByRole('banner').getByRole('button', { name: text('signedIn.signOut') }),
      );
    });

    test('the panel: radius 16px, padding 18px by 20px', async ({ page }) => {
      await expectPanel(screen.panel(page));
    });

    test('the page heading: 22px, weight 600', async ({ page }) => {
      await expectPageHeading(page);
    });
  });
}

test.describe('the practice settings, at both widths', () => {
  test('the panel title: 16px, weight 600, on a 20px line, as the concept’s', async ({
    page,
    language,
    text,
  }) => {
    await openPracticeSettings(page, language);

    await expectStyle(
      page
        .getByRole('main')
        .getByRole('heading', { level: 2, name: text('practiceSettings.inactivity') }),
      { 'font-size': '16px', 'font-weight': '600', 'line-height': '20px' },
    );
  });
});

test.describe('the client list, at both widths', () => {
  test.beforeEach(async ({ page, language }) => {
    await openClientList(page, language);
  });

  test('the primary button, create a client: brand background and border, white text, weight 600, 13px, radius 9px', async ({
    page,
    text,
  }) => {
    await expectPrimaryButton(
      page,
      page.getByRole('main').getByRole('button', { name: text('clients.create') }),
    );
  });

  test('the filters, as the concept’s: one group on the lighter grey band, as wide as the list on a phone and as its buttons on a PC, padding 3px, radius 10px; each button padding 6px 8px, radius 8px, weight 500; the chosen one white, weight 600, raised by the small shadow', async ({
    page,
    text,
    viewport,
  }) => {
    const main = page.getByRole('main');
    const group = main.getByRole('group', { name: text('clients.filters') });

    await expectStyle(group, {
      'background-color': 'rgb(245, 246, 247)',
      'padding-top': '3px',
      'padding-right': '3px',
      'padding-bottom': '3px',
      'padding-left': '3px',
      'border-top-left-radius': '10px',
      'border-bottom-right-radius': '10px',
    });
    const [groupBox, listBox] = [await boxOf(group), await boxOf(main.getByRole('list'))];
    if ((viewport?.width ?? 0) <= 860) {
      expect([groupBox.x, groupBox.width]).toEqual([listBox.x, listBox.width]);
    } else {
      // At the list's left, and only as wide as its buttons, its 3px padding and its 2px gaps.
      const buttons = await group.getByRole('button').all();
      let widths = 0;
      for (const button of buttons) {
        widths += (await boxOf(button)).width;
      }
      expect(groupBox.x).toBe(listBox.x);
      expect(groupBox.width).toBeLessThan(listBox.width);
      expect(groupBox.width).toBeCloseTo(widths + 2 * 3 + (buttons.length - 1) * 2, 1);
    }
    const unchosen = group.getByRole('button', { pressed: false });
    await expect(unchosen).toHaveCount(2);
    for (const button of await unchosen.all()) {
      await expectStyle(button, {
        'padding-top': '6px',
        'padding-left': '8px',
        'border-top-left-radius': '8px',
        'font-weight': '500',
        'box-shadow': 'none',
      });
    }
    await expectStyle(group.getByRole('button', { pressed: true }), {
      'padding-top': '6px',
      'padding-left': '8px',
      'border-top-left-radius': '8px',
      'background-color': WHITE,
      color: INK,
      'font-weight': '600',
      'box-shadow': 'rgba(16, 24, 40, 0.06) 0px 1px 2px 0px',
    });
  });

  test('the navigation rail is white, and holds the owner’s five entries', async ({
    page,
    text,
  }) => {
    const rail = page.getByRole('navigation', { name: text('rail.label') });

    await expectStyle(rail, { 'background-color': WHITE });
    await expect(rail.getByRole('link')).toHaveText([
      text('rail.clients'),
      text('rail.library'),
      text('rail.practitioners'),
      text('rail.teamOverview'),
      text('rail.practiceSettings'),
    ]);
  });
});

test.describe('the client list at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'This is the desktop width.');

  test('the top bar is 60px tall', async ({ page, language }) => {
    await openClientList(page, language);

    await expectStyle(page.getByRole('banner'), { height: '60px' });
  });

  for (const words of bothLanguages) {
    test(`the rail is 84px wide down the left side, below the top bar, with the page’s content to its right, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openClientList(page, language, words);
      const rail = page.getByRole('navigation', { name: textIn(words, 'rail.label') });
      const bar = await boxOf(page.getByRole('banner'));
      const box = await boxOf(rail);
      const main = await boxOf(page.getByRole('main'));

      expect(box.x).toBe(0);
      expect(box.width).toBe(84);
      expect(box.y).toBe(bar.y + bar.height);
      expect(box.y + box.height).toBe(800);
      expect(main.y).toBe(box.y);
      // The text of each entry keeps inside the rail. It is the text that is measured, not the
      // link: the link's box is as wide as the rail whatever its text does, and a word that
      // could not break would run out of it.
      const entries = await rail.getByRole('link').all();
      expect(entries).toHaveLength(5);
      for (const entry of entries) {
        const written = await entry.evaluate((link) => {
          const range = document.createRange();
          range.selectNodeContents(link);
          const { left, right } = range.getBoundingClientRect();
          return { left, right };
        });
        expect(written.left).toBeGreaterThanOrEqual(box.x);
        expect(written.right).toBeLessThanOrEqual(box.x + box.width);
      }
      await expectNoSidewaysScrolling(page, 1280);
    });
  }

  test('a practitioner’s page has the wide column of a screen at a desk, in the middle of the room beside the rail', async ({
    page,
    language,
  }) => {
    await openClientList(page, language);
    const main = await boxOf(page.getByRole('main'));

    // 60rem, where the client's column and the old one are 40rem (640px).
    expect(main.width).toBe(MAIN_WIDTH);
    expect(main.x).toBe(MAIN_X);
    await expectStyle(page.getByRole('main'), { 'padding-left': '20px', 'padding-right': '20px' });
  });

  test('the form for a new client keeps a form’s narrow width, at the start of the wide column', async ({
    page,
    language,
    text,
  }) => {
    await openClientList(page, language);
    await page
      .getByRole('main')
      .getByRole('button', { name: text('clients.create') })
      .click();
    const form = page.getByRole('form', { name: text('createClient.heading') });
    await expect(form).toBeVisible();
    const panel = await boxOf(form.locator('..'));
    const main = await boxOf(page.getByRole('main'));

    expect(main.width).toBe(MAIN_WIDTH);
    expect(panel.width).toBe(FORM_WIDTH);
    expect(panel.x).toBe(main.x + 20);
  });

  test('a client’s summary has the wide column of a practitioner’s page', async ({
    page,
    language,
  }) => {
    await openClientSummary(page, language);
    const main = await boxOf(page.getByRole('main'));

    expect(main.width).toBe(MAIN_WIDTH);
    expect(main.x).toBe(MAIN_X);
  });

  test('a form keeps the narrow column whoever fills it in: a practitioner’s password field on the settings is as wide as a client’s', async ({
    page,
    language,
  }) => {
    const client = await makePerson('client', language);
    await page.goto('/sign-in');
    await signIn(page, client, language);
    await expect(page).toHaveURL('/');
    const forAClient = await passwordFieldOnSettings(page, language);

    await page.context().clearCookies();
    const practitioner = await makePerson('practitioner', language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await giveCode(page, language);
    await expect(page).toHaveURL('/clients');
    const forAPractitioner = await passwordFieldOnSettings(page, language);

    expect(forAClient.width).toBe(SETTINGS_FIELD_WIDTH);
    expect(forAPractitioner.width).toBe(forAClient.width);
    // Left in the wide column, where the page's own content starts.
    const main = await boxOf(page.getByRole('main'));
    expect(forAPractitioner.x).toBe(main.x + 20 + 20 + 1);
  });
});

test.describe('the client list at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`the rail is a bar across the top of the content, below the top bar, with its entries in a row that scrolls sideways inside the bar, as the concept's, and nothing else scrolling sideways, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openClientList(page, language, words);
      const rail = page.getByRole('navigation', { name: textIn(words, 'rail.label') });
      const bar = await boxOf(page.getByRole('banner'));
      const box = await boxOf(rail);
      const main = await boxOf(page.getByRole('main'));

      expect(box.x).toBe(0);
      expect(box.width).toBe(390);
      expect(box.y).toBe(bar.y + bar.height);
      expect(main.y).toBeGreaterThanOrEqual(box.y + box.height);
      // The page's column is the window's here, whoever is signed in.
      expect(main.x).toBe(0);
      expect(main.width).toBe(390);
      const links = await rail.getByRole('link').all();
      const entries = await Promise.all(links.map(boxOf));
      expect(entries).toHaveLength(5);
      for (const entry of entries) {
        expect(entry.y).toBe(entries[0]?.y);
      }
      // The owner's row is wider than the window, so it scrolls inside the bar, as the concept's
      // does, and the last entry can be brought into view.
      const scrolling = await rail.evaluate((element) => ({
        overflowX: getComputedStyle(element).overflowX,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(['auto', 'scroll']).toContain(scrolling.overflowX);
      expect(scrolling.scrollWidth).toBeGreaterThan(scrolling.clientWidth);
      const last = links.at(-1);
      if (last === undefined) {
        throw new Error('The rail has no entry.');
      }
      await last.scrollIntoViewIfNeeded();
      expect(await rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      const lastBox = await boxOf(last);
      expect(lastBox.x).toBeGreaterThanOrEqual(0);
      expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(390);
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});

// The client home screen has no primary button: no action of its own.
test.describe('the client home screen, at both widths', () => {
  test.beforeEach(async ({ page, language }) => {
    await openClientHome(page, language);
  });

  test('has no primary button: its one button is sign-out, in the top bar, and none has the brand background', async ({
    page,
    text,
  }) => {
    const brand = await brandColour(page);
    const buttons = page.getByRole('button');

    await expect(buttons).toHaveText([text('signedIn.signOut')]);
    for (const button of await buttons.all()) {
      expect((await styleOf(button, ['background-color']))['background-color']).not.toBe(brand);
    }
  });

  test('has no navigation rail', async ({ page }) => {
    await expect(page.getByRole('navigation')).toHaveCount(0);
  });
});

test.describe('the client home screen with a running trajectory, at both widths', () => {
  test('the week’s bar is 4px high and round, on the concept’s grey track', async ({
    page,
    language,
  }) => {
    const { practitioner, client } = await makePractice(language, {
      practitioner: 'Pim Fysio',
      client: 'Chris Cliënt',
    });
    if (client === undefined) {
      throw new Error('The practice has no client.');
    }
    await makeTrajectory(client, practitioner);
    await page.goto('/sign-in');
    await signIn(page, client, language);
    await expect(page).toHaveURL('/');
    const bar = page.getByRole('main').getByRole('progressbar');
    await expect(bar).toBeVisible();

    // The bar's own background is its track; Chromium computes no style for the parts inside it.
    await expectStyle(bar, {
      height: '4px',
      'background-color': SURFACE_3,
      ...radiusOf('999px'),
    });
  });
});

test.describe('the client home screen at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'This is the desktop width.');

  for (const words of bothLanguages) {
    test(`a client’s page keeps the narrow column of a phone, in the middle of the window, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openClientHome(page, language, words);
      const main = await boxOf(page.getByRole('main'));

      // 40rem, where a practitioner's beside the rail is 60rem.
      expect(main.width).toBe(CLIENT_MAIN_WIDTH);
      expect(main.x).toBe(CLIENT_MAIN_X);
      expect(main.y).toBe((await boxOf(page.getByRole('banner'))).height);
      await expectStyle(page.getByRole('main'), {
        'padding-left': '20px',
        'padding-right': '20px',
      });
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expectNoSidewaysScrolling(page, 1280);
    });
  }
});

test.describe('the client home screen at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`a client’s page takes the window’s width, right below the top bar, with nothing scrolling sideways, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openClientHome(page, language, words);
      const main = await boxOf(page.getByRole('main'));

      expect(main.x).toBe(0);
      expect(main.width).toBe(390);
      expect(main.y).toBe((await boxOf(page.getByRole('banner'))).height);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});

test.describe('the practitioners page at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'This is the desktop width.');

  test('the form to invite a practitioner keeps a form’s narrow width, at the start of the wide column', async ({
    page,
    language,
    text,
  }) => {
    await openPractitioners(page, language);
    await page
      .getByRole('main')
      .getByRole('button', { name: text('practitioners.invite') })
      .click();
    const form = page.getByRole('form', { name: text('invitePractitioner.heading') });
    await expect(form).toBeVisible();
    const panel = await boxOf(form.locator('..'));
    const main = await boxOf(page.getByRole('main'));

    expect(main.width).toBe(MAIN_WIDTH);
    expect(panel.width).toBe(FORM_WIDTH);
    expect(panel.x).toBe(main.x + 20);
  });
});

test.describe('the practitioners page at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`each row, the invited practitioner’s three actions included, fits without sideways scrolling, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openPractitioners(page, language, words);
      const main = page.getByRole('main');
      const invited = main
        .getByRole('listitem')
        .filter({ has: page.getByText('Ina Uitgenodigd', { exact: true }) });
      await expect(invited.getByRole('button')).toHaveCount(3);

      const window = await boxOf(main);
      for (const row of await main.getByRole('listitem').all()) {
        const box = await boxOf(row);
        expect(box.x).toBeGreaterThanOrEqual(window.x);
        expect(box.x + box.width).toBeLessThanOrEqual(window.x + window.width);
        for (const button of await row.getByRole('button').all()) {
          const { x, width } = await boxOf(button);
          expect(x + width).toBeLessThanOrEqual(box.x + box.width);
        }
      }
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});

test.describe('the team overview, at both widths', () => {
  test('a client with no active member is marked in the brand colour: a pill beside the name, and a bar down the side of the block', async ({
    page,
    language,
    text,
  }) => {
    await openTeamOverview(page, language);
    const brand = await brandColour(page);
    const marked = page.getByRole('main').getByRole('region', { name: 'Nora Niemand' });
    const mark = marked.getByText(text('teamOverview.noActiveMember'), { exact: true });

    await expectStyle(mark, { color: brand, 'border-top-color': brand, 'font-weight': '600' });
    await expectStyle(marked, { 'border-left-color': brand, 'border-left-width': '4px' });
    // The mark is beside the name, or right below it where the name leaves no room.
    const name = await boxOf(marked.getByRole('heading', { level: 2 }));
    const { y } = await boxOf(mark);
    expect(y).toBeLessThan(name.y + 2 * name.height);
    const unmarked = page.getByRole('main').getByRole('region', { name: 'Chris Cliënt' });
    await expectStyle(unmarked, { 'border-left-width': '0px' });
  });
});

test.describe('the team overview at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'This is the desktop width.');

  test('the form to add a member keeps a form’s narrow width inside the wide column', async ({
    page,
    language,
    text,
  }) => {
    await openTeamOverview(page, language);
    const block = page.getByRole('main').getByRole('region', { name: 'Nora Niemand' });
    await block.getByRole('button', { name: text('teamOverview.add') }).click();
    const form = block.getByRole('form', { name: text('addMember.heading') });
    await expect(form.getByRole('radio')).toHaveCount(1);

    expect((await boxOf(page.getByRole('main'))).width).toBe(MAIN_WIDTH);
    expect((await boxOf(form)).width).toBe(FORM_WIDTH);
  });
});

test.describe('the team overview at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`each client’s block — the name, the mark, the members with their buttons, and an open form to add one — fits without sideways scrolling, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openTeamOverview(page, language, words);
      const main = page.getByRole('main');
      const marked = main.getByRole('region', { name: 'Nora Niemand' });
      await marked.getByRole('button', { name: textIn(words, 'teamOverview.add') }).click();
      await expect(
        marked.getByRole('form', { name: textIn(words, 'addMember.heading') }).getByRole('radio'),
      ).toHaveCount(1);

      const window = await boxOf(main);
      for (const block of await main.getByRole('region').all()) {
        const box = await boxOf(block);
        expect(box.x).toBeGreaterThanOrEqual(window.x);
        expect(box.x + box.width).toBeLessThanOrEqual(window.x + window.width);
        for (const part of await block.locator('h2, span, button, label').all()) {
          const { x, width } = await boxOf(part);
          expect(x + width).toBeLessThanOrEqual(box.x + box.width);
        }
      }
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});

test.describe('the look of the library page, at both widths', () => {
  test.beforeEach(async ({ page, language }) => {
    await openLibrary(page, language);
  });

  test('the text is Figtree, served by the app, 15px on a 22.5px line, in ink on a white page', async ({
    page,
  }) => {
    await expectTheText(page);
  });

  test('the top bar is in the brand colour, and sign-out in it is the secondary button', async ({
    page,
    text,
  }) => {
    await expectStyle(page.getByRole('banner'), { 'background-color': await brandColour(page) });
    await expectSecondaryButton(
      page.getByRole('banner').getByRole('button', { name: text('signedIn.signOut') }),
    );
  });

  test('the page heading: 22px, weight 600', async ({ page }) => {
    await expectPageHeading(page);
  });

  test('the new exercise is the primary button: brand background and border, white text, weight 600, 13px, radius 9px', async ({
    page,
    text,
  }) => {
    await expectPrimaryButton(
      page,
      page.getByRole('main').getByRole('link', { name: text('library.new') }),
    );
  });

  test('the filters are one segmented control: four buttons on a band in the line colour, the chosen one white and strong, 13px', async ({
    page,
    text,
  }) => {
    const group = page.getByRole('main').getByRole('group', { name: text('library.filters') });
    const buttons = group.getByRole('button');

    await expect(buttons).toHaveCount(4);
    await expectStyle(group, { 'background-color': LINE });
    await expectStyle(buttons.first(), {
      'background-color': WHITE,
      'font-weight': '600',
      'font-size': '13px',
    });
    await expectStyle(buttons.nth(1), {
      'background-color': 'rgba(0, 0, 0, 0)',
      'font-weight': '400',
      'font-size': '13px',
    });
  });

  test('the filters, the search field and the new exercise’s button are above the cards', async ({
    page,
    text,
  }) => {
    const main = page.getByRole('main');
    const [first] = await cardBoxes(page);
    const parts = [
      main.getByRole('group', { name: text('library.filters') }),
      main.getByRole('searchbox', { name: text('library.search') }),
      main.getByRole('link', { name: text('library.new') }),
    ];

    for (const part of parts) {
      const box = await boxOf(part);
      expect(box.y + box.height).toBeLessThanOrEqual(first?.y ?? 0);
    }
  });

  test('a card: a 1px line border and radius 16px, the star at its top right, then the name, whose it is, the measure and the video’s mark', async ({
    page,
    language,
    text,
  }) => {
    const card = page
      .getByRole('main')
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'Squat met halter' }) });
    const star = card.getByRole('button', {
      name: textIn(language, 'library.favourite', { name: 'Squat met halter' }),
    });

    await expectStyle(card, { ...radiusOf('16px'), ...borderOf('1px', 'solid', LINE) });
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(
      card.getByText(textIn(language, 'library.by', { name: 'Kees Kracht' })),
    ).toBeVisible();
    await expect(card.getByText(text('measures.weighted_repetitions'))).toBeVisible();
    await expect(card.getByText(text('library.hasVideo'))).toBeVisible();
    const box = await boxOf(card);
    const starBox = await boxOf(star);
    const name = await boxOf(card.getByRole('link', { name: 'Squat met halter' }));
    const creator = await boxOf(
      card.getByText(textIn(language, 'library.by', { name: 'Kees Kracht' })),
    );
    const measure = await boxOf(card.getByText(text('measures.weighted_repetitions')));
    const video = await boxOf(card.getByText(text('library.hasVideo')));
    // Inside the card's 12px of padding and 1px of border, at its top and its right.
    expect(starBox.y).toBeCloseTo(box.y + 13, 0);
    expect(starBox.x + starBox.width).toBeCloseTo(box.x + box.width - 13, 0);
    // The name in the star's row, left of it; whose it is in the row below; then one row with the
    // measure and, right of it, the video's mark; each starting at the card's padding.
    expect(name.x + name.width).toBeLessThanOrEqual(starBox.x);
    expect(name.y).toBeGreaterThanOrEqual(starBox.y);
    expect(name.y + name.height).toBeLessThanOrEqual(starBox.y + starBox.height);
    expect(creator.y).toBeGreaterThanOrEqual(starBox.y + starBox.height);
    expect(measure.y).toBeGreaterThanOrEqual(creator.y + creator.height);
    expect(video.y).toBeLessThan(measure.y + measure.height);
    expect(video.y + video.height).toBeGreaterThan(measure.y);
    expect(video.x).toBeGreaterThanOrEqual(measure.x + measure.width);
    for (const part of [name, creator, measure]) {
      expect(part.x).toBeCloseTo(box.x + 13, 0);
    }
    await expect(page.locator('iframe, video')).toHaveCount(0);
  });

  test('keys typed fast, and one in the middle of the search, stay where they are typed, the caret after the last', async ({
    page,
    text,
  }) => {
    const search = page.getByRole('main').getByRole('searchbox', { name: text('library.search') });

    await search.click();
    await page.keyboard.type('knie');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('x');

    await expect(search).toHaveValue('knxie');
    expect(await search.evaluate((field: HTMLInputElement) => field.selectionStart)).toBe(3);
    await expect(page).toHaveURL('/library?filter=all&search=knxie');
  });
});

test.describe('the library page at 1280 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'This is the desktop width.');

  for (const words of bothLanguages) {
    test(`the filters, the search field and the button are one row, above cards in a grid of three columns, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openLibrary(page, language, words);
      const main = page.getByRole('main');
      const middles = await Promise.all(
        [
          main.getByRole('group', { name: textIn(words, 'library.filters') }),
          main.getByRole('searchbox', { name: textIn(words, 'library.search') }),
          main.getByRole('link', { name: textIn(words, 'library.new') }),
        ].map(async (part) => {
          const { y, height } = await boxOf(part);
          return y + height / 2;
        }),
      );
      for (const middle of middles) {
        expect(Math.abs(middle - (middles[0] ?? 0))).toBeLessThanOrEqual(1);
      }

      const [first, second, third, fourth] = await cardBoxes(page);
      expect(second?.y).toBe(first?.y);
      expect(third?.y).toBe(first?.y);
      expect(second?.x ?? 0).toBeGreaterThan((first?.x ?? 0) + (first?.width ?? 0));
      expect(third?.x ?? 0).toBeGreaterThan((second?.x ?? 0) + (second?.width ?? 0));
      expect(fourth?.x).toBe(first?.x);
      expect(fourth?.y ?? 0).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0));
      expect((await boxOf(main)).width).toBe(MAIN_WIDTH);
      await expectNoSidewaysScrolling(page, 1280);
    });
  }
});

test.describe('the library page at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`the cards are one column, and the filters, the search field and the button fit, with nothing scrolling sideways, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      await openLibrary(page, language, words);
      const main = page.getByRole('main');
      const window = await boxOf(main);

      const cards = await cardBoxes(page);
      for (const [index, card] of cards.entries()) {
        expect(card.x).toBe(window.x + 20);
        expect(card.width).toBe(window.width - 40);
        expect(card.y).toBeGreaterThan(index === 0 ? 0 : (cards[index - 1]?.y ?? 0));
      }
      for (const part of [
        main.getByRole('group', { name: textIn(words, 'library.filters') }),
        main.getByRole('searchbox', { name: textIn(words, 'library.search') }),
        main.getByRole('link', { name: textIn(words, 'library.new') }),
      ]) {
        const { x, width } = await boxOf(part);
        expect(x).toBeGreaterThanOrEqual(window.x);
        expect(x + width).toBeLessThanOrEqual(window.x + window.width);
      }
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});

/** Each of `parts` lies inside the main region, and the page does not scroll sideways at 390. */
async function expectInsideMain(page: Page, parts: Locator[]): Promise<void> {
  const window = await boxOf(page.getByRole('main'));
  for (const part of parts) {
    const { x, width } = await boxOf(part);
    expect(x).toBeGreaterThanOrEqual(window.x);
    expect(x + width).toBeLessThanOrEqual(window.x + window.width);
  }
  await expectNoSidewaysScrolling(page, 390);
}

// An exercise name too long for one line at 390 pixels wide.
const LONG_NAME = 'Zijwaartse uitvalspas met een draai van de romp en de armen gestrekt';

/**
 * A practitioner with an account in `words`, signed in through both steps on the screens in the
 * browser's language, `browser`, and on the client list.
 */
async function signedInPractitioner(
  page: Page,
  words: Language,
  browser: Language,
): Promise<Account> {
  const { practitioner } = await makePractice(words);
  await page.goto('/sign-in');
  await signIn(page, practitioner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  return practitioner;
}

test.describe('the exercise page at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  for (const words of bothLanguages) {
    test(`an exercise opened from the filtered library fits, shows its instructions’ line breaks, and both ways back keep the filter and the search, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      const name = LONG_NAME;
      const instructions = 'Sta rechtop met de voeten op heupbreedte.\nStap opzij en draai.';
      const archivedName = 'Diepe kniebuiging op één been met de armen gestrekt naar voren';
      const practitioner = await signedInPractitioner(page, words, language);
      await makeExercise(practitioner, { name, instructions });
      const archived = await makeExercise(practitioner, {
        name: archivedName,
        archivedAt: new Date(),
      });
      await page.goto('/library?filter=mine&search=draai');
      const main = page.getByRole('main');

      await main.getByRole('link', { name }).click();

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await expectInsideMain(page, [
        page.getByRole('heading', { level: 1 }),
        main.getByRole('button', { name: textIn(words, 'library.favourite', { name }) }),
        main.getByText(/^Sta rechtop/),
        main.getByRole('link', { name: textIn(words, 'exercise.edit') }),
        main.getByRole('button', { name: textIn(words, 'exercise.archive') }),
        main.getByRole('link', { name: textIn(words, 'exercise.copy') }),
      ]);
      // biome-ignore lint/performance/useDomNodeTextContent: the rendered line break is what is checked.
      expect(await main.getByText(/^Sta rechtop/).innerText()).toBe(instructions);

      await page.goBack();
      await expect(page).toHaveURL('/library?filter=mine&search=draai');
      await main.getByRole('link', { name }).click();
      await main.getByRole('link', { name: textIn(words, 'exercise.toLibrary') }).click();
      await expect(page).toHaveURL('/library?filter=mine&search=draai');
      await expect(
        main.getByRole('searchbox', { name: textIn(words, 'library.search') }),
      ).toHaveValue('draai');

      await page.goto(`/library/${archived.id}`);

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(archivedName);
      await expectInsideMain(page, [
        page.getByRole('heading', { level: 1 }),
        main.getByRole('button', {
          name: textIn(words, 'library.favourite', { name: archivedName }),
        }),
        main.getByText(textIn(words, 'exercise.archived')),
        main.getByRole('button', { name: textIn(words, 'exercise.unarchive') }),
      ]);
    });
  }

  test('an exercise with a linked video fits, its player inside the main area and at least 200 by 200 pixels', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    const practitioner = await signedInPractitioner(page, language, language);
    const exercise = await makeExercise(practitioner, {
      name: LONG_NAME,
      videoSite: 'youtube',
      videoRef: VIDEO_ID,
    });
    // The test answers the player's address itself, in the form `docs/references/video-embeds.md`
    // gives, with an empty page (no source — implementation-derived): nothing reaches YouTube.
    const answered = await pageWatch.answerWithEmptyPage(PLAYER_ADDRESS);

    await page.goto(`/library/${exercise.id}`);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG_NAME);
    const player = page.getByRole('main').getByTitle(text('videoPlayer.title'));
    await expect.poll(() => answered.length).toBe(1);
    await expectInsideMain(page, [page.getByRole('heading', { level: 1 }), player]);
    const { width, height } = await boxOf(player);
    expect(width).toBeGreaterThanOrEqual(200);
    expect(height).toBeGreaterThanOrEqual(200);
  });
});

test.describe('the exercise form at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  /**
   * The form's fields, its measures, the video link's field with its remove control (`withLink`:
   * there only while the field holds a link), the two upload controls, and its two buttons, by
   * their names in `words`.
   */
  function partsOf(page: Page, words: Language, submit: string, withLink: boolean): Locator[] {
    const form = page.getByRole('main').getByRole('form');
    return [
      page.getByRole('heading', { level: 1 }),
      form.getByRole('textbox', { name: textIn(words, 'exerciseForm.name') }),
      ...(['repetitions', 'weighted_repetitions', 'seconds'] as const).map((measure) =>
        form.getByText(textIn(words, `measures.${measure}`), { exact: true }),
      ),
      form.getByRole('textbox', { name: textIn(words, 'exerciseForm.instructions') }),
      form.getByRole('textbox', { name: textIn(words, 'exerciseForm.video.label') }),
      ...(withLink
        ? [form.getByRole('button', { name: textIn(words, 'exerciseForm.video.remove') })]
        : []),
      form.getByText(textIn(words, 'exerciseForm.video.upload'), { exact: true }),
      // The controls' labels, which are what is seen of them: their file inputs are not.
      form.getByText(textIn(words, 'exerciseForm.video.film'), { exact: true }),
      form.getByText(textIn(words, 'exerciseForm.video.choose'), { exact: true }),
      form.getByRole('button', { name: textIn(words, submit) }),
      form.getByRole('link', { name: textIn(words, 'exerciseForm.cancel') }),
    ];
  }

  for (const words of bothLanguages) {
    test(`a new exercise made from the filtered library fits with every control in reach, and its page leads back to the filtered list, and its edit form fits too, for an account in ${words}`, async ({
      page,
      language,
    }) => {
      const name = LONG_NAME;
      const practitioner = await signedInPractitioner(page, words, language);
      await page.goto('/library?filter=mine&search=draai');
      const main = page.getByRole('main');

      await main.getByRole('link', { name: textIn(words, 'library.new') }).click();

      await expect(page).toHaveURL('/library/new');
      await expectInsideMain(page, partsOf(page, words, 'exerciseForm.create', false));
      await main.getByRole('button', { name: textIn(words, 'exerciseForm.create') }).click();
      const refused = main.getByText(textIn(words, 'exerciseForm.nameRequired'));
      await expectInsideMain(page, [refused]);

      await main.getByRole('textbox', { name: textIn(words, 'exerciseForm.name') }).fill(name);
      await main.getByText(textIn(words, 'measures.weighted_repetitions'), { exact: true }).click();
      await main
        .getByRole('textbox', { name: textIn(words, 'exerciseForm.instructions') })
        .fill('Sta rechtop.\nStap opzij en draai.');
      // A link, and its remove control, fit too. It is removed again before the save: the opened
      // exercise with its player has a test of its own, in the exercise page's tests above.
      const videoField = main.getByRole('textbox', {
        name: textIn(words, 'exerciseForm.video.label'),
      });
      const link = `https://www.youtube.com/watch?v=${VIDEO_ID}&list=PLx1x2x3x4x5x6x7x8x9&index=12&t=42s`;
      await videoField.fill(link);
      await expectInsideMain(page, partsOf(page, words, 'exerciseForm.create', true));
      // A file chosen in the link's place, by a long name as a phone gives one, and the control
      // that removes it, fit too. It is removed before the save: uploading has a test of its own.
      const fileName = 'VID_20261217_093015_kniebuiging_zijwaarts_met_draai.mp4';
      await main
        .getByLabel(textIn(words, 'exerciseForm.video.choose'), { exact: true })
        .setInputFiles({ name: fileName, mimeType: 'video/mp4', buffer: Buffer.from('video') });
      await expect(videoField).toHaveValue('');
      const removeFile = main.getByRole('button', {
        name: textIn(words, 'exerciseForm.video.removeFile'),
      });
      await expectInsideMain(page, [
        ...partsOf(page, words, 'exerciseForm.create', false),
        main.getByText(textIn(words, 'exerciseForm.video.chosen', { name: fileName })),
        removeFile,
      ]);
      // Removing the file brings back the link it replaced, which is removed in its turn.
      await removeFile.click();
      await expect(videoField).toHaveValue(link);
      await main.getByRole('button', { name: textIn(words, 'exerciseForm.video.remove') }).click();
      await expect(videoField).toHaveValue('');
      await main.getByRole('button', { name: textIn(words, 'exerciseForm.create') }).click();

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await main.getByRole('link', { name: textIn(words, 'exercise.edit') }).click();
      await expect(
        main.getByRole('textbox', { name: textIn(words, 'exerciseForm.name') }),
      ).toHaveValue(name);
      await expectInsideMain(page, partsOf(page, words, 'exerciseForm.save', false));

      await main.getByRole('link', { name: textIn(words, 'exerciseForm.cancel') }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await main.getByRole('link', { name: textIn(words, 'exercise.toLibrary') }).click();
      await expect(page).toHaveURL('/library?filter=mine&search=draai');
      await expect(main.getByRole('link', { name })).toBeVisible();

      // The edit form of an exercise with an uploaded video: the line naming it, and the control
      // that removes it, fit too. Only the form is opened, so no file is needed.
      const uploaded = await makeExercise(practitioner, {
        name: 'Plank met een geüploade video',
        videoId: randomUUID(),
        videoState: 'ready',
        videoUploadedAt: new Date(),
      });
      await page.goto(`/library/${uploaded.id}/edit`);
      await expect(
        main.getByRole('textbox', { name: textIn(words, 'exerciseForm.name') }),
      ).toHaveValue('Plank met een geüploade video');
      await expectInsideMain(page, [
        ...partsOf(page, words, 'exerciseForm.save', false),
        main.getByText(textIn(words, 'exerciseForm.video.uploaded')),
        main.getByRole('button', { name: textIn(words, 'exerciseForm.video.removeUploaded') }),
      ]);
    });
  }
});
