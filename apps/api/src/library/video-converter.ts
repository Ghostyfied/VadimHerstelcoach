import { execFile } from 'node:child_process';

/** How long a program has to answer its version, by default, before it is killed. */
const versionLimitMs = 10_000;

/**
 * Whether the program at `path` answers `-version` as `name` does: it ends with status 0 and its
 * answer begins with `<name> version `. The program is started from its path with an argument
 * array, no shell and an empty environment. Past `limitMs` the answer is false, the program is
 * killed and its output let go, even when a process it started still holds that output open.
 */
export function answersVersion(
  path: string,
  name: 'ffmpeg' | 'ffprobe',
  limitMs: number = versionLimitMs,
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = execFile(path, ['-version'], { env: {}, shell: false }, (error, stdout) => {
      clearTimeout(limit);
      resolve(error === null && stdout.startsWith(`${name} version `));
    });
    const limit = setTimeout(() => {
      resolve(false);
      child.kill('SIGKILL');
      child.stdout?.destroy();
      child.stderr?.destroy();
    }, limitMs);
  });
}
