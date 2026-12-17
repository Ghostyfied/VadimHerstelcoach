import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { z } from 'zod';

export const LOCAL_DEVELOPMENT_PASSWORD = 'herstelcoach-local-only';
// The keys of a developer's machine, which `.env.example` holds and production refuses.
export const DEVELOPMENT_SECOND_STEP_KEY = 'L9cemelhw33kOTRzk1wpo+Mis2do4eMlNzNs09TYeAY=';
export const DEVELOPMENT_ADDRESS_HASH_KEY = 'UrnNXDmHCuX32ggMkJBog5YKwW72POKS6/jf2p+7S0g=';

export type AppEnvironment = 'development' | 'test' | 'production';

export type MailConfig =
  | { transport: 'file'; outbox: string }
  | {
      transport: 'smtp';
      host: string;
      port: number;
      /** The connection starts with TLS. */
      secure: boolean;
      /** A connection that does not start with TLS must upgrade to it. */
      requireTls: boolean;
      from: string;
      auth?: { user: string; password: string };
    };

/** Where the videos are kept, and the two programs that read and convert them. */
export type VideoConfig = {
  dir: string;
  ffmpegPath: string;
  ffprobePath: string;
};

export type Config = {
  appEnv: AppEnvironment;
  databaseUrl: string;
  publicBaseUrl: string;
  port: number;
  host: string;
  secondStepKey: { id: string; key: Buffer };
  addressHashKey: Buffer;
  mail: MailConfig;
  video: VideoConfig;
};

/** The settings of the host commands. */
export type HostConfig = {
  appEnv: AppEnvironment;
  migrationDatabaseUrl: string;
  publicBaseUrl: string;
  addressHashKey: Buffer;
  mail: MailConfig;
};

type Environment = Readonly<Record<string, string | undefined>>;

/** The names of the settings found wrong. Never their values. */
type Issues = Set<string>;

/** A key and the name of the setting it was read from. */
type KeySetting = { readonly name: string; readonly key: Buffer };

const developmentKeys = [DEVELOPMENT_SECOND_STEP_KEY, DEVELOPMENT_ADDRESS_HASH_KEY].map((text) =>
  Buffer.from(text, 'base64'),
);

function isBareOrigin(value: string): boolean {
  // URL.parse, not new URL: this check also runs on a value the URL check has already refused.
  const url = URL.parse(value);
  return (
    url !== null &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === ''
  );
}

function carriesLocalPassword(databaseUrl: string): boolean {
  // A database client decodes percent-escapes, so the password is looked for in the decoded address.
  let decoded = databaseUrl;
  try {
    decoded = decodeURIComponent(databaseUrl);
  } catch {
    // A malformed escape: only the address as written can be searched.
  }
  return decoded.includes(LOCAL_DEVELOPMENT_PASSWORD);
}

const appEnvSchema = z.enum(['development', 'test', 'production']);
const databaseUrlSchema = z.url({ protocol: /^postgres(ql)?$/ });
const publicBaseUrlSchema = z
  .url({ protocol: /^https?$/ })
  .refine(isBareOrigin)
  .transform((value) => new URL(value).origin);
const portSchema = z.coerce.number().int().min(1).max(65535);
const textSchema = z.string().min(1);
const keyIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const transportSchema = z.enum(['smtp', 'file']);
// A bare address: one `@` between two parts, neither of which holds a space, a line break or
// another control character, or a character with a meaning of its own in an address header —
// angle brackets, quotes, brackets, a comma, a colon, a semicolon, a backslash. A host without a
// dot, such as a mail viewer's on the same machine, is an address too.
const senderPart = String.raw`[^\s\p{Cc}@<>"(),:;[\]\\]+`;
export const bareAddressSchema = z.string().regex(new RegExp(`^${senderPart}@${senderPart}$`, 'u'));
const secureSchema = z.enum(['true', 'false']).transform((value) => value === 'true');
const absolutePathSchema = z.string().refine((value) => isAbsolute(value));

function read<T>(env: Environment, name: string, schema: z.ZodType<T>, issues: Issues) {
  const result = schema.safeParse(env[name]);
  if (result.success) {
    return result.data;
  }
  issues.add(name);
  return undefined;
}

/** A key of 32 bytes in base64, given as `name` or as a file that `<name>_FILE` names. */
function readKey(env: Environment, name: string, issues: Issues): KeySetting | undefined {
  const fileName = `${name}_FILE`;
  const value = env[name];
  const path = env[fileName];
  if (value !== undefined && path !== undefined) {
    issues.add(name);
    issues.add(fileName);
    return undefined;
  }
  if (path !== undefined) {
    return keyFrom(fileName, readKeyFile(path), issues);
  }
  if (value === undefined) {
    issues.add(name);
    return undefined;
  }
  return keyFrom(name, value, issues);
}

function readKeyFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return undefined;
  }
}

/**
 * `url` with the text of `file` set as its password; undefined when the file cannot be read or is
 * empty, or when `url` is not an address, has no host, or already carries a password.
 */
