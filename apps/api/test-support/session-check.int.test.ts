import { describe, expect, it } from 'vitest';
import { newToken } from '../src/access/tokens.ts';
import { testClock } from './clock.ts';
import { workerDatabaseName } from './databases.ts';
import { makeAccount, makeSession, twoOrganisations } from './factories.ts';
import { DEV_DATABASE } from './local-settings.ts';
import { sessionLetsIn } from './session-check.ts';

const start = new Date('2026-12-11T09:00:00.000Z');
const expiresAt = new Date('2027-01-01T00:00:00.000Z');

describe("sessionLetsIn, on this worker's database", () => {
  it('lets in the token of a live session, and refuses the token of an ended one', async () => {
    const [organisation] = await twoOrganisations();
    const account = await makeAccount(organisation, { role: 'client' });
    const live = await makeSession(account, { expiresAt });
    const ended = await makeSession(account, { expiresAt, endedAt: new Date(start.getTime() - 1) });
    const database = workerDatabaseName(process.env.VITEST_POOL_ID);

    expect(await sessionLetsIn(database, live.token, testClock(start))).toBe(true);
    expect(await sessionLetsIn(database, ended.token, testClock(start))).toBe(false);
  });

  it('judges the session by the clock it is given: refused at its expiry', async () => {
    const [organisation] = await twoOrganisations();
    const account = await makeAccount(organisation, { role: 'practitioner' });
    const live = await makeSession(account, { expiresAt });
    const database = workerDatabaseName(process.env.VITEST_POOL_ID);

    expect(await sessionLetsIn(database, live.token, testClock(expiresAt))).toBe(false);
  });

  it('refuses a token that names no session', async () => {
    const database = workerDatabaseName(process.env.VITEST_POOL_ID);

    expect(await sessionLetsIn(database, newToken(), testClock(start))).toBe(false);
  });

  it.each(['postgres', DEV_DATABASE, 'herstelcoach_test_5'])(
    'refuses the database %s, which is none of the local test databases',
    async (database) => {
      await expect(sessionLetsIn(database, newToken(), testClock(start))).rejects.toThrow(
        `The session check runs only on a local test database, not "${database}".`,
      );
    },
  );
});
