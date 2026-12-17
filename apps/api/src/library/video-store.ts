import { randomUUID } from 'node:crypto';
import {
  access,
  chmod,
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
  stat,
  statfs,
} from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type OrganisationRef, organisationIdOf } from '../db/organisation-ref.ts';
import { VideoTooLargeError } from '../errors.ts';
import { errorCode } from '../log.ts';

/** How long `receive` waits for the next byte of a body, by default, before it gives the body up. */
const idleLimitMs = 60_000;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The start check's probe folder: `mkdtemp` adds six characters to the prefix.
const startCheckPrefix = 'start-check-';
const startCheckPattern = /^start-check-[A-Za-z0-9]{6}$/;

const inputName = 'input';
const outputName = 'output.mp4';

// What the store writes is kept from every other user: the server's user alone reads it.
const folderMode = 0o700;
const fileMode = 0o600;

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
  /**
   * Whether uploads can be written and moved into place: the directory can be written, makes
   * `incoming/` if it is missing and a folder inside it, and `incoming/` is on the directory's
   * file system.
   */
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
   * there is no regular file by that name. The stream holds the file open until it ends: a caller
   * that does not read it to the end, as when the client disconnects, must destroy it.
   */
  open(
    organisation: OrganisationRef,
    videoId: string,
    range?: (size: number) => ByteRange | undefined,
  ): Promise<OpenedVideo | undefined>;
  /** The video's size in bytes; nothing when there is no regular file by that name. */
  size(organisation: OrganisationRef, videoId: string): Promise<number | undefined>;
  /** Removes a video's file; nothing to do when there is none. */
  remove(organisation: OrganisationRef, videoId: string): Promise<void>;
  /** Removes an upload's folder and what it holds. */
  discard(upload: Upload): Promise<void>;
  /** The bytes free on the directory's file system for an unprivileged user. */
  freeBytes(): Promise<number>;
  /**
   * Removes from `incoming/` what the store makes there — upload folders, named by a lower-case
   * UUID, and the start check's probe folders — and leaves any other name alone.
   */
  clearIncoming(): Promise<void>;
};

export function createVideoStore(dir: string): VideoStore {
  const incoming = join(dir, 'incoming');

  /** The upload folder of `id`, and its two files. */
  const uploadAt = (uploadId: string): Upload => {
    const id = uuidOf(uploadId, 'Not an upload.');
    const folder = join(incoming, id);
    return { id, folder, input: join(folder, inputName), output: join(folder, outputName) };
  };

  const videoAt = (organisation: OrganisationRef, videoId: string) => {
    const folder = join(dir, organisationIdOf(organisation).toLowerCase());
    return { folder, file: join(folder, `${uuidOf(videoId, 'Not a video id.')}.mp4`) };
  };

  /** The video's file, opened, when the organisation's folder is a folder and the file is regular. */
  const openVideo = async (organisation: OrganisationRef, videoId: string) => {
    const { folder, file } = videoAt(organisation, videoId);
    return (await isFolder(folder)) ? openRegular(file) : undefined;
  };

  /** Makes a new upload folder; a name that exists is an error, never reused. */
  const newUpload = async (): Promise<Upload> => {
    await folderMade(incoming);
    const upload = uploadAt(randomUUID());
    await mkdir(upload.folder, { mode: folderMode });
    return upload;
  };

  return {
    async checkWritable() {
      try {
        // Probed without making anything at the root, which only organisations' folders fill.
        await access(dir, constants.W_OK);
        await folderMade(incoming);
        await rmdir(await mkdtemp(join(incoming, startCheckPrefix)));
        // A file is moved into place by rename, which cannot cross to another file system.
        const [root, inside] = await Promise.all([stat(dir), stat(incoming)]);
        return root.dev === inside.dev;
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
      const converted = uploadAt(upload.id).output;
      const { folder, file } = videoAt(organisation, videoId);
      await folderMade(folder);
      // ffmpeg made the file with the modes of the server's umask.
      await chmod(converted, fileMode);
      await rename(converted, file);
    },

    async copy(organisation, fromVideoId, toVideoId) {
      const to = videoAt(organisation, toVideoId);
      const source = await openVideo(organisation, fromVideoId);
      if (source === undefined) {
        throw new Error('No video file to copy.');
      }
      let upload: Upload | undefined;
      try {
        upload = await newUpload();
        await writeFrom(source.handle, upload.output);
        await folderMade(to.folder);
        await rename(upload.output, to.file);
      } finally {
        // Already closed by the copy's stream once that was made; closing again does nothing.
        await source.handle.close();
        if (upload !== undefined) {
          await rm(upload.folder, { recursive: true, force: true });
        }
      }
    },

    async open(organisation, videoId, range) {
      const opened = await openVideo(organisation, videoId);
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

    async size(organisation, videoId) {
      const opened = await openVideo(organisation, videoId);
      await opened?.handle.close();
      return opened?.size;
    },

    async remove(organisation, videoId) {
      const { folder, file } = videoAt(organisation, videoId);
      if (await isFolder(folder)) {
        await rm(file, { force: true });
      }
    },

    async discard(upload) {
      await rm(uploadAt(upload.id).folder, { recursive: true, force: true });
    },

    async freeBytes() {
      const { bavail, bsize } = await statfs(dir);
      return bavail * bsize;
    },

    async clearIncoming() {
      if (!(await isFolder(incoming))) {
        return;
      }
      const names = (await readdir(incoming)).filter(madeByTheStore);
      await Promise.all(
        names.map((name) => rm(join(incoming, name), { recursive: true, force: true })),
      );
    },
  };
}

/** Whether `name` in `incoming/` is one the store makes: an upload's id, or a probe folder. */
function madeByTheStore(name: string): boolean {
  return (uuidPattern.test(name) && name === name.toLowerCase()) || startCheckPattern.test(name);
}

/** `id` in lower case when it is a UUID; refused with `refusal` before any path is made of it. */
function uuidOf(id: string, refusal: string): string {
  if (!uuidPattern.test(id)) {
    throw new Error(refusal);
  }
  return id.toLowerCase();
}

/**
 * Makes the folder at `path` in a parent that exists, closed to other users. A folder already
 * there is used only when it is a folder itself, not a symbolic link to one, and is kept with the
 * mode it has: a video directory made before the store set its modes keeps wider folders, which
 * nothing repairs (no host ran such a version), while the files written in them are 0600.
 */
async function folderMade(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: folderMode });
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
  const output = (await open(path, 'wx', fileMode)).createWriteStream();
  const idle = new AbortController();
  const idleTimer = setTimeout(() => idle.abort(new Error('No byte arrived in time.')), idleMs);
  try {
    let count = 0;
    await pipeline(
      // A web stream given to the pipeline directly is not ended by its signal. A body that is
      // locked, or already read, throws here, before the pipeline holds the output.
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
  } catch (error) {
    // Closes the file when the pipeline did not run; for one that did, destroying does nothing.
    output.destroy();
    throw error;
  } finally {
    clearTimeout(idleTimer);
  }
}

/**
 * Copies the file open as `source` to a new file at `path`; the copy's stream closes `source`.
 * The pipeline destroys both streams when either fails, and each then closes its file; the output
 * is destroyed here when the pipeline never ran.
 */
async function writeFrom(source: FileHandle, path: string): Promise<void> {
  const output = (await open(path, 'wx', fileMode)).createWriteStream();
  try {
    await pipeline(source.createReadStream({ start: 0 }), output);
  } catch (error) {
    // Closes the file when the source's stream could not be made; otherwise it does nothing.
    output.destroy();
    throw error;
  }
}
