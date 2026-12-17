import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { type FileHandle, open, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFiles, until } from '../../test-support/video-files.ts';
import { mintOrganisationRef, type OrganisationRef } from '../db/organisation-ref.ts';
import { VideoTooLargeError } from '../errors.ts';
import { createVideoStore, type Upload, type VideoStore } from './video-store.ts';

// Node's own randomUUID, through a spy that calls it unless a test asks once for a name it chose:
// the one way to make the store pick an upload folder's name that already exists.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

// Node's own stat, through a spy that calls it unless a test stands in for one answer: the one way
// to put incoming/ on another file system without mounting one, which takes privileges.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let root: string;
let dir: string;
let store: VideoStore;
let organisationId: string;
let organisation: OrganisationRef;
let otherId: string;
let other: OrganisationRef;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'video-store-'));
  dir = join(root, 'videos');
  mkdirSync(dir);
  store = createVideoStore(dir);
  organisationId = randomUUID();
  organisation = mintOrganisationRef(organisationId);
  otherId = randomUUID();
  other = mintOrganisationRef(otherId);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(stat).mockReset();
  // Drops a name a test asked for and did not use; the spy calls Node's randomUUID again.
  vi.mocked(randomUUID).mockReset();
  // A test may have left a folder without write permission.
  for (const path of [dir, join(dir, 'incoming'), join(dir, organisationId)]) {
    if (existsSync(path) && !lstatSync(path).isSymbolicLink()) {
      chmodSync(path, 0o700);
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);

/** A body that sends `chunks` and ends. */
function bodyOf(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(bytes(chunk));
      }
      controller.close();
    },
  });
}

/** A body that sends `first` and then nothing, until it is cancelled. */
function stallingBody(first: string): {
  body: ReadableStream<Uint8Array>;
  cancelled: () => boolean;
} {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes(first));
    },
    cancel() {
      cancelled = true;
    },
  });
  return { body, cancelled: () => cancelled };
}

const incoming = (): string => join(dir, 'incoming');
const incomingEntries = (): string[] => readdirSync(incoming());
const videoPath = (id: string, videoId: string): string => join(dir, id, `${videoId}.mp4`);
const never = (): AbortSignal => new AbortController().signal;
const timedOut = { name: 'AbortError', cause: { message: 'No byte arrived in time.' } };
const contentOf = async (stream: Readable | undefined): Promise<string> =>
  stream === undefined ? 'no stream' : text(stream);

/** Receives `content` and places it, as a conversion's result, as `videoId` of `ref`. */
async function stored(ref: OrganisationRef, videoId: string, content: string): Promise<void> {
  const upload = await store.receive(bodyOf(content), 1000, never());
  writeFileSync(upload.output, content);
  await store.place(upload, ref, videoId);
  await store.discard(upload);
}

/** The files under `path` this process holds open. */
const openUnder = (path: string): string[] => openFiles(path, { under: true });

/** Lets real time pass while timers are fake: I/O and promises settle, no timer runs. */
async function settle(ms: number): Promise<void> {
  const startedAt = performance.now();
  await until(() => performance.now() - startedAt >= ms);
}

/** Whether `promise` has settled, followed from now on. */
function settledOf(promise: Promise<unknown>): () => boolean {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return () => settled;
}

/** What the one upload folder's input holds; nothing while there is no such file. */
function onlyInput(): string | undefined {
  const [id] = existsSync(incoming()) ? incomingEntries() : [];
  const input = join(incoming(), id ?? '', 'input');
  return id !== undefined && existsSync(input) ? readFileSync(input, 'utf8') : undefined;
}

/** Every path under the video directory, relative to it, folders included. */
function everything(): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();
}

