import { randomUUID } from 'node:crypto';
import {
  constants,
  type FileHandle,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  statfs,
  unlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type OrganisationRef, organisationIdOf } from '../db/organisation-ref.ts';
import { VideoTooLargeError } from '../errors.ts';
import { errorCode } from '../log.ts';

/** How long `receive` waits for the next byte of a body, by default, before it gives the body up. */
const idleLimitMs = 60_000;

const videoIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An upload's id is made here by randomUUID, which writes lower case.
const uploadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const inputName = 'input';
const outputName = 'output.mp4';

// Opens the file itself, never a symbolic link in its place (ELOOP), and does not wait for a
// writer when the name is a named pipe; what was opened is then judged by its handle.
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/**
 * A body being converted: its folder `incoming/<id>/`, the file received and the file the
 * conversion writes. The store's functions read only `id`, and rebuild the paths from it.
 */
export type Upload = {
  readonly id: string;
  readonly folder: string;
  readonly input: string;
  readonly output: string;
};

/** The bytes `start` to `end` of a file, both included. */
export type ByteRange = { readonly start: number; readonly end: number };

export type OpenedVideo = { readonly size: number; readonly stream: Readable };

/**
 * The video directory: `incoming/<upload id>/` for uploads being received or converted, and
 * `<organisation id>/<video id>.mp4` for each organisation's videos. Every path is built from the
 * directory, an organisation's id in lower case and an id the server made.
 */
export type VideoStore = {
  /** Whether uploads can be written: makes `incoming/` if it is missing, and a folder inside it. */
  checkWritable(): Promise<boolean>;
  /**
   * Writes `body` into a new upload folder. Refuses a body of more than `maxBytes` with
   * `VideoTooLargeError`, and gives up a body when `signal` aborts or no byte has arrived for
   * `idleMs`; on any failure the folder is removed.
   */
  receive(
    body: ReadableStream<Uint8Array>,
    maxBytes: number,
    signal: AbortSignal,
    idleMs?: number,
  ): Promise<Upload>;
  /** Moves the upload's converted file into place as the organisation's video `videoId`. */
  place(upload: Upload, organisation: OrganisationRef, videoId: string): Promise<void>;
  /**
   * Copies an organisation's video to a new video id: written in an upload folder of its own and
   * moved into place, so a copy that fails leaves nothing in the organisation's folder.
   */
  copy(organisation: OrganisationRef, fromVideoId: string, toVideoId: string): Promise<void>;
  /**
   * The video's size and a stream of it, or of the part `range` answers for the size; nothing when
   * there is no regular file by that name.
   */
  open(
    organisation: OrganisationRef,
    videoId: string,
    range?: (size: number) => ByteRange | undefined,
  ): Promise<OpenedVideo | undefined>;
  /** Removes a video's file; nothing to do when there is none. */
  remove(organisation: OrganisationRef, videoId: string): Promise<void>;
  /** Removes an upload's folder and what it holds. */
  discard(upload: Upload): Promise<void>;
  /** The bytes free on the directory's file system for an unprivileged user. */
  freeBytes(): Promise<number>;
  /** Removes everything in `incoming/`. */
  clearIncoming(): Promise<void>;
};

