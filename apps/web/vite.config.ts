import react from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'vite';

const localHosts = ['127.0.0.1', 'localhost', '[::1]'];

function apiUrl(value: string | undefined): string {
  if (value === undefined || value === '') {
    return 'http://127.0.0.1:3000';
  }
  const url = URL.parse(value);
  if (url?.protocol !== 'http:' || !localHosts.includes(url.hostname)) {
    throw new Error('API_URL must be an http address on this machine');
  }
  return value;
}

export function webConfig(env: Record<string, string | undefined>): UserConfig {
  const proxy = { '/api': { target: apiUrl(env.API_URL) } };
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