describe('checkWritable', () => {
  it('makes incoming/ in a directory without it, and leaves it empty', async () => {
    expect(await store.checkWritable()).toBe(true);

    expect(readdirSync(dir)).toEqual(['incoming']);
    expect(lstatSync(incoming()).isDirectory()).toBe(true);
    expect(incomingEntries()).toEqual([]);
  });

  it('answers true again when incoming/ exists, and leaves what it holds', async () => {
    mkdirSync(join(incoming(), 'an-upload'), { recursive: true });

    expect(await store.checkWritable()).toBe(true);

    expect(incomingEntries()).toEqual(['an-upload']);
  });

  it('answers false for a missing directory, and makes nothing', async () => {
    const missing = join(root, 'missing');

    expect(await createVideoStore(missing).checkWritable()).toBe(false);

    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(root)).toEqual(['videos']);
  });

  it('answers false for a directory that is a file', async () => {
    const file = join(root, 'a-file');
    writeFileSync(file, '');

    expect(await createVideoStore(file).checkWritable()).toBe(false);
  });

  it('answers false when incoming/ is a symbolic link to a folder, and makes nothing there', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, incoming());

    expect(await store.checkWritable()).toBe(false);

    expect(readdirSync(elsewhere)).toEqual([]);
  });

  // Without write permission root still writes, so these mean nothing when the tests run as root.
  it.skipIf(process.getuid?.() === 0)(
    'probes inside incoming/: answers false when only incoming/ cannot be written',
    async () => {
      mkdirSync(incoming());
      chmodSync(incoming(), 0o500);

      expect(await store.checkWritable()).toBe(false);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'answers false when the directory cannot be written',
    async () => {
      chmodSync(dir, 0o500);

      expect(await store.checkWritable()).toBe(false);

      expect(readdirSync(dir)).toEqual([]);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'answers false when the directory cannot be written though incoming/ can, and makes nothing',
    async () => {
      mkdirSync(incoming());
      chmodSync(dir, 0o500);

      expect(await store.checkWritable()).toBe(false);

      expect(readdirSync(dir)).toEqual(['incoming']);
      expect(incomingEntries()).toEqual([]);
    },
  );

  it('answers false when incoming/ is on another file system than the directory', async () => {
    mkdirSync(incoming());
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    // Stands in for incoming/ being a mount point: its stat answers another device.
    vi.mocked(stat).mockImplementation((async (path: string) => {
      const real = await actual.stat(path);
      return path === incoming() ? { ...real, dev: real.dev + 1 } : real;
    }) as typeof stat);

    expect(await store.checkWritable()).toBe(false);

    expect(vi.mocked(stat).mock.calls.map(([path]) => path)).toContain(incoming());
  });
});

