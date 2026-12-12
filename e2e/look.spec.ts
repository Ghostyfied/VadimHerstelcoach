import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// The readings of the concept that are binding on the sign-in screen (`cross-phase.md`, Design,
// Verification ground truth); the brand colour is not among them, because only its token is.
const INK = 'rgb(28, 33, 38)';
const WHITE = 'rgb(255, 255, 255)';
const LINE = 'rgb(231, 233, 236)';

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
    const button = page.getByRole('button', { name: text('language.switch') });

    await expectStyle(button, {
      'background-color': WHITE,
      color: INK,
      'font-weight': '600',
      'font-size': '13px',
      ...radiusOf('9px'),
      ...borderOf('1px', 'solid', LINE),
    });
  });

  test('the panel around the form: radius 16px, padding 18px by 20px', async ({ page, text }) => {
    // The form holds the primary button and is the panel's one child.
    const form = page.locator('main form');
    await expect(form.getByRole('button', { name: text('signIn.submit') })).toBeVisible();
    const panel = form.locator('..');

    await expectStyle(panel, {
      ...radiusOf('16px'),
      'padding-top': '18px',
      'padding-bottom': '18px',
      'padding-left': '20px',
      'padding-right': '20px',
    });
  });

  test('the page heading: 22px, weight 600', async ({ page }) => {
    await expectStyle(page.getByRole('heading', { level: 1 }), {
      'font-size': '22px',
      'font-weight': '600',
    });
  });
});

test.describe('the sign-in screen at 390 pixels wide', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'This is the phone width.');

  test('fits without sideways scrolling', async ({ page, text }) => {
    await openSignIn(page, text);

    const widths = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      window: document.documentElement.clientWidth,
    }));
    expect(widths.window).toBe(390);
    expect(widths.content).toBeLessThanOrEqual(widths.window);
  });
});
