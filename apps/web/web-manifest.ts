import { createTranslator } from '@herstelcoach/shared';
import type { Plugin } from 'vite';

const MANIFEST_FILE = 'manifest.webmanifest';

// The brand colour of the style sheets' tokens, written as a hex colour.
const BRAND_COLOUR = '#0f5f66';

function manifestText(): string {
  const name = createTranslator('nl').t('app.title');
  const manifest = {
    name,
    short_name: name,
    lang: 'nl',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: BRAND_COLOUR,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Serves the web app's manifest from the development server and emits it into the build. */
export function webManifest(): Plugin {
  return {
    name: 'herstelcoach:web-manifest',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `/${MANIFEST_FILE}`) {
          next();
          return;
        }
        response.statusCode = 200;
        response.setHeader('Content-Type', 'application/manifest+json');
        response.end(manifestText());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: MANIFEST_FILE, source: manifestText() });
    },
  };
}
