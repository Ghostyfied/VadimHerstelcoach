import { parseArgs } from 'node:util';
import {
  activeOwnerAddress,
  addressRefused,
  nameRefused,
  noOrganisation,
  organisationExists,
  organisationNameRefused,
  ownerNotRecoverable,
  severalOrganisations,
} from '../accounts/host.service.ts';
import { type HostConfig, loadHostConfig } from '../config.ts';
import { AppError, EmailUnavailableError } from '../errors.ts';
import { errorClass, errorCode, type Log, type LogEntry } from '../log.ts';

/** Where a command writes its lines: what it did, and what went wrong. */
export type Output = {
  readonly stdout: (line: string) => void;
  readonly stderr: (line: string) => void;
};

export const processOutput: Output = {
  stdout: (line) => {
    process.stdout.write(`${line}\n`);
  },
  stderr: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

/** Everything was done, the email sent included. */
export const DONE = 0;
/** Refused, failed, or done only in part. */
export const FAILED = 1;
/** Called wrongly: nothing was read or connected. */
export const WRONG_CALL = 2;

export const setupUsage =
  'Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>';
export const ownerRecoveryUsage = 'Usage: pnpm cli owner-recovery [--email <address>]';

/**
 * The value of each of the options `names` the call gives, each a text of its own; undefined for
 * a call with anything else — an option it does not know, one given twice or without a value, a
 * blank value, or a word that is no option.
 */
export function readOptions<const N extends string>(
  args: readonly string[],
  names: readonly N[],
): Partial<Record<N, string>> | undefined {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...args],
      options: Object.fromEntries(names.map((name) => [name, { type: 'string' as const }])),
      strict: true,
      allowPositionals: false,
      tokens: true,
    });
  } catch {
    return undefined;
  }
  const given = (parsed.tokens ?? []).flatMap((token) =>
    token.kind === 'option' ? [token.name] : [],
  );
  if (new Set(given).size !== given.length) {
    return undefined;
  }
  const values: Partial<Record<N, string>> = {};
  for (const name of names) {
    const value = parsed.values[name];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || value.trim() === '') {
      return undefined;
    }
    values[name] = value;
  }
  return values;
}

/** The command's settings, or undefined once it has printed which are wrong — never a value. */
export function hostSettings(
  env: Readonly<Record<string, string | undefined>>,
  output: Output,
): HostConfig | undefined {
  try {
    return loadHostConfig(env);
  } catch (error) {
    // loadHostConfig's message names the settings, never their values.
    output.stderr(error instanceof Error ? error.message : 'Invalid command settings.');
    return undefined;
  }
}

// What a command says of each refusal of the host services, by the refusal's fixed text: which
// typed text was refused, never the text itself. A refusal that is not listed is named by its
// code alone.
const refusals: ReadonlyMap<string, string> = new Map([
  [organisationExists, 'an organisation already exists, so setup has been run before.'],
  [noOrganisation, 'no organisation exists; run setup first.'],
  [
    severalOrganisations,
    'more than one organisation exists, so it is not clear whose owner to recover.',
  ],
  [ownerNotRecoverable, "the organisation's owner is neither invited nor active."],
  [
    activeOwnerAddress,
    'the owner has set a password, so their email address cannot be corrected here.',
  ],
  [
    addressRefused,
    'the email address was refused: it must be one plain address in ASCII, on a domain such as example.org.',
  ],
  [
    nameRefused,
    "the owner's name was refused: it must hold a letter or digit, and at most 100 characters with no line breaks or control characters.",
  ],
  [
    organisationNameRefused,
    "the organisation's name was refused: it must hold a letter or digit, and at most 100 characters with no line breaks or control characters.",
  ],
]);
const addressUnavailable = 'that email address cannot be used: an account already has it.';

/** The class of `error` and its short code, or that of the error it wraps; never its message. */
export function classAndCode(error: unknown): string {
  const code = errorCode(error) ?? (error instanceof Error ? errorCode(error.cause) : undefined);
  return code === undefined ? errorClass(error) : `${errorClass(error)}, code ${code}`;
}

/**
 * The one line a command prints for what stopped it. A refusal of the services says that nothing
 * changed and why, in plain words; any other error is named by its class and short code alone,
 * since a database error's message, cause and detail can hold the statement's values.
 */
export function failureLine(error: unknown): string {
  if (error instanceof EmailUnavailableError) {
    return `Nothing changed: ${addressUnavailable}`;
  }
  if (error instanceof AppError) {
    const said = refusals.get(error.message);
    return `Nothing changed: ${said ?? `refused with ${error.code}.`}`;
  }
  return `Failed with ${classAndCode(error)}.`;
}

/**
 * A log for the mailer a command makes, which prints nothing: it keeps what the mailer logs, so
 * that the command can say in its own line why an email was not sent.
 */
export function notSentLog(): { readonly log: Log; reason(): string } {
  let last: LogEntry | undefined;
  return {
    log: (entry) => {
      last = entry;
    },
    reason: () => {
      if (last === undefined || typeof last.error !== 'string') {
        return '';
      }
      return typeof last.code === 'string'
        ? ` (${last.error}, code ${last.code})`
        : ` (${last.error})`;
    },
  };
}
