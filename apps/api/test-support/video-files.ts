import { readdirSync, readlinkSync } from 'node:fs';
import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

/** A new temporary video directory, removed when the test that made it has finished. */
export async function videoDirectory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'test-videos-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Writes a file where the video store under `dir` keeps the organisation's video `videoId`, and
 * answers its name in the organisation's folder. The file holds `content`: a short text unless
 * given bytes, or `{ sparseBytes }`, that many zeros in a sparse file, which takes no room on disk.
 */
export async function plantVideo(
  dir: string,
  organisationId: string,
  videoId: string,
  content: Uint8Array | { readonly sparseBytes: number } = Buffer.from('not a real video'),
): Promise<string> {
  await mkdir(join(dir, organisationId), { recursive: true });
  const name = `${videoId}.mp4`;
  const file = join(dir, organisationId, name);
  if (content instanceof Uint8Array) {
    await writeFile(file, content);
  } else {
    await writeFile(file, '');
    await truncate(file, content.sparseBytes);
  }
  return name;
}

/** The id of the exercise's uploaded video; the test fails for an exercise without one. */
export function uploadedVideoIdOf(exercise: { readonly videoId: string | null }): string {
  if (exercise.videoId === null) {
    throw new Error('The exercise has no uploaded video.');
  }
  return exercise.videoId;
}

/**
 * The files this process holds open that are `path` itself or, with `under`, any whose path starts
 * with it; a server a test starts in this process is seen too. Read from `/proc/self/fd`: Linux
 * only.
 */
export function openFiles(path: string, { under = false }: { under?: boolean } = {}): string[] {
  return readdirSync('/proc/self/fd').flatMap((fd) => {
    try {
      const target = readlinkSync(join('/proc/self/fd', fd));
      return (under ? target.startsWith(path) : target === path) ? [target] : [];
    } catch {
      return []; // the descriptor readdir itself used, closed by now
    }
  });
}

/**
 * Waits, in real time measured with `performance.now()`, until `done` answers true; fails after
 * `limitMs`, two seconds unless given. It yields with `setImmediate`, so a test whose `setTimeout`
 * is fake can wait with it.
 */
export async function until(done: () => boolean, limitMs = 2000): Promise<void> {
  const startedAt = performance.now();
  while (!done()) {
    if (performance.now() - startedAt > limitMs) {
      throw new Error('What was waited for never happened.');
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}