describe('clearIncoming', () => {
  it('removes the upload folders and the probe folders a killed start left', async () => {
    await store.checkWritable();
    const upload = await store.receive(bodyOf('half a video'), 1000, never());
    writeFileSync(upload.output, 'part of a conversion');
    mkdirSync(join(incoming(), 'start-check-a1B2c3'));

    await store.clearIncoming();

    expect(existsSync(upload.folder)).toBe(false);
    expect(incomingEntries()).toEqual([]);
  });

  it('leaves alone every name in incoming/ the store does not make', async () => {
    await store.checkWritable();
    const foreign = [
      'stray',
      randomUUID().toUpperCase(),
      `${randomUUID()}.mp4`,
      `x${randomUUID()}`,
      'xstart-check-a1b2c3',
      'start-check-a1b2c',
      'start-check-a1b2c3d',
      'start-check-a1-b2c',
    ];
    for (const name of foreign) {
      writeFileSync(join(incoming(), name), 'kept');
    }

    await store.clearIncoming();

    expect(incomingEntries().sort()).toEqual([...foreign].sort());
  });

  it("leaves the organisations' folders as they are", async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, 'a video');

    await store.clearIncoming();

    expect(readFileSync(videoPath(organisationId, videoId), 'utf8')).toBe('a video');
  });

  it('removes a symbolic link in incoming/ named as an upload, not what it points to', async () => {
    await store.checkWritable();
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'kept'), 'kept');
    symlinkSync(elsewhere, join(incoming(), randomUUID()));

    await store.clearIncoming();

    expect(incomingEntries()).toEqual([]);
    expect(readdirSync(elsewhere)).toEqual(['kept']);
  });

  it('leaves an incoming/ that is a symbolic link alone, and what it points to', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'kept'), 'kept');
    symlinkSync(elsewhere, incoming());

    await store.clearIncoming();

    expect(lstatSync(incoming()).isSymbolicLink()).toBe(true);
    expect(readdirSync(elsewhere)).toEqual(['kept']);
  });

  it('does nothing when incoming/ does not exist', async () => {
    await store.clearIncoming();

    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('receive', () => {
  it('writes the body into incoming/<random uuid>/, and names the folder and its two files', async () => {
    const upload = await store.receive(bodyOf('a vid', 'eo'), 1000, never());

    expect(upload.id).toMatch(uuidPattern);
    expect(upload.folder).toBe(join(incoming(), upload.id));
    expect(incomingEntries()).toEqual([upload.id]);
    expect(readdirSync(upload.folder)).toEqual(['input']);
    expect(upload.input).toBe(join(upload.folder, 'input'));
    expect(readFileSync(upload.input, 'utf8')).toBe('a video');
    expect(upload.output).toBe(join(upload.folder, 'output.mp4'));
  });

  it('takes a body of exactly the limit', async () => {
    const upload = await store.receive(bodyOf('12345', '67890'), 10, never());

    expect(readFileSync(upload.input, 'utf8')).toBe('1234567890');
  });

  it('refuses a body one byte over the limit with video_too_large, and removes its folder', async () => {
    await expect(store.receive(bodyOf('12345', '678901'), 10, never())).rejects.toBeInstanceOf(
      VideoTooLargeError,
    );

    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('removes its folder when the body is aborted part-way, and cancels the body', async () => {
    const abort = new AbortController();
    const { body, cancelled } = stallingBody('the first part');

    const received = store.receive(body, 1000, abort.signal);
    await vi.waitFor(() => {
      expect(incomingEntries()).toHaveLength(1);
      expect(readdirSync(join(incoming(), incomingEntries()[0] ?? ''))).toEqual(['input']);
    });
    abort.abort();

    await expect(received).rejects.toMatchObject({ name: 'AbortError' });
    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
    expect(cancelled()).toBe(true);
  });

  it('makes nothing for a body already aborted', async () => {
    await store.checkWritable();

    await expect(store.receive(bodyOf('a video'), 1000, AbortSignal.abort())).rejects.toMatchObject(
      { name: 'AbortError' },
    );

    expect(incomingEntries()).toEqual([]);
  });

  it('removes its folder when the body fails', async () => {
    const failing = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes('the first part'));
        controller.error(new Error('connection reset'));
      },
    });

    await expect(store.receive(failing, 1000, never())).rejects.toThrow('connection reset');

    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it.each([
    [
      'locked by a reader',
      async () => {
        const body = bodyOf('a video');
        body.getReader();
        return body;
      },
    ],
    [
      'already read',
      async () => {
        const body = bodyOf('a video');
        await new Response(body).arrayBuffer();
        return body;
      },
    ],
  ])('refuses a body %s at once, and removes its folder', async (_what, made) => {
    const body = await made();

    await expect(store.receive(body, 1000, never())).rejects.toMatchObject({
      code: 'ERR_INVALID_STATE',
    });

    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('refuses an incoming/ that is a symbolic link, and writes nothing through it', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, incoming());

    await expect(store.receive(bodyOf('a video'), 1000, never())).rejects.toMatchObject({
      code: 'EEXIST',
    });

    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('gives up a body that sends nothing for its idle time, cancels it and removes its folder', async () => {
    const idleMs = 150;
    const { body, cancelled } = stallingBody('the first part');

    const startedAt = performance.now();
    await expect(store.receive(body, 1000, never(), idleMs)).rejects.toMatchObject(timedOut);
    const tookMs = performance.now() - startedAt;

    expect(tookMs).toBeGreaterThanOrEqual(idleMs - 20);
    expect(cancelled()).toBe(true);
    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('gives up a body after 60 seconds without a byte by default, and not a moment before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { body, cancelled } = stallingBody('the first part');

    const received = store.receive(body, 1000, never());
    const settled = settledOf(received);
    await until(() => vi.getTimerCount() === 1 && onlyInput() === 'the first part');
    vi.advanceTimersByTime(59_999);
    await settle(50);

    expect(settled()).toBe(false);
    expect(cancelled()).toBe(false);

    vi.advanceTimersByTime(1);

    await expect(received).rejects.toMatchObject(timedOut);
    expect(cancelled()).toBe(true);
    expect(incomingEntries()).toEqual([]);
  });

  it('keeps a body whose bytes arrive slowly, each within the idle time, longer in all', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let sender: ReadableStreamDefaultController<Uint8Array> | undefined;
    const slow = new ReadableStream<Uint8Array>({
      start(controller) {
        sender = controller;
      },
    });

    const received = store.receive(slow, 1000, never());
    const settled = settledOf(received);
    await until(() => vi.getTimerCount() === 1);
    // Three bytes 50 seconds apart: 150 seconds in all, against an idle time of 60.
    for (const sent of ['1', '12', '123']) {
      vi.advanceTimersByTime(50_000);
      sender?.enqueue(bytes(sent.slice(-1)));
      await until(() => onlyInput() === sent);
    }
    sender?.close();

    const upload = await received;
    expect(settled()).toBe(true);
    expect(readFileSync(upload.input, 'utf8')).toBe('123');
  });

  it('refuses a folder name that already exists, and leaves that folder as it was', async () => {
    const taken = randomUUID();
    mkdirSync(join(incoming(), taken), { recursive: true });
    writeFileSync(join(incoming(), taken, 'input'), 'an earlier upload');
    vi.mocked(randomUUID).mockReturnValueOnce(taken);

    await expect(store.receive(bodyOf('a video'), 1000, never())).rejects.toMatchObject({
      code: 'EEXIST',
    });

    expect(incomingEntries()).toEqual([taken]);
    expect(readFileSync(join(incoming(), taken, 'input'), 'utf8')).toBe('an earlier upload');
  });
});

describe('place', () => {
  it("moves the upload's output to <dir>/<organisation id>/<video id>.mp4", async () => {
    const videoId = randomUUID();
    const upload = await store.receive(bodyOf('as received'), 1000, never());
    writeFileSync(upload.output, 'as converted');

    await store.place(upload, organisation, videoId);

    expect(readFileSync(videoPath(organisationId, videoId), 'utf8')).toBe('as converted');
    expect(readdirSync(upload.folder)).toEqual(['input']);
  });

  it('refuses to place into an organisation folder that is a symbolic link', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(dir, organisationId));
    const upload = await store.receive(bodyOf('a video'), 1000, never());
    writeFileSync(upload.output, 'a video');

    await expect(store.place(upload, organisation, randomUUID())).rejects.toMatchObject({
      code: 'EEXIST',
    });

    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('replaces a symbolic link planted where the video goes, and writes nothing through it', async () => {
    const videoId = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'kept');
    mkdirSync(join(dir, organisationId));
    symlinkSync(target, videoPath(organisationId, videoId));
    const upload = await store.receive(bodyOf('as received'), 1000, never());
    writeFileSync(upload.output, 'as converted');

    await store.place(upload, organisation, videoId);

    expect(lstatSync(videoPath(organisationId, videoId)).isFile()).toBe(true);
    expect(readFileSync(videoPath(organisationId, videoId), 'utf8')).toBe('as converted');
    expect(readFileSync(target, 'utf8')).toBe('kept');
  });

  it("keeps an upper-case organisation id's files in the lower-case folder, the same for either case", async () => {
    const upper = 'ABCDEF01-2345-4678-9ABC-DEF012345678';
    const videoId = randomUUID();

    await stored(mintOrganisationRef(upper), videoId, 'a video');

    expect(readdirSync(dir).filter((name) => name !== 'incoming')).toEqual([upper.toLowerCase()]);
    const opened = await store.open(mintOrganisationRef(upper.toLowerCase()), videoId);
    expect(await contentOf(opened?.stream)).toBe('a video');
  });

  it('keeps an upper-case video id under its lower-case name', async () => {
    const videoId = randomUUID();

    await stored(organisation, videoId.toUpperCase(), 'a video');

    expect(readdirSync(join(dir, organisationId))).toEqual([`${videoId}.mp4`]);
    const opened = await store.open(organisation, videoId);
    expect(await contentOf(opened?.stream)).toBe('a video');
  });
});

describe('the modes of what the store writes', () => {
  const modeOf = (path: string): number => statSync(path).mode & 0o777;
  // The usual umask, which lets others read: a mode the store does not set itself shows, whatever
  // the umask of the machine running the tests.
  let umaskBefore: number;
  beforeAll(() => {
    umaskBefore = process.umask(0o022);
  });
  afterAll(() => {
    process.umask(umaskBefore);
  });

  it('keeps an upload from other users: incoming/ and its folder 0700, the received file 0600', async () => {
    const upload = await store.receive(bodyOf('as received'), 1000, never());

    expect(modeOf(incoming())).toBe(0o700);
    expect(modeOf(upload.folder)).toBe(0o700);
    expect(modeOf(upload.input)).toBe(0o600);
  });

  it('places a converted file readable by others as 0600, in an organisation folder of 0700', async () => {
    const videoId = randomUUID();
    const upload = await store.receive(bodyOf('as received'), 1000, never());
    // As ffmpeg leaves its output under a usual umask: readable by every user.
    writeFileSync(upload.output, 'as converted');
    chmodSync(upload.output, 0o644);

    await store.place(upload, organisation, videoId);

    expect(modeOf(videoPath(organisationId, videoId))).toBe(0o600);
    expect(modeOf(join(dir, organisationId))).toBe(0o700);
  });

  it('leaves an organisation folder that exists with a wider mode as it is, and writes 0600 in it', async () => {
    const videoId = randomUUID();
    mkdirSync(join(dir, organisationId));
    chmodSync(join(dir, organisationId), 0o755);

    await stored(organisation, videoId, 'a video');

    expect(modeOf(join(dir, organisationId))).toBe(0o755);
    expect(modeOf(videoPath(organisationId, videoId))).toBe(0o600);
  });

  it('writes a copy as 0600', async () => {
    const from = randomUUID();
    const to = randomUUID();
    await stored(organisation, from, 'the original');

    await store.copy(organisation, from, to);

    expect(modeOf(videoPath(organisationId, to))).toBe(0o600);
  });
});

describe('open', () => {
  it('opens a placed video: its size and a stream of the whole file', async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');

    const opened = await store.open(organisation, videoId);

    expect(opened?.size).toBe(10);
    expect(await contentOf(opened?.stream)).toBe('0123456789');
  });

  it('opens the part the range asks for, given the size', async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');
    const sizes: number[] = [];

    const opened = await store.open(organisation, videoId, (size) => {
      sizes.push(size);
      return { start: 2, end: 5 };
    });

    expect(sizes).toEqual([10]);
    expect(opened?.size).toBe(10);
    expect(await contentOf(opened?.stream)).toBe('2345');
  });

  it.each([
    ['the first byte', { start: 0, end: 0 }, '0'],
    ['the last byte', { start: 9, end: 9 }, '9'],
    ['the whole file', { start: 0, end: 9 }, '0123456789'],
  ])('opens a range of %s', async (_what, range, part) => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');

    const opened = await store.open(organisation, videoId, () => range);

    expect(opened?.size).toBe(10);
    expect(await contentOf(opened?.stream)).toBe(part);
  });

  it('opens a file of no bytes: size 0, and an empty stream when the range answers none', async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '');
    const sizes: number[] = [];

    const opened = await store.open(organisation, videoId, (size) => {
      sizes.push(size);
      return undefined;
    });

    expect(sizes).toEqual([0]);
    expect(opened?.size).toBe(0);
    expect(await contentOf(opened?.stream)).toBe('');
  });

  it('opens the whole file when the range answers none', async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');

    const opened = await store.open(organisation, videoId, () => undefined);

    expect(await contentOf(opened?.stream)).toBe('0123456789');
  });

  it.each([
    ['ends beyond the file', { start: 2, end: 10 }],
    ['ends before it starts', { start: 5, end: 4 }],
    ['starts before the file', { start: -1, end: 4 }],
    ['is not in whole bytes', { start: 0.5, end: 4 }],
  ])('refuses a range that %s', async (_what, range) => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');

    await expect(store.open(organisation, videoId, () => range)).rejects.toThrow(
      'The range is not within the file.',
    );
    expect(openUnder(dir)).toEqual([]);
  });

  it('answers nothing for a video with no file', async () => {
    expect(await store.open(organisation, randomUUID())).toBeUndefined();
  });

  it('answers nothing for a symbolic link planted where a video would be, and reads nothing through it', async () => {
    const videoId = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'not a video');
    mkdirSync(join(dir, organisationId));
    symlinkSync(target, videoPath(organisationId, videoId));
    const range = vi.fn(() => undefined);

    expect(await store.open(organisation, videoId, range)).toBeUndefined();
    expect(range).not.toHaveBeenCalled();
  });

  it('answers nothing for a folder or a named pipe where a video would be', async () => {
    const folderId = randomUUID();
    const pipeId = randomUUID();
    mkdirSync(videoPath(organisationId, folderId), { recursive: true });
    execFileSync('mkfifo', [videoPath(organisationId, pipeId)]);

    expect(await store.open(organisation, folderId)).toBeUndefined();
    expect(await store.open(organisation, pipeId)).toBeUndefined();
  });

  it("answers nothing when the organisation's folder is a symbolic link to another's", async () => {
    const videoId = randomUUID();
    await stored(other, videoId, "the other's video");
    symlinkSync(join(dir, otherId), join(dir, organisationId));

    expect(await store.open(organisation, videoId)).toBeUndefined();
  });
});

