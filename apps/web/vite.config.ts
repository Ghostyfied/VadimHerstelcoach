import react from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'vite';
import { webManifest } from './web-manifest.ts';

/** The server's port, which the server itself reads from `PORT` too. */
function apiPort(value: string | undefined): number {
  if (value === undefined || value === '') {
    return 3000;
  }
  const port = Number(value);
  if (!/^[0-9]{1,5}$/.test(value) || port < 1 || port > 65535) {
    throw new Error('PORT must be a whole number from 1 to 65535');
  }
  return port;
}

export function webConfig(env: Record<string, string | undefined>): UserConfig {
  const proxy = { '/api': { target: `http://127.0.0.1:${apiPort(env.PORT)}` } };
  return {
    plugins: [react(), webManifest()],
    build: { assetsInlineLimit: 0 },
    server: { proxy, strictPort: true },
    preview: {
      proxy,
      strictPort: true,
      headers: {
        'Content-Security-Policy':
          "default-src 'self'; base-uri 'self'; form-action 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'",
      },
    },
  };
}

export default defineConfig(webConfig(process.env));
