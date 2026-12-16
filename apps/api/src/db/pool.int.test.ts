import type { Pool, PoolClient } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  workerAppPool,
  workerAppUrl,
  workerOwnerPool,
  workerOwnerUrl,
} from '../../test-support/databases.ts';
import { APPLICATION_ROLE } from '../../test-support/local-settings.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { databaseRelay, unusedPortUrl } from '../../test-support/test-servers.ts';
import { createAppPool } from './pool.ts';

const pools: Pool[] = [];

function appPool(url: string, stop: () => void = vi.fn()) {
  const capture = captureLog();
  const pool = createAppPool(url, capture.log, stop);
  pools.push(pool);
  return { pool, entries: capture.entries };
}

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

async function backendPid(client: PoolClient): Promise<number> {
  const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
  const pid = rows[0]?.pid;
  if (pid === undefined) {
    throw new Error('The database reported no backend process id.');
  }
  return pid;
}

// The owner role may not signal the application role's sessions, so one application-role session
// ends another, which PostgreSQL allows for sessions of the same role.
async function endSession(pid: number): Promise<void> {
  const { rows } = await workerAppPool().query<{ ended: boolean }>(
    'select pg_terminate_backend($1, 5000) as ended',
    [pid],
  );
  expect(rows).toEqual([{ ended: true }]);
}

async function organisationCount(): Promise<number> {
  const { rows } = await workerOwnerPool().query<{ count: number }>(
    'select count(*)::int as count from organisations',
  );
  return rows[0]?.count ?? -1;
}

describe('createAppPool', () => {
  it('sets a 10-second statement timeout and the same limit for an idle transaction', async () => {
    const { pool } = appPool(workerAppUrl());

    const statement = await pool.query('show statement_timeout');
    const idleTransaction = await pool.query('show idle_in_transaction_session_timeout');

    expect(statement.rows).toEqual([{ statement_timeout: '10s' }]);
    expect(idleTransaction.rows).toEqual([{ idle_in_transaction_session_timeout: '10s' }]);
  });

  it('gives up on a query that the database has not answered after 12 seconds', () => {
    const { pool } = appPool(workerAppUrl());

    expect(pool.options.query_timeout).toBe(12_000);
  });

  it('hands out at most 10 connections, and refuses an 11th caller after 2 seconds', async () => {
    const { pool } = appPool(workerAppUrl());
    const held = await Promise.all(Array.from({ length: 10 }, () => pool.connect()));
    try {
      const started = performance.now();
      await expect(pool.connect()).rejects.toThrow('timeout exceeded when trying to connect');
      const waited = performance.now() - started;

      expect(pool.totalCount).toBe(10);
      // The margin covers the timer's own lateness on a busy machine.
      expect(waited).toBeGreaterThanOrEqual(1950);
      expect(waited).toBeLessThan(3000);
    } finally {
      for (const client of held) {
        client.release();
      }
    }
  }, 10_000);
});

describe('the connection gate', () => {
  it("hands out connections on the application role's address", async () => {
    const stop = vi.fn();
    const { pool } = appPool(workerAppUrl(), stop);

    const { rows } = await pool.query('select current_user as role');

    expect(rows).toEqual([{ role: APPLICATION_ROLE }]);
    expect(stop).not.toHaveBeenCalled();
  });

  it("calls the stop function at the first connection on the owner role's address, and runs no statement of the caller", async () => {
    const stop = vi.fn();
    const { pool, entries } = appPool(workerOwnerUrl(), stop);

    await expect(
      pool.query("insert into organisations (name) values ('Praktijk Nooit')"),
    ).rejects.toThrow();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(entries).toEqual([{ event: 'database role refused' }]);
    expect(await organisationCount()).toBe(0);
  });

  it('exits the process with a failure status when no stop function is given', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      const pool = createAppPool(workerOwnerUrl(), captureLog().log);
      pools.push(pool);

      await expect(pool.query('select 1')).rejects.toThrow();

      expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    } finally {
      exit.mockRestore();
    }
  });

  it('gives up on a database that stops answering its question, without calling the stop function', async () => {
    const stop = vi.fn();
    const relay = await databaseRelay('goes silent');
    try {
      const { pool, entries } = appPool(relay.url, stop);
      // Not Date.now(): the machine's clock can be set back while the test waits.
      const started = performance.now();

      await expect(pool.query('select 1')).rejects.toThrow('Query read timeout');

      // The limit is 2 seconds; the margin is for a loaded machine.
      const waited = performance.now() - started;
      expect(waited).toBeGreaterThanOrEqual(1950);
      expect(waited).toBeLessThan(6000);
      expect(stop).not.toHaveBeenCalled();
      expect(entries).not.toContainEqual({ event: 'database role refused' });
      expect(pool.totalCount).toBe(0);
    } finally {
      await relay.close();
    }
  }, 15_000);

  it('rejects the caller and does not call the stop function when nothing listens at the address', async () => {
    const stop = vi.fn();
    const { pool } = appPool(await unusedPortUrl(), stop);

    await expect(pool.query('select 1')).rejects.toMatchObject({ code: 'ECONNREFUSED' });

    expect(stop).not.toHaveBeenCalled();
  });
});

describe('an error on a connection', () => {
  it('is logged by its class only when the connection is idle, and the pool still works', async () => {
    const { pool, entries } = appPool(workerAppUrl());
    const client = await pool.connect();
    const pid = await backendPid(client);
    client.release();

    await endSession(pid);

    await vi.waitFor(() => expect(entries).toEqual([connectionError('DatabaseError')]));
    const { rows } = await pool.query('select 1 as answer');
    expect(rows).toEqual([{ answer: 1 }]);
  });

  it('is logged by its class only when the connection is in use, and holds no statement text', async () => {
    const { pool, entries } = appPool(workerAppUrl());
    const client = await pool.connect();
    try {
      const pid = await backendPid(client);
      await client.query('begin');

      const failed = expect(
        client.query("select pg_sleep(5), 'statement-marker' as marker"),
      ).rejects.toThrow();
      await endSession(pid);

      await failed;
      // Still checked out: the error reaches the connection while a caller holds it.
      await vi.waitFor(() => expect(entries).toEqual([connectionError('Error')]));
    } finally {
      client.release(true);
    }
    const logged = JSON.stringify(entries);
    expect(logged).not.toMatch(/statement-marker|pg_sleep|terminat/);
    const { rows } = await pool.query('select 1 as answer');
    expect(rows).toEqual([{ answer: 1 }]);
  });
});

function connectionError(className: string) {
  return { event: 'database connection error', error: className };
}