describe('size', () => {
  it("answers a placed video's size, and holds nothing open", async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, '0123456789');

    expect(await store.size(organisation, videoId)).toBe(10);
    expect(openUnder(dir)).toEqual([]);
  });

  it('answers nothing for a video with no file', async () => {
    expect(await store.size(organisation, randomUUID())).toBeUndefined();
  });

  it('answers nothing for a symbolic link planted where a video would be, and opens nothing through it', async () => {
    const videoId = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'not a video');
    mkdirSync(join(dir, organisationId));
    symlinkSync(target, videoPath(organisationId, videoId));

    expect(await store.size(organisation, videoId)).toBeUndefined();
    expect(openUnder(root)).toEqual([]);
  });

  it('answers nothing for a folder or a named pipe where a video would be, and holds nothing open', async () => {
    const folderId = randomUUID();
    const pipeId = randomUUID();
    mkdirSync(videoPath(organisationId, folderId), { recursive: true });
    execFileSync('mkfifo', [videoPath(organisationId, pipeId)]);

    expect(await store.size(organisation, folderId)).toBeUndefined();
    expect(await store.size(organisation, pipeId)).toBeUndefined();
    expect(openUnder(dir)).toEqual([]);
  });

  it("answers nothing when the organisation's folder is a symbolic link to another's", async () => {
    const videoId = randomUUID();
    await stored(other, videoId, "the other's video");
    symlinkSync(join(dir, otherId), join(dir, organisationId));

    expect(await store.size(organisation, videoId)).toBeUndefined();
  });
});

