// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { webManifest } from './web-manifest.ts';

const repositoryRoot = join(import.meta.dirname, '..', '..');

function appTitleInDutch(): string {
  const path = join(repositoryRoot, 'packages', 'shared', 'src', 'translations', 'nl.json');
  return (JSON.parse(readFileSync(path, 'utf8')) as { app: { title: string } }).app.title;
}

/** The brand token of the style sheets, `rgb(r, g, b)` there, written as a hex colour. */
function brandTokenAsHex(): string {
  const tokens = readFileSync(join(import.meta.dirname, 'src', 'styles', 'tokens.css'), 'utf8');
  const found = /--colour-brand:\s*rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)\s*;/.exec(tokens);
  if (found === null) {
    throw new Error('tokens.css does not hold --colour-brand as rgb(r, g, b)');
  }
  return `#${found
    .slice(1)
    .map((channel) => Number(channel).toString(16).padStart(2, '0'))
    .join('')}`;
}

type EmittedFile = { type: string; fileName: string; source: string };

/** The files the plugin emits into a build. */
function emittedFiles(): EmittedFile[] {
  const emitted: EmittedFile[] = [];
  const hook = webManifest().generateBundle;
  if (typeof hook !== 'function') {
    throw new Error('The plugin has no generateBundle function');
  }
  const context = {
    emitFile: (file: EmittedFile) => {
      emitted.push(file);
      return 'reference';
    },
  };
  (hook as (this: typeof context) => void).call(context);
  return emitted;
}

type Middleware = (request: { url?: string }, response: unknown, next: () => void) => void;

/** What the plugin's middleware in the development server does with a request to `url`. */
function developmentAnswer(url: string) {
  const middlewares: Middleware[] = [];
  const hook = webManifest().configureServer;
  if (typeof hook !== 'function') {
    throw new Error('The plugin has no configureServer function');
  }
  const server = { middlewares: { use: (middleware: Middleware) => middlewares.push(middleware) } };
  (hook as (server: unknown) => void)(server);

  const headers: Record<string, string> = {};
  let body: string | undefined;
  const response = {
    statusCode: 200,
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    end: (text: string) => {
      body = text;
    },
  };
  const next = vi.fn();
  expect(middlewares).toHaveLength(1);
  middlewares[0]?.({ url }, response, next);
  return { status: response.statusCode, headers, body, passedOn: next.mock.calls.length > 0 };
}

const expectedManifest = () => ({
  name: appTitleInDutch(),
  short_name: appTitleInDutch(),
  lang: 'nl',
  start_url: '/',
  display: 'standalone',
  background_color: '#ffffff',
  theme_color: brandTokenAsHex(),
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
});

describe('the web manifest plugin', () => {
  it('emits manifest.webmanifest into the build, with each field of the manifest', () => {
    const files = emittedFiles();

    expect(files.map(({ type, fileName }) => ({ type, fileName }))).toEqual([
      { type: 'asset', fileName: 'manifest.webmanifest' },
    ]);
    expect(JSON.parse(files[0]?.source ?? '')).toEqual(expectedManifest());
  });

  it('names the app as app.title in the Dutch translation file, also in its short name', () => {
    const manifest = JSON.parse(emittedFiles()[0]?.source ?? '') as Record<string, unknown>;

    expect(appTitleInDutch()).not.toBe('');
    expect(manifest.name).toBe(appTitleInDutch());
    expect(manifest.short_name).toBe(appTitleInDutch());
  });

  it('gives as theme colour the brand token of the style sheets', () => {
    const manifest = JSON.parse(emittedFiles()[0]?.source ?? '') as Record<string, unknown>;

    expect(brandTokenAsHex()).toBe('#0f5f66');
    expect(manifest.theme_color).toBe(brandTokenAsHex());
  });

  it('serves /manifest.webmanifest from the development server, as the build holds it', () => {
    const answer = developmentAnswer('/manifest.webmanifest');

    expect(answer.passedOn).toBe(false);
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toBe('application/manifest+json');
    expect(answer.body).toBe(emittedFiles()[0]?.source);
  });

  it('serves the manifest also when its address carries a query', () => {
    const answer = developmentAnswer('/manifest.webmanifest?v=1');

    expect(answer.passedOn).toBe(false);
    expect(answer.body).toBe(emittedFiles()[0]?.source);
  });

  it.each(['/', '/manifest.json', '/manifest.webmanifest/more', '/icons/icon-192.png'])(
    'leaves a request to %s to the rest of the development server',
    (url) => {
      const answer = developmentAnswer(url);

      expect(answer.passedOn).toBe(true);
      expect(answer.body).toBeUndefined();
    },
  );
});
