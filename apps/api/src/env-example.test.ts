import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  APPLICATION_ROLE,
  DEV_DATABASE,
  localDatabaseUrl,
  OWNER_ROLE,
} from '../test-support/local-settings.ts';
import { loadConfig } from './config.ts';

// Read with Node.js's own parser, the one `node --env-file` uses to load the copied `.env`.
const text = readFileSync(join(import.meta.dirname, '..', '..', '..', '.env.example'), 'utf8');
const settings = parseEnv(text);

describe('.env.example', () => {
  it("holds the server's three settings and nothing else", () => {
    expect(Object.keys(settings).sort()).toEqual(['DATABASE_URL', 'PORT', 'PUBLIC_BASE_URL']);
  });

  it('parses with loadConfig', () => {
    const config = loadConfig(settings);

    expect(config.publicBaseUrl).toBe('http://localhost:5173');
    expect(config.port).toBe(3000);
  });

  it("names the application role on the development database, at local-settings.ts's default port", () => {
    expect(settings.DATABASE_URL).toBe(localDatabaseUrl(APPLICATION_ROLE, DEV_DATABASE, {}));
  });

  it("names the web app's development address and the server's port", () => {
    expect(settings.PUBLIC_BASE_URL).toBe('http://localhost:5173');
    expect(settings.PORT).toBe('3000');
  });

  it("does not name the owner role's address", () => {
    expect(text).not.toContain('MIGRATION_DATABASE_URL');
    expect(text).not.toContain(OWNER_ROLE);
  });
});
