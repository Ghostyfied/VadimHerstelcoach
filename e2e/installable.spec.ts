import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, textIn } from './fixtures.ts';

/** The brand token of the web app's style sheets, `rgb(r, g, b)` there, as its three channels. */
function brandChannels(): [number, number, number] {
  const path = join(import.meta.dirname, '..', 'apps', 'web', 'src', 'styles', 'tokens.css');
  const found = /--colour-brand:\s*rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)\s*;/.exec(
    readFileSync(path, 'utf8'),
  );
  if (found === null) {
    throw new Error('tokens.css does not hold --colour-brand as rgb(r, g, b)');
  }
  return [Number(found[1]), Number(found[2]), Number(found[3])];
}

function asHex(channels: readonly number[]): string {
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's width and height, read from its header; fails when the bytes are not a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect([...bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

type Icon = { src: string; sizes: string; type: string; purpose: string };

test.describe('the installable app', () => {
  test('serves its manifest with each field', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest');

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/manifest+json');
    expect(await response.json()).toEqual({
      name: textIn('nl', 'app.title'),
      short_name: textIn('nl', 'app.title'),
      lang: 'nl',
      start_url: '/',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: asHex(brandChannels()),
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      ],
    });
  });

  test("serves each of the manifest's icons as a PNG of the size the manifest gives", async ({
    request,
  }) => {
    const { icons } = (await (await request.get('/manifest.webmanifest')).json()) as {
      icons: Icon[];
    };

    expect(icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512']);
    for (const icon of icons) {
      const response = await request.get(icon.src);
      expect(response.status(), icon.src).toBe(200);
      expect(response.headers()['content-type'], icon.src).toBe('image/png');
      const { width, height } = pngSize(await response.body());
      expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
    }
  });

  test('links the manifest and the iOS icon, and gives no iOS title of its own', async ({
    page,
    request,
    text,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));

    const manifestLinks = page.locator('link[rel="manifest"]');
    await expect(manifestLinks).toHaveCount(1);
    await expect(manifestLinks).toHaveAttribute('href', '/manifest.webmanifest');
    const iconLinks = page.locator('link[rel="apple-touch-icon"]');
    await expect(iconLinks).toHaveCount(1);
    await expect(iconLinks).toHaveAttribute('href', '/icons/apple-touch-icon.png');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveCount(0);

    const icon = await request.get('/icons/apple-touch-icon.png');
    expect(icon.status()).toBe(200);
    expect(pngSize(await icon.body())).toEqual({ width: 180, height: 180 });
  });

  test('draws each icon as a white H on the brand colour', async ({ page }) => {
    await page.goto('/');
    const brand = [...brandChannels(), 255];
    const white = [255, 255, 255, 255];

    for (const src of [
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/apple-touch-icon.png',
    ]) {
      // A point in the corner, one in each of the H's two strokes and one in its bar, and one
      // between the strokes above the bar, each as a fraction of the icon's side.
      const points = await page.evaluate(async (address) => {
        const image = new Image();
        image.src = address;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (context === null) {
          throw new Error('No 2d context');
        }
        context.drawImage(image, 0, 0);
        const at = (x: number, y: number) => [
          ...context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
            .data,
        ];
        return {
          corner: at(0.02, 0.02),
          leftStroke: at(0.35, 0.35),
          rightStroke: at(0.65, 0.65),
          bar: at(0.5, 0.5),
          betweenStrokes: at(0.5, 0.33),
        };
      }, src);

      expect(points, src).toEqual({
        corner: brand,
        leftStroke: white,
        rightStroke: white,
        bar: white,
        betweenStrokes: brand,
      });
    }
  });

  test('registers no service worker', async ({ page, text }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));

    const registrations = await page.evaluate(async () => {
      return (await navigator.serviceWorker.getRegistrations()).length;
    });
    expect(registrations).toBe(0);
  });
});
