import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerAppUrl, workerDatabase } from '../../test-support/databases.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  databaseRelay,
  neverAnsweringListener,
  type TestServer,
  unusedPortUrl,
} from '../../test-support/test-servers.ts';
import { createDatabase } from './database.ts';
import { type AppPool, createAppPool } from './pool.ts';

const pools: Pool[] = [];
const servers: TestServer[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

// The server's own pool, with a stop function that must never be called by these tests.
function serverPool(url: string): AppPool {
  const pool = createAppPool(url, captureLog().log, () => {
    throw new Error('The reachability check must not stop the process.');
  });
  pools.push(pool);
  return pool;
}

// A pool without the server's role check and limits, for what the check itself must bound.
function plainPool(url: string, max?: number): AppPool {
  const pool = new Pool({ connectionString: url, max });
  pools.push(pool);
  return pool as AppPool;
}

async function started(server: Promise<TestServer>): Promise<string> {
  const running = await server;
  servers.push(running);
  return running.url;
}

async function timed<T>(promise: Promise<T>): Promise<{ result: T; waited: number }> {
  const started = performance.now();
  const result = await promise;
  return { result, waited: performance.now() - started };
}

describe('isReachable', () => {
  it("resolves true against the worker's database", async () => {
    await expect(workerDatabase().isReachable()).resolves.toBe(true);
  });

  it('resolves false within a few milliseconds for an address nothing listens on', async () => {
    const pool = serverPool(await unusedPortUrl());

    const { result, waited } = await timed(createDatabase(pool).isReachable());

    expect(result).toBe(false);
    // A refused connection answers at once; the bound only tells it apart from the 2-second
    // limit, with room for a loaded machine.
    expect(waited).toBeLessThan(500);
  });

  it('resolves false after 2 seconds for a listener that accepts and never answers, and the pool keeps no connection from it', async () => {
    const pool = serverPool(await started(neverAnsweringListener()));

    const { result, waited } = await timed(createDatabase(pool).isReachable());

    expect(result).toBe(false);
    // The limit is 2 seconds; the margin is for a loaded machine.
    expect(waited).toBeGreaterThanOrEqual(1950);
    expect(waited).toBeLessThan(3000);
    // The connection still opening at the limit is closed by the pool's own 2-second limit
    // on opening one, a moment later.
    await vi.waitFor(() => expect(pool.totalCount).toBe(0), { timeout: 1000 });
  }, 10_000);

  it('resolves false after 2 seconds for a database that stops answering after the login, and closes that connection', async () => {
    // A pool without the server's role check, so that `select 1` is the first statement the
    // relay sees and the one left unanswered.
    const pool = plainPool(await started(databaseRelay('goes silent')));

    const { result, waited } = await timed(createDatabase(pool).isReachable());

    expect(result).toBe(false);
    // The limit is 2 seconds; the margin is for a loaded machine.
    expect(waited).toBeGreaterThanOrEqual(1950);
    expect(waited).toBeLessThan(3000);
    expect(pool.totalCount).toBe(0);
  }, 10_000);

  it('closes a connection that reaches it after the 2 seconds, rather than returning it to the pool', async () => {
    const pool = plainPool(workerAppUrl(), 1);
    const held = await pool.connect();

    let outcome: { result: boolean; waited: number };
    try {
      outcome = await timed(createDatabase(pool).isReachable());
    } finally {
      // The check is still waiting in the pool's queue, so this connection goes to it now.
      held.release();
    }
    const { result, waited } = outcome;

    expect(result).toBe(false);
    expect(waited).toBeGreaterThanOrEqual(1950);
    await vi.waitFor(() => expect(pool.totalCount).toBe(0), { timeout: 1000 });
  }, 10_000);

  it('opens one connection for two calls made at once, and asks again once the check has finished', async () => {
    const pool = serverPool(workerAppUrl());
    const opened = vi.spyOn(pool, 'connect');
    const database = createDatabase(pool);

    const answers = await Promise.all([database.isReachable(), database.isReachable()]);

    expect(answers).toEqual([true, true]);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(pool.totalCount).toBe(1);

    await expect(database.isReachable()).resolves.toBe(true);
    expect(opened).toHaveBeenCalledTimes(2);
  });
});
