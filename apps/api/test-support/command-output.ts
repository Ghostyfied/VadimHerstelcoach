import type { Output } from '../src/cli/command-io.ts';

export type CollectedOutput = Output & {
  /** The lines written to the standard output, in order. */
  readonly out: string[];
  /** The lines written to the standard error, in order. */
  readonly err: string[];
};

/** An `Output` that keeps the lines a command writes, for a test to read. */
export function collectOutput(): CollectedOutput {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    stdout: (line) => {
      out.push(line);
    },
    stderr: (line) => {
      err.push(line);
    },
  };
}