describe('copy', () => {
  it("copies a video to a new video id in the same organisation's folder, as a separate file", async () => {
    const from = randomUUID();
    const to = randomUUID();
    await stored(organisation, from, 'the original');

    await store.copy(organisation, from, to);

    expect(readFileSync(videoPath(organisationId, to), 'utf8')).toBe('the original');
    await store.remove(organisation, from);
    expect(readFileSync(videoPath(organisationId, to), 'utf8')).toBe('the original');
    expect(incomingEntries()).toEqual([]);
  });

  it("leaves nothing in the organisation's folder, and no upload folder, when the copy fails after writing", async () => {
    const from = randomUUID();
    const to = randomUUID();
    await stored(organisation, from, 'the original');
    // A folder where the copy would go: the copy is written in full, and moving it there fails.
    mkdirSync(videoPath(organisationId, to));

    await expect(store.copy(organisation, from, to)).rejects.toMatchObject({ code: 'EISDIR' });

    expect(readdirSync(join(dir, organisationId)).sort()).toEqual(
      [`${from}.mp4`, `${to}.mp4`].sort(),
    );
    expect(readdirSync(videoPath(organisationId, to))).toEqual([]);
    expect(incomingEntries()).toEqual([]);
  });

  it("leaves nothing in the organisation's folder when reading the original fails part-way, and writes the copy only in an upload folder", async () => {
    const from = randomUUID();
    const to = randomUUID();
    mkdirSync(join(dir, organisationId));
    // Read in chunks of 64 KiB: the third read comes after the first chunk is written.
    writeFileSync(videoPath(organisationId, from), Buffer.alloc(300_000, 1));
    const probe = await open(videoPath(organisationId, from));
    const fileHandle: FileHandle = Object.getPrototypeOf(probe);
    await probe.close();
    const read = fileHandle.read;
    let reads = 0;
    let seen: { destination: boolean; uploads: string[]; written: number } | undefined;
    // Stands in for a disk that fails a read part-way through the original, which a real file
    // system cannot be made to do without privileges: every handle's third read fails.
    vi.spyOn(fileHandle, 'read').mockImplementation(function (
      this: FileHandle,
      ...args: unknown[]
    ) {
      reads += 1;
      if (reads === 3) {
        const uploads = incomingEntries().flatMap((id) =>
          readdirSync(join(incoming(), id)).map((name) => join(id, name)),
        );
        seen = {
          destination: existsSync(videoPath(organisationId, to)),
          uploads,
          written: uploads.reduce((sum, path) => sum + statSync(join(incoming(), path)).size, 0),
        };
        return Promise.reject(Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' }));
      }
      return Reflect.apply(read, this, args);
    } as FileHandle['read']);

    await expect(store.copy(organisation, from, to)).rejects.toMatchObject({ code: 'EIO' });

    expect(seen?.destination).toBe(false);
    expect(seen?.uploads).toEqual([expect.stringMatching(/^[0-9a-f-]{36}\/output\.mp4$/)]);
    expect(seen?.written).toBeGreaterThan(0);
    expect(readdirSync(join(dir, organisationId))).toEqual([`${from}.mp4`]);
    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('leaves no open file and no upload folder when the stream of the original cannot be made', async () => {
    const from = randomUUID();
    const to = randomUUID();
    await stored(organisation, from, 'the original');
    const probe = await open(videoPath(organisationId, from));
    const fileHandle: FileHandle = Object.getPrototypeOf(probe);
    await probe.close();
    const createReadStream = fileHandle.createReadStream;
    let made = 0;
    // Stands in for making a read stream that throws at once, as Node does for a handle it will
    // not stream from, which the store's own open handle cannot be brought to: the first call
    // throws, every other passes through to Node's own.
    vi.spyOn(fileHandle, 'createReadStream').mockImplementation(function (
      this: FileHandle,
      ...args: unknown[]
    ) {
      made += 1;
      if (made === 1) {
        throw Object.assign(new Error('The stream cannot be made.'), { code: 'ERR_INVALID_STATE' });
      }
      return Reflect.apply(createReadStream, this, args);
    } as FileHandle['createReadStream']);

    await expect(store.copy(organisation, from, to)).rejects.toMatchObject({
      code: 'ERR_INVALID_STATE',
    });

    expect(made).toBe(1);
    expect(readdirSync(join(dir, organisationId))).toEqual([`${from}.mp4`]);
    expect(incomingEntries()).toEqual([]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('replaces a symbolic link planted where the copy goes, and writes nothing through it', async () => {
    const from = randomUUID();
    const to = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'kept');
    await stored(organisation, from, 'the original');
    symlinkSync(target, videoPath(organisationId, to));

    await store.copy(organisation, from, to);

    expect(lstatSync(videoPath(organisationId, to)).isFile()).toBe(true);
    expect(readFileSync(videoPath(organisationId, to), 'utf8')).toBe('the original');
    expect(readFileSync(target, 'utf8')).toBe('kept');
  });

  it('refuses an incoming/ that is a symbolic link, writes nothing through it, and closes the original', async () => {
    const from = randomUUID();
    await stored(organisation, from, 'the original');
    rmSync(incoming(), { recursive: true });
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, incoming());

    await expect(store.copy(organisation, from, randomUUID())).rejects.toMatchObject({
      code: 'EEXIST',
    });

    expect(readdirSync(elsewhere)).toEqual([]);
    expect(readdirSync(join(dir, organisationId))).toEqual([`${from}.mp4`]);
    expect(openUnder(dir)).toEqual([]);
  });

  it('fails, leaving nothing, when the original has no file', async () => {
    await store.checkWritable();

    await expect(store.copy(organisation, randomUUID(), randomUUID())).rejects.toThrow(
      'No video file to copy.',
    );

    expect(everything()).toEqual(['incoming']);
  });

  it('fails, leaving nothing, when the original is a symbolic link', async () => {
    const from = randomUUID();
    const to = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'not a video');
    await stored(organisation, randomUUID(), 'a video');
    symlinkSync(target, videoPath(organisationId, from));
    const before = everything();

    await expect(store.copy(organisation, from, to)).rejects.toThrow('No video file to copy.');

    expect(everything()).toEqual(before);
  });
});

describe('remove and discard', () => {
  it("removes a video's file", async () => {
    const videoId = randomUUID();
    const kept = randomUUID();
    await stored(organisation, videoId, 'a video');
    await stored(organisation, kept, 'another video');

    await store.remove(organisation, videoId);

    expect(readdirSync(join(dir, organisationId))).toEqual([`${kept}.mp4`]);
  });

  it('does nothing for a video with no file', async () => {
    await store.remove(organisation, randomUUID());

    expect(readdirSync(dir)).toEqual([]);
  });

  it('removes a symbolic link where a video would be, never what it points to', async () => {
    const videoId = randomUUID();
    const target = join(root, 'secret');
    writeFileSync(target, 'kept');
    mkdirSync(join(dir, organisationId));
    symlinkSync(target, videoPath(organisationId, videoId));

    await store.remove(organisation, videoId);

    expect(readdirSync(join(dir, organisationId))).toEqual([]);
    expect(readFileSync(target, 'utf8')).toBe('kept');
  });

  it("discards an upload's folder with what it holds, and only that one", async () => {
    const discarded = await store.receive(bodyOf('a video'), 1000, never());
    writeFileSync(discarded.output, 'converted');
    const kept = await store.receive(bodyOf('another video'), 1000, never());

    await store.discard(discarded);

    expect(incomingEntries()).toEqual([kept.id]);
  });
});

describe('freeBytes', () => {
  it("answers the bytes the directory's file system has free for an unprivileged user", async () => {
    const free = await store.freeBytes();
    const { bavail, bsize } = statfsSync(dir);

    // Other programs write meanwhile; the two readings are taken a moment apart.
    expect(Math.abs(free - bavail * bsize)).toBeLessThan(64 * 1024 * 1024);
  });
});

describe('two organisations', () => {
  it('keeps their files in two folders', async () => {
    const videoId = randomUUID();

    await stored(organisation, randomUUID(), 'ours');
    await stored(other, videoId, 'theirs');

    expect(readdirSync(dir).sort()).toEqual(['incoming', organisationId, otherId].sort());
    expect(readdirSync(join(dir, otherId))).toEqual([`${videoId}.mp4`]);
  });

  it("reaches no file of the other with one organisation's reference", async () => {
    const videoId = randomUUID();
    await stored(other, videoId, 'theirs');
    const before = everything();

    expect(await store.open(organisation, videoId)).toBeUndefined();
    await expect(store.copy(organisation, videoId, randomUUID())).rejects.toThrow(
      'No video file to copy.',
    );
    await store.remove(organisation, videoId);

    expect(everything()).toEqual(before);
    expect(readFileSync(videoPath(otherId, videoId), 'utf8')).toBe('theirs');
  });
});

describe('a video id that is not a UUID', () => {
  const notIds = [
    '',
    'not-a-uuid',
    '../incoming',
    `${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}/../x`,
    `../${randomUUID()}`,
  ];

  it.each(notIds)('is refused before any path is made: %j', async (notId) => {
    const videoId = randomUUID();
    await stored(organisation, videoId, 'a video');
    const upload = await store.receive(bodyOf('a video'), 1000, never());
    writeFileSync(upload.output, 'converted');
    const before = everything();

    await expect(store.place(upload, organisation, notId)).rejects.toThrow('Not a video id.');
    await expect(store.open(organisation, notId)).rejects.toThrow('Not a video id.');
    await expect(store.remove(organisation, notId)).rejects.toThrow('Not a video id.');
    await expect(store.copy(organisation, notId, randomUUID())).rejects.toThrow('Not a video id.');
    await expect(store.copy(organisation, videoId, notId)).rejects.toThrow('Not a video id.');

    expect(everything()).toEqual(before);
  });

  it.each(notIds)('refuses an upload whose id is %j, touching nothing', async (notId) => {
    const upload = await store.receive(bodyOf('a video'), 1000, never());
    writeFileSync(upload.output, 'converted');
    const forged: Upload = { ...upload, id: notId };
    const before = everything();

    await expect(store.place(forged, organisation, randomUUID())).rejects.toThrow('Not an upload.');
    await expect(store.discard(forged)).rejects.toThrow('Not an upload.');

    expect(everything()).toEqual(before);
  });

  it("uses an upload's id alone, never the paths it carries", async () => {
    const upload = await store.receive(bodyOf('a video'), 1000, never());
    writeFileSync(upload.output, 'converted');
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'output.mp4'), 'planted');
    const forged: Upload = {
      ...upload,
      folder: elsewhere,
      input: join(elsewhere, 'input'),
      output: join(elsewhere, 'output.mp4'),
    };
    const videoId = randomUUID();

    await store.place(forged, organisation, videoId);
    await store.discard(forged);

    expect(readFileSync(videoPath(organisationId, videoId), 'utf8')).toBe('converted');
    expect(incomingEntries()).toEqual([]);
    expect(readdirSync(elsewhere)).toEqual(['output.mp4']);
  });
});
