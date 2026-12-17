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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mintOrganisationRef, type OrganisationRef } from '../db/organisation-ref.ts';
import { VideoTooLargeError } from '../errors.ts';
import { createVideoStore, type Upload, type VideoStore } from './video-store.ts';

// Node's own randomUUID, through a spy that calls it unless a test asks once for a name it chose:
// the one way to make the store pick an upload folder's name that already exists.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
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
const contentOf = async (stream: Readable | undefined): Promise<string> =>
  stream === undefined ? 'no stream' : text(stream);

/** Receives `content` and places it, as a conversion's result, as `videoId` of `ref`. */
async function stored(ref: OrganisationRef, videoId: string, content: string): Promise<void> {
  const upload = await store.receive(bodyOf(content), 1000, never());
  writeFileSync(upload.output, content);
  await store.place(upload, ref, videoId);
  await store.discard(upload);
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
});

describe('clearIncoming', () => {
  it('empties incoming/: an upload folder, a probe folder a killed start left, a stray file', async () => {
    await store.checkWritable();
    const upload = await store.receive(bodyOf('half a video'), 1000, never());
    mkdirSync(join(incoming(), 'start-check-a1b2c3'));
    writeFileSync(join(incoming(), 'stray'), '');

    await store.clearIncoming();

    expect(existsSync(upload.folder)).toBe(false);
    expect(incomingEntries()).toEqual([]);
  });

  it("leaves the organisations' folders as they are", async () => {
    const videoId = randomUUID();
    await stored(organisation, videoId, 'a video');

    await store.clearIncoming();

    expect(readFileSync(videoPath(organisationId, videoId), 'utf8')).toBe('a video');
  });

  it('removes a symbolic link in incoming/, not what it points to', async () => {
    await store.checkWritable();
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'kept'), 'kept');
    symlinkSync(elsewhere, join(incoming(), 'a-link'));

    await store.clearIncoming();

    expect(incomingEntries()).toEqual([]);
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

    await expect(received).rejects.toThrow();
    expect(incomingEntries()).toEqual([]);
    expect(cancelled()).toBe(true);
  });

  it('makes nothing for a body already aborted', async () => {
    await store.checkWritable();

    await expect(store.receive(bodyOf('a video'), 1000, AbortSignal.abort())).rejects.toThrow();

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
  });

  it('gives up a body that sends nothing for its idle time, cancels it and removes its folder', async () => {
    const idleMs = 150;
    const { body, cancelled } = stallingBody('the first part');

    const startedAt = performance.now();
    await expect(store.receive(body, 1000, never(), idleMs)).rejects.toThrow();
    const tookMs = performance.now() - startedAt;

    expect(tookMs).toBeGreaterThanOrEqual(idleMs - 20);
    expect(tookMs).toBeLessThan(idleMs + 1000);
    expect(cancelled()).toBe(true);
    expect(incomingEntries()).toEqual([]);
  });

  it('keeps a body whose bytes arrive slowly, each within the idle time', async () => {
    const idleMs = 150;
    let sent = 0;
    const slow = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        if (sent === 5) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(bytes(String(sent)));
      },
    });

    const startedAt = performance.now();
    const upload = await store.receive(slow, 1000, never(), idleMs);

    expect(performance.now() - startedAt).toBeGreaterThan(idleMs);
    expect(readFileSync(upload.input, 'utf8')).toBe('12345');
  });

  it('refuses a folder name that already exists, and leaves that folder as it was', async () => {
    const taken = randomUUID();
    mkdirSync(join(incoming(), taken), { recursive: true });
    writeFileSync(join(incoming(), taken, 'input'), 'an earlier upload');
    vi.mocked(randomUUID).mockReturnValueOnce(taken);

    await expect(store.receive(bodyOf('a video'), 1000, never())).rejects.toThrow();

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

    await expect(store.place(upload, organisation, randomUUID())).rejects.toThrow();

    expect(readdirSync(elsewhere)).toEqual([]);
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

    await expect(store.open(organisation, videoId, () => range)).rejects.toThrow();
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

    await expect(store.copy(organisation, from, to)).rejects.toThrow();

    expect(readdirSync(join(dir, organisationId)).sort()).toEqual(
      [`${from}.mp4`, `${to}.mp4`].sort(),
    );
    expect(readdirSync(videoPath(organisationId, to))).toEqual([]);
    expect(incomingEntries()).toEqual([]);
  });

  it('fails, leaving nothing, when the original has no file', async () => {
    await store.checkWritable();

    await expect(store.copy(organisation, randomUUID(), randomUUID())).rejects.toThrow();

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

    await expect(store.copy(organisation, from, to)).rejects.toThrow();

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
    await expect(store.copy(organisation, videoId, randomUUID())).rejects.toThrow();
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
