import {
  FAILED,
  failureLine,
  type Output,
  ownerRecoveryUsage,
  processOutput,
  setupUsage,
  WRONG_CALL,
} from './command-io.ts';
import { runOwnerRecovery } from './owner-recovery.ts';
import { runSetup } from './setup.ts';

/**
 * The host commands' one entry: the first word names the command, `setup` or `owner-recovery`,
 * which is handed the rest of the call. Any other word prints how to call the two.
 */
export function runHostCommand(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  output: Output = processOutput,
): Promise<number> {
  const [word, ...args] = argv;
  if (word === 'setup') {
    return runSetup(args, env, output);
  }
  if (word === 'owner-recovery') {
    return runOwnerRecovery(args, env, output);
  }
  output.stderr(setupUsage);
  output.stderr(ownerRecoveryUsage);
  return Promise.resolve(WRONG_CALL);
}

if (import.meta.main) {
  // Without these Node.js prints a whole error, whose message can hold a statement's values.
  const stop = (error: unknown) => {
    process.stderr.write(`${failureLine(error)}\n`);
    process.exit(FAILED);
  };
  process.on('uncaughtException', stop);
  process.on('unhandledRejection', stop);
  process.exitCode = await runHostCommand(process.argv.slice(2), process.env).catch(
    (error: unknown) => {
      process.stderr.write(`${failureLine(error)}\n`);
      return FAILED;
    },
  );
}
