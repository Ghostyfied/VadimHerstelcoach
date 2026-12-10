import react from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'vite';

export function webConfig(env: Record<string, string | undefined>): UserConfig {
  const proxy = { '/api': { target: env.API_URL ?? 'http://127.0.0.1:3000' } };
  return {
    plugins: [react()],
    build: { assetsInlineLimit: 0 },
    server: { proxy },
    preview: {
      proxy,
      headers: { 'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'" },
    },
  };
}

export default defineConfig(webConfig(process.env));
