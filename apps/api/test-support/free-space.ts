import type { PathLike } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { afterEach, vi } from 'vitest';

/** The free space the video directory's file system keeps: 5 gigabytes. */
export const freeSpaceFloor = 5 * 1024 ** 3;

/** Free space far above the floor and any upload. */
export const plentyOfSpace = 100 * 1024 ** 3;

// A test file that imports this module stands in for Node's statfs with a spy that calls Node's
// own, hoisted at its top:
//
//   vi.mock('node:fs/promises', async (importOriginal) => {
//     const actual = await importOriginal<typeof import('node:fs/promises')>();
//     return { ...actual, statfs: vi.fn(actual.statfs) };
//   });
const actualFs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

afterEach(() => {
  // Drops a stand-in a test set; the spy calls Node's own again.
  vi.mocked(statfs).mockReset();
});

/**
 * Stands in for the free space a test cannot give the real disk: Node's `fs.promises.statfs`
 * answers its own result for the path, but with `bavail` (the blocks free to an unprivileged
 * user) of `freeBytes` and `bsize` (the block size) of 1, the two fields the video store's
 * `freeBytes` multiplies.
 */
export function freeSpaceWillBe(freeBytes: number): void {
  vi.mocked(statfs).mockImplementation((async (path: PathLike) => ({
    ...(await actualFs.statfs(path)),
    bavail: freeBytes,
    bsize: 1,
  })) as typeof statfs);
}
