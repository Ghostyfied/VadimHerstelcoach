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
