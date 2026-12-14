import {
  makeAccount,
  makeMembership,
  makeOrganisation,
} from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  giveCode,
  makePerson,
  PASSWORD,
  SECOND_STEP_SECRET,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

// The readings of the concept that are binding on the sign-in screen and the client list
// (`cross-phase.md`, Design, Verification ground truth); the brand colour is not among them,
// because only its token is.
const INK = 'rgb(28, 33, 38)';
const WHITE = 'rgb(255, 255, 255)';
const LINE = 'rgb(231, 233, 236)';
// A practitioner's column at 1280 pixels wide, as read from the running page: 60rem, in the middle
// of the 1196 pixels beside the 84-pixel rail.
const MAIN_WIDTH = 960;
const MAIN_X = 202;
// The settings' password field in a client's 40rem column, as read from the running page.
const SETTINGS_FIELD_WIDTH = 558;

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
  const organisation = await makeOrganisation({ name: 'Praktijk Browsertest' });
  const owner = await makeAccount(organisation, {
    role: 'practitioner',
    isOwner: true,
    name: 'Olga Eigenaar',
    language,
    password: PASSWORD,
    secondStep: { secret: SECOND_STEP_SECRET, confirmedAt: new Date() },
  });
  const client = await makeAccount(organisation, {
    role: 'client',
    name: 'Chris Cliënt',
    language,
  });
  await makeMembership(client, owner);
  await page.goto('/sign-in');
  await signIn(page, owner, browser);
  await giveCode(page, browser);
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'clients.heading'),
  );
  const row = page.getByRole('main').getByRole('listitem');
  await expect(row.getByRole('link', { name: client.name })).toBeVisible();
  await expect(row.getByText(textIn(language, 'accountStates.active'))).toBeVisible();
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
    const brand = await brandColour(page);
    const button = page.getByRole('button', { name: text('signIn.submit') });

    await expectStyle(button, {
      'background-color': brand,
      color: WHITE,
      'font-weight': '600',
      'font-size': '13px',
      ...radiusOf('9px'),
      ...borderOf('1px', 'solid', brand),
    });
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

// The client list holds no primary button yet: "create a client" brings the first one.
test.describe('the look of the client list, at both widths', () => {
  test.beforeEach(async ({ page, language }) => {
    await openClientList(page, language);
  });

  test('the text is Figtree, served by the app, 15px on a 22.5px line, in ink on a white page', async ({
    page,
  }) => {
    await expectTheText(page);
  });

  test('the top bar is in the brand colour', async ({ page }) => {
    await expectStyle(page.getByRole('banner'), { 'background-color': await brandColour(page) });
  });

  test('the secondary button, sign-out in the top bar: white with a 1px line border, ink text, weight 600, 13px, radius 9px', async ({
    page,
    text,
  }) => {
    await expectSecondaryButton(
      page.getByRole('banner').getByRole('button', { name: text('signedIn.signOut') }),
    );
  });

  test('the panel around the list: radius 16px, padding 18px by 20px', async ({ page }) => {
    await expectPanel(page.getByRole('main').getByRole('list').locator('..'));
  });

  test('the page heading: 22px, weight 600', async ({ page }) => {
    await expectPageHeading(page);
  });

  test('the navigation rail is white, and holds the owner’s three entries', async ({
    page,
    text,
  }) => {
    const rail = page.getByRole('navigation', { name: text('rail.label') });

    await expectStyle(rail, { 'background-color': WHITE });
    await expect(rail.getByRole('link')).toHaveText([
      text('rail.clients'),
      text('rail.practitioners'),
      text('rail.teamOverview'),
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
      expect(entries).toHaveLength(3);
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
    test(`the rail is a bar across the top of the content, below the top bar, with its entries in a row and nothing scrolling sideways, for an account in ${words}`, async ({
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
      const entries = await Promise.all((await rail.getByRole('link').all()).map(boxOf));
      expect(entries).toHaveLength(3);
      for (const entry of entries) {
        expect(entry.y).toBe(entries[0]?.y);
        expect(entry.x + entry.width).toBeLessThanOrEqual(390);
      }
      await expectNoSidewaysScrolling(page, 390);
    });
  }
});
