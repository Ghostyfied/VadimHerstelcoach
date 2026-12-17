import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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
 * answers its name in the organisation's folder.
 */
export async function plantVideo(
  dir: string,
  organisationId: string,
  videoId: string,
): Promise<string> {
  await mkdir(join(dir, organisationId), { recursive: true });
  const name = `${videoId}.mp4`;
  await writeFile(join(dir, organisationId, name), 'not a real video');
  return name;
}

/** The id of the exercise's uploaded video; the test fails for an exercise without one. */
export function uploadedVideoIdOf(exercise: { readonly videoId: string | null }): string {
  if (exercise.videoId === null) {
    throw new Error('The exercise has no uploaded video.');
  }
  return exercise.videoId;
}
