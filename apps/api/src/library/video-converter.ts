import { execFile } from 'node:child_process';

/** How long a program has to answer its version before it is killed. */
const versionTimeoutMs = 10_000;

/**
 * Whether the program at `path` answers `-version` as `name` does: it ends with status 0 and its
 * answer begins with `<name> version `. The program is started from its path with an argument
 * array, no shell and an empty environment.
 */
export function answersVersion(path: string, name: 'ffmpeg' | 'ffprobe'): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      path,
      ['-version'],
      { env: {}, shell: false, timeout: versionTimeoutMs, killSignal: 'SIGKILL' },
      (error, stdout) => {
        resolve(error === null && stdout.startsWith(`${name} version `));
      },
    );
  });
}
