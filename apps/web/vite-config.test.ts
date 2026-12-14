// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { webConfig } from './vite.config.ts';
import { webManifest } from './web-manifest.ts';

const apiTarget = (proxy: unknown) => {
  const entry = (proxy as Record<string, unknown> | undefined)?.['/api'];
  return entry as { target?: unknown; changeOrigin?: unknown } | undefined;
};

function refusalOf(env: Record<string, string | undefined>): Error {
  try {
    webConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  }
  throw new Error('webConfig accepted the settings');
}

describe('the web app build and server settings', () => {
  it('has the web manifest plugin among its plugins', () => {
    const names = (webConfig({}).plugins ?? [])
      .flat()
      .map((plugin) =>
        plugin !== null && typeof plugin === 'object' && 'name' in plugin ? plugin.name : undefined,
      );

    expect(names).toContain(webManifest().name);
  });

  it('puts no asset inline in the build', () => {
    expect(webConfig({}).build?.assetsInlineLimit).toBe(0);
  });

  it('forwards /api to 127.0.0.1:3000 when PORT is unset, in the development and the preview server', () => {
    const config = webConfig({});

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3000');
    expect(apiTarget(config.preview?.proxy)?.target).toBe('http://127.0.0.1:3000');
  });

  it('forwards /api to 127.0.0.1:3000 when PORT is empty', () => {
    const config = webConfig({ PORT: '' });

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3000');
    expect(apiTarget(config.preview?.proxy)?.target).toBe('http://127.0.0.1:3000');
  });

  it.each(['3300', '1', '65535'])('forwards /api to 127.0.0.1 on PORT=%s', (port) => {
    const config = webConfig({ PORT: port });

    expect(apiTarget(config.server?.proxy)?.target).toBe(`http://127.0.0.1:${port}`);
    expect(apiTarget(config.preview?.proxy)?.target).toBe(`http://127.0.0.1:${port}`);
  });

  it.each([
    '3000@example.com',
    '3000.5',
    '0',
    '65536',
    '3e3',
    '0x1F90',
    ' 3000',
    '-3000',
    '123456',
    'http://127.0.0.1:3000',
  ])('refuses PORT=%s, naming the setting and not its value', (value) => {
    const message = refusalOf({ PORT: value }).message;

    expect(message).toContain('PORT');
    expect(message).toContain('whole number from 1 to 65535');
    expect(message).not.toContain(value);
  });

  it('no longer reads API_URL', () => {
    const config = webConfig({ API_URL: 'http://127.0.0.1:3100', PORT: '3300' });

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3300');
    expect(readFileSync(join(import.meta.dirname, 'vite.config.ts'), 'utf8')).not.toContain(
      'API_URL',
    );
  });

  it('leaves the request as the browser sent it', () => {
    const config = webConfig({});

    expect(apiTarget(config.server?.proxy)?.changeOrigin).toBeUndefined();
    expect(apiTarget(config.preview?.proxy)?.changeOrigin).toBeUndefined();
  });

  it('fails at once when its own port is taken, instead of moving to another', () => {
    const config = webConfig({});

    expect(config.server?.strictPort).toBe(true);
    expect(config.preview?.strictPort).toBe(true);
  });

  it('serves the preview, and only the preview, under the content security policy', () => {
    const config = webConfig({});

    expect(config.preview?.headers).toEqual({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    });
    expect(config.server?.headers).toBeUndefined();
  });
});

describe('the dev scripts', () => {
  const scriptsOf = (path: string) =>
    (JSON.parse(readFileSync(path, 'utf8')) as { scripts: Record<string, string> }).scripts;

  it('start Vite with the developer’s .env, through Vite’s JavaScript entry, as the server’s does', () => {
    const web = scriptsOf(join(import.meta.dirname, 'package.json')).dev;
    const api = scriptsOf(join(import.meta.dirname, '..', 'api', 'package.json')).dev;

    expect(web).toBe('node --env-file=../../.env node_modules/vite/bin/vite.js');
    expect(api).toMatch(/^node --env-file=\.\.\/\.\.\/\.env /);
  });

  it('start the server and the web app together from the root', () => {
    const root = scriptsOf(join(import.meta.dirname, '..', '..', 'package.json')).dev;

    expect(root).toBe('pnpm --parallel --filter @herstelcoach/api --filter @herstelcoach/web dev');
  });
});
