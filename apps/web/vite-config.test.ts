// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { webConfig } from './vite.config.ts';

const apiTarget = (proxy: unknown) => {
  const entry = (proxy as Record<string, unknown> | undefined)?.['/api'];
  return entry as { target?: unknown; changeOrigin?: unknown } | undefined;
};

describe('the web app build and server settings', () => {
  it('puts no asset inline in the build', () => {
    expect(webConfig({}).build?.assetsInlineLimit).toBe(0);
  });

  it('forwards /api to 127.0.0.1:3000 by default, in the development and the preview server', () => {
    const config = webConfig({});

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3000');
    expect(apiTarget(config.preview?.proxy)?.target).toBe('http://127.0.0.1:3000');
  });

  it('forwards /api to the address API_URL names', () => {
    const config = webConfig({ API_URL: 'http://127.0.0.1:3100' });

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3100');
    expect(apiTarget(config.preview?.proxy)?.target).toBe('http://127.0.0.1:3100');
  });

  it('forwards /api to the default when API_URL is empty', () => {
    const config = webConfig({ API_URL: '' });

    expect(apiTarget(config.server?.proxy)?.target).toBe('http://127.0.0.1:3000');
    expect(apiTarget(config.preview?.proxy)?.target).toBe('http://127.0.0.1:3000');
  });

  it.each(['http://localhost:3100', 'http://[::1]:3100'])('accepts API_URL=%s', (value) => {
    const config = webConfig({ API_URL: value });

    expect(apiTarget(config.server?.proxy)?.target).toBe(value);
  });

  it.each([
    'https://127.0.0.1:3000',
    'http://example.com:3000',
    'http://127.0.0.1.example.com',
    'not an address',
  ])('refuses API_URL=%s, naming the setting and not its value', (value) => {
    let refusal: unknown;
    try {
      webConfig({ API_URL: value });
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(Error);
    const message = (refusal as Error).message;
    expect(message).toContain('API_URL');
    expect(message).toContain('http address on this machine');
    expect(message).not.toContain(value);
  });

  it('leaves the request as the browser sent it', () => {
    const config = webConfig({});

    expect(apiTarget(config.server?.proxy)?.changeOrigin).toBeUndefined();
    expect(apiTarget(config.preview?.proxy)?.changeOrigin).toBeUndefined();
  });

  it('serves the preview under the content security policy', () => {
    expect(webConfig({}).preview?.headers).toEqual({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    });
  });
});
