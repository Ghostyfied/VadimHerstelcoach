import { describe, expect, it } from 'vitest';
import { testDependencies } from '../../test-support/dependencies.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { buildApp } from '../app.ts';
import type { Database } from '../db/database.ts';
import type { HandlerSettings } from '../http/routes.ts';

// What the four account routes answer a request with no session: the cases that need no data.
// The app is given no identity lookups — a request with no cookie, or with one that is not a
// token's shape, asks for none — and a database that runs no transaction. Everything that reaches
// data is in `account.routes.int.test.ts`.

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const typedPassword = 'paars-konijn-zingt-41';
const typedCode = '246810';

// Stands in for the database: these tests reach no data, and a request that opened a
// transaction would fail on it. It fakes nothing; it marks that the gate refuses first.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('The stub database runs no transaction.')),
  isReachable: () => Promise.resolve(true),
};

const routes = [
  ['GET', '/api/me', undefined],
  ['PUT', '/api/me/language', { language: 'en' }],
  ['POST', '/api/me/password', { current: typedPassword, next: `${typedPassword}-new` }],
  ['POST', '/api/me/reconfirm', { code: typedCode }],
] as const;

describe.each(routes)('%s %s, with no session', (method, path, body) => {
  it.each([
    ['with no cookie', {}],
    ['with a cookie that is not a token', { Cookie: '__Host-session=not-a-token' }],
  ])(
    'answers not_signed_in %s, and neither repeats nor logs what was sent',
    async (_what, cookie) => {
      const capture = captureLog();
      const { app } = buildApp(testDependencies({ config, db, log: capture.log }));

      const response = await app.request(path, {
        method,
        headers: method === 'GET' ? cookie : { ...fromOwnApp, ...cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

      expect(response.status).toBe(401);
      expect(await errorCodeOf(response.clone())).toBe('not_signed_in');
      const seen = `${await response.text()}\n${JSON.stringify(capture.entries)}`;
      expect(seen).not.toContain(typedPassword);
      expect(seen).not.toContain(typedCode);
    },
  );
});
