import { connect, createServer, type Server, type Socket } from 'node:net';
import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerAppUrl, workerDatabase } from '../../test-support/databases.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { createDatabase } from './database.ts';
import { createAppPool } from './pool.ts';

const pools: Pool[] = [];
const servers: { close: () => Promise<void> }[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

// The server's own pool, with a stop function that must never be called by these tests.
function serverPool(url: string): Pool {
  const pool = createAppPool(url, captureLog().log, () => {
    throw new Error('The reachability check must not stop the process.');
  });
  pools.push(pool);
  return pool;
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test server reported no port.');
  }
  const url = new URL(workerAppUrl());
  url.port = String(address.port);
  return url.href;
}

/** Starts a test server, registered to be closed after the test, with its open sockets. */
async function startServer(onSocket: (socket: Socket, sockets: Socket[]) => void): Promise<string> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
    onSocket(socket, sockets);
  });
  const url = await listen(server);
  servers.push({
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  });
  return url;
}

async function unusedPortUrl(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return url;
}

/** A listener that accepts every connection and never sends a byte. */
function neverAnsweringListener(): Promise<string> {
  return startServer(() => {});
}

/**
 * A relay to the database that goes silent once the client sends its first statement: the
 * connection and the login succeed, and nothing answers after that.
 */
function databaseThatStopsAnswering(): Promise<string> {
  const database = new URL(workerAppUrl());
  return startServer((client, sockets) => {
    const upstream = connect(Number(database.port), database.hostname);
    sockets.push(upstream);
    upstream.on('error', () => {});
    let silent = false;
    client.on('data', (chunk) => {
      // 'Q' opens a simple query in PostgreSQL's wire protocol
      // (https://www.postgresql.org/docs/16/protocol-message-formats.html).
      if (chunk[0] === 0x51) {
        silent = true;
      }
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      if (!silent) {
        client.write(chunk);
      }
    });
  });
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
    const pool = serverPool(await neverAnsweringListener());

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
    const pool = new Pool({ connectionString: await databaseThatStopsAnswering() });
    pools.push(pool);

    const { result, waited } = await timed(createDatabase(pool).isReachable());

    expect(result).toBe(false);
    // The limit is 2 seconds; the margin is for a loaded machine.
    expect(waited).toBeGreaterThanOrEqual(1950);
    expect(waited).toBeLessThan(3000);
    expect(pool.totalCount).toBe(0);
  }, 10_000);

  it('closes a connection that reaches it after the 2 seconds, rather than returning it to the pool', async () => {
    const pool = new Pool({ connectionString: workerAppUrl(), max: 1 });
    pools.push(pool);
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