export function withPasswordFromFile(url: string, file: string): string | undefined {
  const address = URL.parse(url);
  // A PostgreSQL client also takes a password from the query, ahead of the one in the address.
  if (address === null || address.password !== '' || address.searchParams.has('password')) {
    return undefined;
  }
  const password = readKeyFile(file);
  if (!password) {
    return undefined;
  }
  // The setter leaves `%` as it is, and a client decodes the password, so it is escaped whole.
  address.password = encodeURIComponent(password);
  // An address without a host takes no password: the setter leaves it as it was.
  return address.password === '' ? undefined : address.href;
}

/** A database address, given as `name`, with its password from `<passwordName>_FILE` when set. */
function readDatabaseUrl(
  env: Environment,
  name: string,
  passwordName: string,
  issues: Issues,
): { readonly name: string; readonly value: string | undefined } {
  const url = read(env, name, databaseUrlSchema, issues);
  const file = env[passwordName];
  if (file === undefined || url === undefined) {
    return { name, value: url };
  }
  const value = withPasswordFromFile(url, file);
  if (value === undefined) {
    issues.add(passwordName);
  }
  return { name: passwordName, value };
}

/** The mail server's password, given as `SMTP_PASSWORD` or as a file `SMTP_PASSWORD_FILE` names. */
function readSmtpPassword(
  env: Environment,
  issues: Issues,
): { readonly name: string; readonly password: string | undefined } {
  const path = env.SMTP_PASSWORD_FILE;
  if (path === undefined) {
    return {
      name: 'SMTP_PASSWORD',
      password: read(env, 'SMTP_PASSWORD', textSchema.optional(), issues),
    };
  }
  if (env.SMTP_PASSWORD !== undefined) {
    issues.add('SMTP_PASSWORD');
    issues.add('SMTP_PASSWORD_FILE');
    return { name: 'SMTP_PASSWORD_FILE', password: undefined };
  }
  const password = readKeyFile(path) || undefined;
  if (password === undefined) {
    issues.add('SMTP_PASSWORD_FILE');
  }
  return { name: 'SMTP_PASSWORD_FILE', password };
}

/** The host is the reserved `invalid` domain or one under it, which can never be a working address. */
function isUnderInvalid(host: string): boolean {
  const name = host.trim().toLowerCase().replace(/\.+$/, '');
  return name === 'invalid' || name.endsWith('.invalid');
}

function keyFrom(name: string, text: string | undefined, issues: Issues): KeySetting | undefined {
  const key = text === undefined ? undefined : Buffer.from(text, 'base64');
  // Buffer.from skips what is not base64, so a key must also read back as the text it came from.
  if (
    key === undefined ||
    key.length !== 32 ||
    key.toString('base64') !== text ||
    key.every((byte) => byte === 0)
  ) {
    issues.add(name);
    return undefined;
  }
  return { name, key };
}

function readMail(
  env: Environment,
  appEnv: AppEnvironment | undefined,
  issues: Issues,
): MailConfig | undefined {
  const transport = read(env, 'MAIL_TRANSPORT', transportSchema, issues);
  if (transport === 'file') {
    const outbox = read(env, 'MAIL_OUTBOX', textSchema, issues);
    return outbox === undefined ? undefined : { transport, outbox };
  }
  if (transport === undefined) {
    return undefined;
  }
  const host = read(env, 'SMTP_HOST', textSchema, issues);
  const port = read(env, 'SMTP_PORT', portSchema, issues);
  const secure = read(env, 'SMTP_SECURE', secureSchema, issues);
  const from = read(env, 'MAIL_FROM', bareAddressSchema, issues);
  const user = read(env, 'SMTP_USER', textSchema.optional(), issues);
  const { name: passwordName, password } = readSmtpPassword(env, issues);
  if ((user === undefined) !== (password === undefined)) {
    issues.add('SMTP_USER');
    issues.add(passwordName);
  }
  if (host === undefined || port === undefined || secure === undefined || from === undefined) {
    return undefined;
  }
  return {
    transport,
    host,
    port,
    secure,
    requireTls: appEnv === 'production' && !secure,
    from,
    ...(user === undefined || password === undefined ? {} : { auth: { user, password } }),
  };
}

function readVideo(env: Environment, issues: Issues): VideoConfig | undefined {
  const dir = read(env, 'VIDEO_DIR', absolutePathSchema, issues);
  const ffmpegPath = read(env, 'FFMPEG_PATH', absolutePathSchema, issues);
  const ffprobePath = read(env, 'FFPROBE_PATH', absolutePathSchema, issues);
  if (dir === undefined || ffmpegPath === undefined || ffprobePath === undefined) {
    return undefined;
  }
  return { dir, ffmpegPath, ffprobePath };
}

/** The settings the server and the host commands share. */
function readShared(env: Environment, issues: Issues) {
  const appEnv = read(env, 'APP_ENV', appEnvSchema, issues);
  return {
    appEnv,
    publicBaseUrl: read(env, 'PUBLIC_BASE_URL', publicBaseUrlSchema, issues),
    addressHashKey: readKey(env, 'ADDRESS_HASH_KEY', issues),
    mail: readMail(env, appEnv, issues),
  };
}

