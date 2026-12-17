import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workerAppUrl } from './databases.ts';
import { localVideoSettings, type VideoSettings } from './local-settings.ts';

/** A local server a test started; the test closes it when it is done. */
export type TestServer = { url: string; close: () => Promise<void> };

/** The application role's address on this worker's database, at the port `server` listens on. */
async function listen(server: Server): Promise<string> {
  const url = new URL(workerAppUrl());
  await new Promise<void>((resolve) => server.listen(0, url.hostname, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test server reported no port.');
  }
  url.port = String(address.port);
  return url.href;
}

async function startServer(
  onSocket: (socket: Socket, sockets: Socket[]) => void,
): Promise<TestServer> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
    onSocket(socket, sockets);
  });
  const url = await listen(server);
  return {
    url,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** A database address on a port nothing listens on. */
export async function unusedPortUrl(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return url;
}

/** A listener that accepts every connection and never sends a byte; `onConnection` hears each. */
export function neverAnsweringListener(onConnection: () => void = () => {}): Promise<TestServer> {
  return startServer(onConnection);
}

/**
 * A relay to the worker's database that lets the connection and the login through, and at the
 * client's first statement either goes silent for good or closes the connection.
 */
export function databaseRelay(
  atFirstStatement: 'goes silent' | 'closes the connection',
): Promise<TestServer> {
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
        if (atFirstStatement === 'closes the connection') {
          client.destroy();
          upstream.destroy();
          return;
        }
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

/** The video settings of one server a test starts, and the removal of its directory. */
export type TestServerVideo = {
  readonly dir: string;
  readonly settings: VideoSettings;
  readonly remove: () => void;
};

/**
 * A new temporary video directory, and the paths of ffmpeg and ffprobe from this process's
 * environment; throws, naming the setting, when either path is not set. The test calls `remove`
 * once the server has stopped.
 */
export function testServerVideo(): TestServerVideo {
  const dir = mkdtempSync(join(tmpdir(), 'test-server-videos-'));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    return { dir, settings: localVideoSettings(dir, process.env), remove };
  } catch (error) {
    remove();
    throw error;
  }
}

/** The ids of the running processes whose command line names `text`, read from `/proc`. */
export function processesNaming(text: string): number[] {
  return readdirSync('/proc')
    .filter((entry) => /^\d+$/.test(entry))
    .filter((pid) => {
      try {
        return readFileSync(join('/proc', pid, 'cmdline'), 'latin1').includes(text);
      } catch {
        return false;
      }
    })
    .map(Number);
}