export function createVideoStore(dir: string): VideoStore {
  const incoming = join(dir, 'incoming');

  const uploadNamed = (id: string): Upload => {
    const folder = join(incoming, id);
    return { id, folder, input: join(folder, inputName), output: join(folder, outputName) };
  };

  const folderOf = (upload: Upload): string => {
    if (!uploadIdPattern.test(upload.id)) {
      throw new Error('Not an upload.');
    }
    return join(incoming, upload.id);
  };

  const videoAt = (organisation: OrganisationRef, videoId: string) => {
    if (!videoIdPattern.test(videoId)) {
      throw new Error('Not a video id.');
    }
    const folder = join(dir, organisationIdOf(organisation).toLowerCase());
    return { folder, file: join(folder, `${videoId.toLowerCase()}.mp4`) };
  };

  /** Makes a new upload folder; a name that exists is an error, never reused. */
  const newUpload = async (): Promise<Upload> => {
    await folderMade(incoming);
    const upload = uploadNamed(randomUUID());
    await mkdir(upload.folder);
    return upload;
  };

  return {
    async checkWritable() {
      try {
        await folderMade(incoming);
        await rmdir(await mkdtemp(join(incoming, 'start-check-')));
        return true;
      } catch {
        return false;
      }
    },

    async receive(body, maxBytes, signal, idleMs = idleLimitMs) {
      signal.throwIfAborted();
      const upload = await newUpload();
      try {
        await writeCounted(body, upload.input, maxBytes, signal, idleMs);
        return upload;
      } catch (error) {
        await rm(upload.folder, { recursive: true, force: true });
        throw error;
      }
    },

    async place(upload, organisation, videoId) {
      const converted = join(folderOf(upload), outputName);
      const { folder, file } = videoAt(organisation, videoId);
      await folderMade(folder);
      await rename(converted, file);
    },

    async copy(organisation, fromVideoId, toVideoId) {
      const from = videoAt(organisation, fromVideoId);
      const to = videoAt(organisation, toVideoId);
      const source = (await isFolder(from.folder)) ? await openRegular(from.file) : undefined;
      if (source === undefined) {
        throw new Error('No video file to copy.');
      }
      try {
        const upload = await newUpload();
        try {
          await writeFrom(source.handle, upload.output);
          await folderMade(to.folder);
          await rename(upload.output, to.file);
        } finally {
          await rm(upload.folder, { recursive: true, force: true });
        }
      } finally {
        // Already closed by the copy's stream once that was made; closing again does nothing.
        await source.handle.close();
      }
    },

    async open(organisation, videoId, range) {
      const { folder, file } = videoAt(organisation, videoId);
      const opened = (await isFolder(folder)) ? await openRegular(file) : undefined;
      if (opened === undefined) {
        return undefined;
      }
      try {
        const part = range?.(opened.size);
        if (part !== undefined && !isWithin(part, opened.size)) {
          throw new RangeError('The range is not within the file.');
        }
        // The stream closes the handle when it ends, fails or is destroyed.
        return { size: opened.size, stream: opened.handle.createReadStream(part ?? {}) };
      } catch (error) {
        await opened.handle.close();
        throw error;
      }
    },

    async remove(organisation, videoId) {
      const { folder, file } = videoAt(organisation, videoId);
      if (!(await isFolder(folder))) {
        return;
      }
      try {
        await unlink(file);
      } catch (error) {
        if (errorCode(error) !== 'ENOENT') {
          throw error;
        }
      }
    },

    async discard(upload) {
      await rm(folderOf(upload), { recursive: true, force: true });
    },

    async freeBytes() {
      const { bavail, bsize } = await statfs(dir);
      return bavail * bsize;
    },

    async clearIncoming() {
      if (!(await isFolder(incoming))) {
        return;
      }
      const names = await readdir(incoming);
      await Promise.all(
        names.map((name) => rm(join(incoming, name), { recursive: true, force: true })),
      );
    },
  };
}

/**
 * Makes the folder at `path` in a parent that exists. A folder already there is used only when it
 * is a folder itself, not a symbolic link to one.
 */
async function folderMade(path: string): Promise<void> {
  try {
    await mkdir(path);
  } catch (error) {
    if (errorCode(error) !== 'EEXIST' || !(await isFolder(path))) {
      throw error;
    }
  }
}

/** Whether `path` is a folder itself; false when nothing, or a symbolic link, is there. */
async function isFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** The regular file at `path`, opened for reading, and its size; nothing for anything else. */
async function openRegular(
  path: string,
): Promise<{ handle: FileHandle; size: number } | undefined> {
  let handle: FileHandle;
  try {
    handle = await open(path, readFlags);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ELOOP') {
      return undefined;
    }
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (stats.isFile()) {
      return { handle, size: stats.size };
    }
  } catch (error) {
    await handle.close();
    throw error;
  }
  await handle.close();
  return undefined;
}

function isWithin({ start, end }: ByteRange, size: number): boolean {
  return (
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    start <= end &&
    end < size
  );
}

/** Writes `body` to a new file at `path`, counting, under the limits `receive` describes. */
async function writeCounted(
  body: ReadableStream<Uint8Array>,
  path: string,
  maxBytes: number,
  signal: AbortSignal,
  idleMs: number,
): Promise<void> {
  const idle = new AbortController();
  const idleTimer = setTimeout(() => idle.abort(new Error('No byte arrived in time.')), idleMs);
  const output = (await open(path, 'wx')).createWriteStream();
  const outputClosed = closeOf(output);
  try {
    let count = 0;
    await pipeline(
      // A web stream given to the pipeline directly is not ended by its signal.
      Readable.fromWeb(body),
      async function* counted(source: AsyncIterable<Uint8Array>) {
        for await (const chunk of source) {
          idleTimer.refresh();
          count += chunk.byteLength;
          if (count > maxBytes) {
            throw new VideoTooLargeError();
          }
          yield chunk;
        }
      },
      output,
      { signal: AbortSignal.any([signal, idle.signal]) },
    );
  } finally {
    clearTimeout(idleTimer);
    await outputClosed;
  }
}

/** Copies the file open as `source` to a new file at `path`; the copy's stream closes `source`. */
async function writeFrom(source: FileHandle, path: string): Promise<void> {
  const output = (await open(path, 'wx')).createWriteStream();
  const input = source.createReadStream({ start: 0 });
  const closed = Promise.all([closeOf(input), closeOf(output)]);
  try {
    await pipeline(input, output);
  } finally {
    await closed;
  }
}

/**
 * Resolves once `stream` has closed its file, which it does when it ends, fails or is destroyed:
 * waited for so that nothing is written, or held open, after a folder is removed.
 */
function closeOf(stream: Readable | Writable): Promise<void> {
  return new Promise((resolve) => {
    stream.once('close', () => resolve());
  });
}