type ProductionChecked = {
  readonly databaseUrl: { readonly name: string; readonly value: string | undefined };
  readonly publicBaseUrl: string | undefined;
  readonly keys: readonly (KeySetting | undefined)[];
  readonly mail: MailConfig | undefined;
};

/**
 * What production refuses, in the server's settings and the commands' alike: the local database
 * password, an address without https or under `.invalid`, a development key and the file outbox.
 */
function refuseInProduction(checked: ProductionChecked, issues: Issues): void {
  const { databaseUrl, publicBaseUrl, keys, mail } = checked;
  if (databaseUrl.value !== undefined && carriesLocalPassword(databaseUrl.value)) {
    issues.add(databaseUrl.name);
  }
  if (
    publicBaseUrl !== undefined &&
    (!publicBaseUrl.startsWith('https://') || isUnderInvalid(new URL(publicBaseUrl).hostname))
  ) {
    issues.add('PUBLIC_BASE_URL');
  }
  if (mail?.transport === 'smtp') {
    if (isUnderInvalid(mail.host)) {
      issues.add('SMTP_HOST');
    }
    if (isUnderInvalid(mail.from.slice(mail.from.lastIndexOf('@') + 1))) {
      issues.add('MAIL_FROM');
    }
  }
  for (const setting of keys) {
    if (setting !== undefined && developmentKeys.some((key) => key.equals(setting.key))) {
      issues.add(setting.name);
    }
  }
  if (mail?.transport === 'file') {
    issues.add('MAIL_TRANSPORT');
  }
}

/**
 * The message for settings found wrong: only their names, since a value, and Zod's own messages,
 * can hold a password or a key.
 */
export function invalidSettingsMessage(kind: string, names: Iterable<string>): string {
  return `Invalid ${kind} settings: ${[...names].join(', ')}. Values are not shown.`;
}

/** The settings read, or an error naming every wrong one; a value is read only when all are right. */
function settingsOrThrow<T>(
  kind: string,
  issues: Issues,
  values: { [K in keyof T]: T[K] | undefined },
): T {
  if (issues.size > 0 || Object.values(values).some((value) => value === undefined)) {
    throw new Error(invalidSettingsMessage(kind, issues));
  }
  return values as T;
}

export function loadConfig(env: Environment): Config {
  const issues: Issues = new Set();
  const { appEnv, publicBaseUrl, addressHashKey, mail } = readShared(env, issues);
  const databaseUrl = readDatabaseUrl(env, 'DATABASE_URL', 'DATABASE_PASSWORD_FILE', issues);
  const port = read(env, 'PORT', portSchema.default(3000), issues);
  const host = read(env, 'HOST', textSchema.default('127.0.0.1'), issues);
  for (const name of ['MIGRATION_DATABASE_URL', 'MIGRATION_DATABASE_PASSWORD_FILE']) {
    if (env[name] !== undefined) {
      issues.add(name);
    }
  }
  const secondStepKeyId = read(env, 'SECOND_STEP_KEY_ID', keyIdSchema, issues);
  const secondStepKey = readKey(env, 'SECOND_STEP_KEY', issues);
  const video = readVideo(env, issues);
  if (secondStepKey !== undefined && addressHashKey?.key.equals(secondStepKey.key)) {
    issues.add(secondStepKey.name);
    issues.add(addressHashKey.name);
  }
  if (appEnv === 'production') {
    refuseInProduction(
      {
        databaseUrl,
        publicBaseUrl,
        keys: [secondStepKey, addressHashKey],
        mail,
      },
      issues,
    );
  }
  return settingsOrThrow<Config>('server', issues, {
    appEnv,
    databaseUrl: databaseUrl.value,
    publicBaseUrl,
    port,
    host,
    secondStepKey:
      secondStepKeyId === undefined || secondStepKey === undefined
        ? undefined
        : { id: secondStepKeyId, key: secondStepKey.key },
    addressHashKey: addressHashKey?.key,
    mail,
    video,
  });
}

/** The settings of the host commands: no second-step key, and the owner role's address. */
export function loadHostConfig(env: Environment): HostConfig {
  const issues: Issues = new Set();
  const { appEnv, publicBaseUrl, addressHashKey, mail } = readShared(env, issues);
  const migrationDatabaseUrl = readDatabaseUrl(
    env,
    'MIGRATION_DATABASE_URL',
    'MIGRATION_DATABASE_PASSWORD_FILE',
    issues,
  );
  if (appEnv === 'production') {
    refuseInProduction(
      {
        databaseUrl: migrationDatabaseUrl,
        publicBaseUrl,
        keys: [addressHashKey],
        mail,
      },
      issues,
    );
  }
  return settingsOrThrow<HostConfig>('command', issues, {
    appEnv,
    migrationDatabaseUrl: migrationDatabaseUrl.value,
    publicBaseUrl,
    addressHashKey: addressHashKey?.key,
    mail,
  });
}
