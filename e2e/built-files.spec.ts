import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { BUILD_ENVIRONMENT_MARKERS } from './build-markers.ts';
import { expect, test, textIn } from './fixtures.ts';

// Built by the Playwright configuration's web server before any test runs.
const builtDirectory = join(import.meta.dirname, '..', 'apps', 'web', 'dist');

type BuiltFile = { path: string; text: string };

function builtFiles(): BuiltFile[] {
  return readdirSync(builtDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      // latin1 reads every byte as one character, so a binary file cannot break the reading.
      return { path: path.slice(builtDirectory.length + 1), text: readFileSync(path, 'latin1') };
    });
}

function filesEndingIn(extension: string): BuiltFile[] {
  return builtFiles().filter((file) => extname(file.path) === extension);
}

// An asset written inline: `data:`, a media type, any parameters, and `;base64,`.
const INLINE_ASSET = /data:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[a-z0-9.+-]+=[^;,\s]*)*;base64,/i;
const DATA_IN_URL = /url\(\s*['"]?\s*data:/i;
const SERVICE_WORKER_REGISTRATION = /serviceWorker\s*\.\s*register\b/;

test.describe('the built files', () => {
  test.skip(
    ({ viewport }) => viewport?.width !== 1280,
    'Reading the built files needs no second screen width; they are read in the desktop project.',
  );

  test('are the page, a script, a style sheet and the font files', () => {
    const extensions = new Set(builtFiles().map((file) => extname(file.path)));

    expect([...extensions].sort()).toEqual([
      '.css',
      '.html',
      '.js',
      '.png',
      '.webmanifest',
      '.woff2',
    ]);
    expect(
      builtFiles()
        .filter((file) => ['.png', '.webmanifest'].includes(extname(file.path)))
        .map((file) => file.path)
        .sort(),
    ).toEqual([
      join('icons', 'apple-touch-icon.png'),
      join('icons', 'icon-192.png'),
      join('icons', 'icon-512.png'),
      'manifest.webmanifest',
    ]);
  });

  test('the built page holds no inline script or style and no attribute value starting with data:', async ({
    page,
  }) => {
    const html = readFileSync(join(builtDirectory, 'index.html'), 'utf8');

    const found = await page.evaluate((source) => {
      const built = new DOMParser().parseFromString(source, 'text/html');
      const elements = [...built.querySelectorAll('*')];
      const attributes = elements.flatMap((element) =>
        [...element.attributes].map((attribute) => ({
          element: element.localName,
          name: attribute.name.toLowerCase(),
          value: attribute.value.trim().toLowerCase(),
        })),
      );
      return {
        scriptsWithSource: built.querySelectorAll('script[src]').length,
        styleSheetLinks: built.querySelectorAll('link[rel="stylesheet"][href]').length,
        inlineScripts: [...built.querySelectorAll('script')]
          .filter((script) => !script.hasAttribute('src') || script.text.trim() !== '')
          .map((script) => script.outerHTML),
        styleElements: built.querySelectorAll('style').length,
        inlineHandlersAndStyles: attributes
          .filter((attribute) => attribute.name.startsWith('on') || attribute.name === 'style')
          .map((attribute) => `${attribute.element} ${attribute.name}`),
        dataOrScriptValues: attributes
          .filter((a) => a.value.startsWith('data:') || a.value.startsWith('javascript:'))
          .map((attribute) => `${attribute.element} ${attribute.name}`),
      };
    }, html);

    expect(found).toEqual({
      scriptsWithSource: 1,
      styleSheetLinks: 1,
      inlineScripts: [],
      styleElements: 0,
      inlineHandlersAndStyles: [],
      dataOrScriptValues: [],
    });
  });

  test('no url(...) in the built style sheets starts with data:', () => {
    const sheets = filesEndingIn('.css');

    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.some((sheet) => /url\(/.test(sheet.text))).toBe(true);
    expect(sheets.filter((sheet) => DATA_IN_URL.test(sheet.text)).map((s) => s.path)).toEqual([]);
  });

  test('no built file holds an asset written inline', () => {
    expect(INLINE_ASSET.test('src: url(data:font/woff2;charset=utf-8;base64,d09GMgAB)')).toBe(true);
    expect(INLINE_ASSET.test('url("data:image/svg+xml;base64,PHN2Zz4=")')).toBe(true);
    expect(INLINE_ASSET.test('if (url.startsWith("data:")) return')).toBe(false);

    const inline = builtFiles().filter((file) => INLINE_ASSET.test(file.text));

    expect(inline.map((file) => file.path)).toEqual([]);
  });

  test("hold none of the server's settings the build was given", () => {
    const files = builtFiles();
    // The search reads the built texts: a text of the sign-in screen is in them.
    expect(files.some((file) => file.text.includes(textIn('nl', 'signIn.forgotPassword')))).toBe(
      true,
    );

    for (const [name, value] of Object.entries(BUILD_ENVIRONMENT_MARKERS)) {
      const holding = files.filter((file) => file.text.includes(value)).map((file) => file.path);
      expect(holding, name).toEqual([]);
    }
  });
});

test.describe('the built app', () => {
  test('registers no service worker', async ({ page, text }) => {
    const registering = builtFiles().filter((file) => SERVICE_WORKER_REGISTRATION.test(file.text));
    expect(registering.map((file) => file.path)).toEqual([]);

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
    const registrations = await page.evaluate(async () => {
      return (await navigator.serviceWorker.getRegistrations()).length;
    });
    expect(registrations).toBe(0);
  });
});
