import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import {
  access,
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMigrations } from '@herstelcoach/api/src/cli/migrate.ts';
import { testClock } from '@herstelcoach/api/test-support/clock.ts';
import {
  closeWorkerConnections,
  useBackupSourceDatabase,
  workerDatabaseName,
} from '@herstelcoach/api/test-support/databases.ts';
import {
  type Exercise,
  makeAccount,
  makeAuditEntry,
  makeExercise,
  makeFavourite,
  makeHandledMark,
  makeInactivityDays,
  makeInvitation,
  makeMembership,
  makePasswordReset,
  makeRecoveryCode,
  makeSchemaVersion,
  makeSecondStepLink,
  makeSession,
  makeTraining,
  makeTrajectory,
  makeUpdatesSeen,
  twoOrganisations,
} from '@herstelcoach/api/test-support/factories.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
  CHECK_MEMBER_ROLE,
  CHECK_NOLOGIN_ROLE,
  CHECK_SETTING_ROLE,
  LOCAL_HOST,
  LOCAL_PASSWORD,
  localDatabasePort,
  localDatabaseUrl,
  OWNER_ROLE,
} from '@herstelcoach/api/test-support/local-settings.ts';
import { checkSchema, expectedSchema } from '@herstelcoach/api/test-support/schema-catalogue.ts';
import { sessionLetsIn } from '@herstelcoach/api/test-support/session-check.ts';
import { Client, escapeIdentifier, Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const scripts = join(import.meta.dirname, 'scripts');
const backupScript = join(scripts, 'backup.sh');
const restoreScript = join(scripts, 'restore.sh');
const sqlFolder = join(import.meta.dirname, 'db');
const restoreCheck = join(sqlFolder, 'restore-check.sql');
const databaseRights = join(sqlFolder, 'database-rights.sql');
const endSessionsAndLinks = join(sqlFolder, 'end-sessions-and-links.sql');
const backupName = /^herstelcoach-[0-9]{8}T[0-9]{6}Z\.dump$/;
const videoFolderName = /^herstelcoach-[0-9]{8}T[0-9]{6}Z\.videos$/;
const slowSetup = 60_000;

const backupDatabases = [BACKUP_SOURCE_DATABASE, BACKUP_TARGET_DATABASE];
const checkRoles = [CHECK_NOLOGIN_ROLE, CHECK_MEMBER_ROLE, CHECK_SETTING_ROLE];

type Run = { code: number; stdout: string; stderr: string };

/** The way to the PostgreSQL tools, and nothing else of the shell's environment. */
function toolEnvironment(): Record<string, string> {
  const libraries = process.env.LD_LIBRARY_PATH;
  return {
    PATH: process.env.PATH ?? '',
    ...(libraries === undefined ? {} : { LD_LIBRARY_PATH: libraries }),
  };
}

/**
 * The environment of a script: every `PG*` variable it reads is set here, as the owner role on
 * `database`, and none comes from the shell. Only the way to the tools — `PATH`, and the
 * libraries they load where the machine needs `LD_LIBRARY_PATH` — is taken from it.
 */
function scriptEnvironment(
  database: string,
  changes: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return {
    ...toolEnvironment(),
    PGHOST: LOCAL_HOST,
    PGPORT: String(localDatabasePort(process.env)),
    PGUSER: OWNER_ROLE,
    PGPASSWORD: LOCAL_PASSWORD,
    PGDATABASE: database,
    ...changes,
  };
}

function run(file: string, args: readonly string[], env: Record<string, string>): Promise<Run> {
  return new Promise((resolve) => {
    execFile(file, args, { env }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({ code, stdout, stderr });
    });
  });
}

/**
 * Runs `backup.sh` with `env` under the umask 022, the common default, so that what the script
 * leaves owner-only it makes so itself, whatever umask the shell running the tests has.
 */
function runBackupScript(env: Record<string, string>): Promise<Run> {
  return run('/bin/sh', ['-c', 'umask 022 && exec "$0"', backupScript], env);
}

/** The video folder of a backup run that names none: an empty one, made once for the file. */
let noVideos: string;

/** The video folder `backup.sh` writes beside the dump `name`. */
function videoFolderOf(name: string): string {
  return name.replace(/\.dump$/, '.videos');
}

/** Runs `backup.sh` against the source database into `folder`. */
function runBackup(folder: string, changes: Readonly<Record<string, string>> = {}): Promise<Run> {
  return runBackupScript(
    scriptEnvironment(BACKUP_SOURCE_DATABASE, {
      BACKUP_DIR: folder,
      VIDEO_DIR: noVideos,
      ...changes,
    }),
  );
}

/** A folder for stand-ins of the tools `backup.sh` runs, and an empty backups folder. */
async function toolsAndBackups(): Promise<{ tools: string; backups: string }> {
  const tools = join(folder, 'tools');
  const backups = join(folder, 'backups');
  await mkdir(tools);
  await mkdir(backups);
  return { tools, backups };
}

async function writeTool(tools: string, name: string, script: string): Promise<void> {
  const path = join(tools, name);
  await writeFile(path, script);
  await chmod(path, 0o755);
}

/**
 * Runs `backup.sh` into `backups`, with the tools in `tools` first on `PATH`, copying the videos of
 * `videos`.
 */
function runBackupWith(tools: string, backups: string, videos: string = noVideos): Promise<Run> {
  return runBackupScript(
    scriptEnvironment(BACKUP_SOURCE_DATABASE, {
      BACKUP_DIR: backups,
      VIDEO_DIR: videos,
      PATH: `${tools}:${process.env.PATH ?? ''}`,
    }),
  );
}

const fakeDump = 'fake dump';
const fileArgument = 'file-argument';

/**
 * A stand-in for `pg_dump`. Asked for `--version`, the real tool prints one line, recorded from
 * the installed tool as `pg_dump (PostgreSQL) 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)`; this one
 * prints `reported` instead. Given `--file=<path>`, it writes a few bytes there in place of a dump
 * (no source — implementation-derived: `backup.sh` only renames the file), and the path to
 * `file-argument` in `tools`; then it runs `during`, shell text, and ends with its status.
 */
function fakePgDump(tools: string, reported: string, during = ''): string {
  return `#!/bin/sh
if [ "$1" = --version ]; then
  echo '${reported}'
  exit 0
fi
for argument do
  case $argument in
    --file=*)
      printf %s "\${argument#--file=}" > '${join(tools, fileArgument)}'
      printf '${fakeDump}' > "\${argument#--file=}"
      ;;
  esac
done
${during}
`;
}

/** Where the shell finds `tool` on the test's own `PATH`. */
function onPath(tool: string): string {
  for (const directory of (process.env.PATH ?? '').split(':')) {
    const path = join(directory, tool);
    if (directory !== '' && existsSync(path)) {
      return path;
    }
  }
  throw new Error(`${tool} is not on PATH`);
}

/** `count` backup names a day apart from `start`, as `backup.sh` stamps them. */
function stampedNames(start: number, count: number): string[] {
  return Array.from({ length: count }, (_, day) => {
    const stamp = new Date(start + day * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.[0-9]{3}/, '');
    return `herstelcoach-${stamp}.dump`;
  });
}

async function asOwner<T>(database: string, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    connectionString: localDatabaseUrl(OWNER_ROLE, database, process.env),
  });
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** The names among `databases` and `roles` the catalogue does not hold. */
async function setupGaps(
  databases: readonly string[],
  roles: readonly string[],
): Promise<string[]> {
  return asOwner('template1', async (client) => {
    const missing = async (query: string, names: readonly string[]): Promise<string[]> => {
      const { rows } = await client.query<{ name: string }>(query, [names]);
      const found = new Set(rows.map((row) => row.name));
      return names.filter((name) => !found.has(name));
    };
    return [
      ...(await missing(
        'select datname as name from pg_database where datname = any($1)',
        databases,
      )),
      ...(await missing('select rolname as name from pg_roles where rolname = any($1)', roles)),
    ];
  });
}

/** Stops the test, as a worker without its database stops, when the setup has not run. */
async function requireSetup(
  databases: readonly string[] = backupDatabases,
  roles: readonly string[] = checkRoles,
): Promise<void> {
  const gaps = await setupGaps(databases, roles);
  if (gaps.length > 0) {
    throw new Error(
      `The backup test's databases and roles are missing (${gaps.join(', ')}): ` +
        'run `pnpm db:test:setup`.',
    );
  }
}

/**
 * Empties one of the backup test's two databases as the owner role: drops `public` and every
 * other schema the owner role owns, and makes `public` again as a new database has it. Any other
 * database is refused before anything is dropped.
 */
async function emptyDatabase(database: string): Promise<void> {
  await asOwner(database, async (client) => {
    await client.query('begin');
    try {
      const current = await client.query<{ name: string }>('select current_database() as name');
      const name = current.rows[0]?.name ?? '';
      if (!backupDatabases.includes(name)) {
        throw new Error(`The backup test empties only its own databases, not "${name}".`);
      }
      const owned = await client.query<{ name: string }>(
        `select nspname as name from pg_namespace
          where nspowner = (select oid from pg_roles where rolname = current_user)
            and nspname <> 'public'`,
      );
      await client.query('drop schema if exists public cascade');
      for (const schema of owned.rows) {
        await client.query(`drop schema ${escapeIdentifier(schema.name)} cascade`);
      }
      await client.query('create schema public authorization pg_database_owner');
      await client.query('grant usage on schema public to public');
      await client.query(`comment on schema public is 'standard public schema'`);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });
}

/** The schemas of a database that are not the system's own. */
async function schemasOf(database: string): Promise<string[]> {
  return asOwner(database, async (client) => {
    const { rows } = await client.query<{ name: string }>(
      `select nspname as name from pg_namespace
        where nspname not like 'pg\\_%' and nspname <> 'information_schema' order by nspname`,
    );
    return rows.map((row) => row.name);
  });
}

/** The `public` schema's owner, rights and comment. */
async function publicSchemaOf(database: string): Promise<Record<string, unknown>> {
  return asOwner(database, async (client) => {
    const { rows } = await client.query(
      `select pg_get_userbyid(nspowner) as owner, nspacl::text as rights,
              obj_description(oid, 'pg_namespace') as comment
         from pg_namespace where nspname = 'public'`,
    );
    return rows[0] ?? {};
  });
}

/** A port on this machine on which nothing listens: one the system just handed out and took back. */
async function portNothingListensOn(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') {
    throw new Error('the probe server has no port');
  }
  return address.port;
}

const at = new Date('2026-12-01T09:00:00.000Z');
const later = new Date('2027-01-01T09:00:00.000Z');

/** The tokens of the source's sessions: those still open, and those ended before the backup. */
type FilledSource = { openTokens: string[]; endedTokens: string[] };

/**
 * Fills the source with the factories: two organisations, with open sessions and links, and in
 * each one session, invitation, password reset and second-step link already ended.
 */
async function fillSource(): Promise<FilledSource> {
  const filled: FilledSource = { openTokens: [], endedTokens: [] };
  for (const organisation of await twoOrganisations()) {
    const practitioner = await makeAccount(organisation, { role: 'practitioner' });
    const client = await makeAccount(organisation);
    await makeMembership(client, practitioner);
    await makeAuditEntry(practitioner, { clientAccountId: client.id, createdAt: at });
    await makeRecoveryCode(practitioner);
    await makeFavourite(await makeExercise(practitioner), practitioner);
    await makeTraining(await makeSchemaVersion(client, practitioner), { note: 'Ging goed.' });
    await makeUpdatesSeen(client);
    await makeTrajectory(client, practitioner, { endedAt: at });
    const trajectory = await makeTrajectory(client, practitioner);
    await makeHandledMark(client, practitioner, { undoneAt: at });
    await makeHandledMark(client, practitioner);
    await makeInactivityDays(client, practitioner);
    // `trajectory_changes` has no factory.
    await asOwner(BACKUP_SOURCE_DATABASE, (owner) =>
      owner.query(
        `insert into trajectory_changes
           (organisation_id, client_account_id, trajectory_id, from_start_date, from_end_date,
            to_start_date, to_end_date, changed_by, changed_at)
         values ($1, $2, $3, $4, $5, $4, '2026-04-26', $6, $7)`,
        [
          organisation.id,
          client.id,
          trajectory.id,
          trajectory.startDate,
          trajectory.endDate,
          practitioner.id,
          at,
        ],
      ),
    );
    for (const account of [practitioner, client]) {
      filled.openTokens.push((await makeSession(account, { expiresAt: later })).token);
    }
    filled.endedTokens.push((await makeSession(client, { expiresAt: later, endedAt: at })).token);
    await makeInvitation(practitioner, { expiresAt: later });
    await makePasswordReset(client, { expiresAt: later, createdAt: at });
    await makeSecondStepLink(practitioner, { expiresAt: later, createdAt: at });
    await makeInvitation(client, { expiresAt: later, endedAt: at });
    await makePasswordReset(practitioner, { expiresAt: later, createdAt: at, endedAt: at });
    await makeSecondStepLink(client, { expiresAt: later, createdAt: at, endedAt: at });
  }
  // `sign_in_attempts` has no factory: its rows are counted by a hash of an address.
  await asOwner(BACKUP_SOURCE_DATABASE, (client) =>
    client.query(
      `insert into sign_in_attempts (address_hash, failed_at)
       values (decode(repeat('ab', 32), 'hex'), $1), (decode(repeat('cd', 32), 'hex'), $1)`,
      [at],
    ),
  );
  return filled;
}

let source: Promise<FilledSource> | undefined;

/** Empties, migrates and fills the source, once for the whole file. */
function filledSource(): Promise<FilledSource> {
  source ??= (async () => {
    await emptyDatabase(BACKUP_SOURCE_DATABASE);
    await applyMigrations(localDatabaseUrl(OWNER_ROLE, BACKUP_SOURCE_DATABASE, process.env));
    return fillSource();
  })();
  return source;
}

/** The names of the variables a shell script expands, its comments left out. */
async function variablesRead(
  script: string,
): Promise<{ expanded: string[]; arithmetic: string[]; all: string[] }> {
  const text = (await readFile(script, 'utf8'))
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
  const expanded = [...text.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    (match) => match[1] ?? '',
  );
  // Inside `$(( … ))` the shell reads a bare name as a variable too.
  const arithmetic = [...text.matchAll(/\$\(\(([^)]*)\)\)/g)].flatMap((match) =>
    [...(match[1] ?? '').matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((name) => name[0]),
  );
  return { expanded, arithmetic, all: [...new Set([...expanded, ...arithmetic])] };
}

const standardVariables = ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE'];

let folder: string;

beforeAll(async () => {
  await requireSetup();
  useBackupSourceDatabase();
  noVideos = await mkdtemp(join(tmpdir(), 'herstelcoach-no-videos-'));
}, slowSetup);

afterAll(async () => {
  await closeWorkerConnections();
  await rm(noVideos, { recursive: true, force: true });
});

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'herstelcoach-backups-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the setup the backup test needs', () => {
  it('names a database or role the setup has not made, and says to run pnpm db:test:setup', async () => {
    await expect(
      requireSetup(
        [BACKUP_SOURCE_DATABASE, 'herstelcoach_backup_absent'],
        [CHECK_NOLOGIN_ROLE, 'herstelcoach_check_absent'],
      ),
    ).rejects.toThrow(
      "The backup test's databases and roles are missing " +
        '(herstelcoach_backup_absent, herstelcoach_check_absent): run `pnpm db:test:setup`.',
    );
  });
});

describe('emptying a backup test database', () => {
  it(
    'leaves a migrated database with no schema but public, made as a new database has it',
    async () => {
      await emptyDatabase(BACKUP_TARGET_DATABASE);
      await applyMigrations(localDatabaseUrl(OWNER_ROLE, BACKUP_TARGET_DATABASE, process.env));
      expect(await schemasOf(BACKUP_TARGET_DATABASE)).toEqual(['drizzle', 'public']);

      await emptyDatabase(BACKUP_TARGET_DATABASE);
      await emptyDatabase(BACKUP_TARGET_DATABASE);

      expect(await schemasOf(BACKUP_TARGET_DATABASE)).toEqual(['public']);
      expect(await publicSchemaOf(BACKUP_TARGET_DATABASE)).toEqual(
        await publicSchemaOf('template1'),
      );
    },
    slowSetup,
  );

  it("refuses this worker's own database, and drops nothing there", async () => {
    const worker = workerDatabaseName(process.env.VITEST_POOL_ID);
    const before = await schemasOf(worker);

    await expect(emptyDatabase(worker)).rejects.toThrow(
      `The backup test empties only its own databases, not "${worker}".`,
    );

    expect(before).toContain('public');
    expect(await schemasOf(worker)).toEqual(before);
  });
});

describe('backup.sh', () => {
  beforeAll(async () => {
    await filledSource();
  }, slowSetup);

  it('writes one dump of mode 0600 that pg_restore reads, and prints its name and size', async () => {
    const result = await runBackup(folder);

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const files = (await readdir(folder)).sort();
    const [name = ''] = files;
    expect(name).toMatch(backupName);
    expect(files).toEqual([name, videoFolderOf(name)]);
    const file = await stat(join(folder, name));
    expect(file.mode & 0o777).toBe(0o600);
    expect(result.stdout).toBe(`${name} ${file.size} bytes\n`);

    const listing = await run('pg_restore', ['--list', join(folder, name)], toolEnvironment());
    expect(listing.code).toBe(0);
    const tables = await asOwner(BACKUP_SOURCE_DATABASE, async (client) => {
      const { rows } = await client.query<{ name: string }>(
        "select tablename as name from pg_tables where schemaname = 'public' order by 1",
      );
      return rows.map((row) => row.name);
    });
    expect(tables).toContain('sessions');
    expect(tables).toContain('sign_in_attempts');
    for (const table of tables) {
      expect(listing.stdout, table).toMatch(new RegExp(` TABLE DATA public ${table} `));
    }
  });

  it('keeps the newest 14 backups when it makes the fifteenth, and nothing else is removed', async () => {
    // A backup's name has a resolution of one second, so the older ones are placed under
    // stamps a day apart, all before today.
    const older = stampedNames(Date.UTC(2020, 0, 1), 14);
    for (const name of older) {
      await writeFile(join(folder, name), 'an older backup', { mode: 0o600 });
    }
    await writeFile(join(folder, 'notes.txt'), 'not a backup', { mode: 0o600 });

    const result = await runBackup(folder);

    expect(result.code).toBe(0);
    const files = (await readdir(folder)).sort();
    const backups = files.filter((name) => backupName.test(name));
    expect(backups).toHaveLength(14);
    expect(backups.slice(0, 13)).toEqual(older.slice(1));
    expect(backups).not.toContain(older[0]);
    expect(files).toContain('notes.txt');
    for (const name of backups) {
      expect((await stat(join(folder, name))).mode & 0o777, name).toBe(0o600);
    }
  });

  it('fails, leaving no partial file and no new file, when the database cannot be reached', async () => {
    await writeFile(join(folder, 'herstelcoach-20200101T000000Z.dump'), 'an older backup', {
      mode: 0o600,
    });
    const before = await readdir(folder);

    const result = await runBackup(folder, { PGPORT: String(await portNothingListensOn()) });

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(await readdir(folder)).toEqual(before);
  });

  // 16.10 is the threshold of the design's Backup section: the release whose pg_dump and
  // pg_restore mark a dump's SQL so that psql refuses meta-commands inside it (`\restrict`).
  it.each(['17.2', '16.9', '15.13'])(
    'stops before writing anything, naming the version, when pg_dump reports %s',
    async (version) => {
      const { tools, backups } = await toolsAndBackups();
      await writeTool(tools, 'pg_dump', fakePgDump(tools, `pg_dump (PostgreSQL) ${version}`));

      const result = await runBackupWith(tools, backups);

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`pg_dump (PostgreSQL) ${version}`);
      expect(result.stderr).toContain('16.10 or later');
      expect(await readdir(backups)).toEqual([]);
    },
  );

  it.each(['pg_dump (PostgreSQL) 16.10', 'pg_dump (PostgreSQL) 16.10 (Debian 16.10-1.pgdg120+1)'])(
    'accepts pg_dump when it reports %s',
    async (reported) => {
      const { tools, backups } = await toolsAndBackups();
      await writeTool(tools, 'pg_dump', fakePgDump(tools, reported));

      const result = await runBackupWith(tools, backups);

      expect(result).toMatchObject({ code: 0, stderr: '' });
      const files = (await readdir(backups)).sort();
      const [name = ''] = files;
      expect(name).toMatch(backupName);
      expect(files).toEqual([name, videoFolderOf(name)]);
      expect(result.stdout).toBe(`${name} ${fakeDump.length} bytes\n`);
    },
  );

  it('stops before writing anything, saying so, when no pg_dump is on PATH', async () => {
    const { tools, backups } = await toolsAndBackups();
    // The version check reads pg_dump's line with sed, the one tool it needs besides pg_dump.
    await symlink(onPath('sed'), join(tools, 'sed'));

    const result = await runBackupScript(
      scriptEnvironment(BACKUP_SOURCE_DATABASE, {
        BACKUP_DIR: backups,
        VIDEO_DIR: noVideos,
        PATH: tools,
      }),
    );

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('16.10 or later');
    expect(result.stderr).toContain('no pg_dump on PATH');
    expect(await readdir(backups)).toEqual([]);
  });

  it("writes the dump under a dotted partial name that holds the run's process number", async () => {
    const { tools, backups } = await toolsAndBackups();
    await writeTool(tools, 'pg_dump', fakePgDump(tools, 'pg_dump (PostgreSQL) 16.10'));

    const result = await runBackupWith(tools, backups);

    expect(result.code).toBe(0);
    const target = await readFile(join(tools, fileArgument), 'utf8');
    expect(dirname(target)).toBe(backups);
    expect(basename(target)).toMatch(/^\.herstelcoach-[0-9]{8}T[0-9]{6}Z\.[0-9]+\.partial$/);
    expect((await readdir(backups)).sort()).toEqual([
      expect.stringMatching(backupName),
      expect.stringMatching(videoFolderName),
    ]);
  });

  it('refuses to overwrite a backup of the same name, and leaves no partial file', async () => {
    const { tools, backups } = await toolsAndBackups();
    const stamp = '20300101T000000Z';
    // A stand-in for `date`: what `date -u +%Y%m%dT%H%M%SZ` prints at one fixed time, so that the
    // run's name is the one already there.
    await writeTool(tools, 'date', `#!/bin/sh\necho ${stamp}\n`);
    const existing = join(backups, `herstelcoach-${stamp}.dump`);
    await writeFile(existing, 'an earlier backup', { mode: 0o600 });

    const result = await runBackupWith(tools, backups);

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`herstelcoach-${stamp}.dump`);
    expect(result.stderr).toContain('nothing was overwritten');
    expect(await readdir(backups)).toEqual([`herstelcoach-${stamp}.dump`]);
    expect(await readFile(existing, 'utf8')).toBe('an earlier backup');
  });

  it('counts only names in the stamp format among the 14, and removes no other file', async () => {
    const older = stampedNames(Date.UTC(2020, 0, 1), 14);
    for (const name of older) {
      await writeFile(join(folder, name), 'an older backup', { mode: 0o600 });
    }
    const copy = 'herstelcoach-before-upgrade.dump';
    await writeFile(join(folder, copy), 'a copy made by hand', { mode: 0o600 });

    const result = await runBackup(folder);

    expect(result.code).toBe(0);
    const files = (await readdir(folder)).sort();
    const backups = files.filter((name) => backupName.test(name));
    expect(backups).toHaveLength(14);
    expect(backups.slice(0, 13)).toEqual(older.slice(1));
    expect(files).toContain(copy);
  });

  it('keeps the backup it just made when the clock is behind the newest name', async () => {
    const ahead = stampedNames(Date.UTC(2099, 0, 1), 14);
    for (const name of ahead) {
      await writeFile(join(folder, name), 'a backup from a clock that ran ahead', { mode: 0o600 });
    }

    const result = await runBackup(folder);

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const made = result.stdout.split(' ')[0] ?? '';
    expect(made).toMatch(backupName);
    expect((await readdir(folder)).sort()).toEqual([made, videoFolderOf(made), ...ahead.slice(1)]);
  });

  it('removes the partial files and video folders a stopped run left more than a day ago, and no other', async () => {
    const hour = 60 * 60 * 1000;
    const now = Date.now();
    // Each file or folder and how long ago it was last written; the day's boundary lies between 23
    // and 25 hours.
    const leftOver: [string, number][] = [
      ['.herstelcoach-20200101T000000Z.partial', 48 * hour],
      ['.herstelcoach-20200102T000000Z.41.partial', 48 * hour],
      ['.herstelcoach-20200103T000000Z.43.partial', 25 * hour],
      ['.herstelcoach-20200103T000000Z.43.videos.partial', 25 * hour],
    ];
    const kept: [string, number][] = [
      ['.herstelcoach-20200104T000000Z.42.partial', 0],
      ['.herstelcoach-20200105T000000Z.44.partial', 23 * hour],
      ['.herstelcoach-20200105T000000Z.44.videos.partial', 23 * hour],
      ['.other-20200101T000000Z.partial', 48 * hour],
    ];
    for (const [name, age] of [...leftOver, ...kept]) {
      const path = join(folder, name);
      if (name.endsWith('.videos.partial')) {
        await mkdir(join(path, randomUUID()), { recursive: true, mode: 0o700 });
      } else {
        await writeFile(path, 'part of a dump', { mode: 0o600 });
      }
      const written = new Date(now - age);
      await utimes(path, written, written);
    }

    const result = await runBackup(folder);

    expect(result.code).toBe(0);
    const files = await readdir(folder);
    expect(files).toEqual(expect.arrayContaining(kept.map(([name]) => name)));
    for (const [name] of leftOver) {
      expect(files).not.toContain(name);
    }
    expect(files).toHaveLength(kept.length + 2);
  });

  it('reads no variable but the five PG ones, BACKUP_DIR, VIDEO_DIR and its own', async () => {
    const { expanded, arithmetic, all } = await variablesRead(backupScript);
    const standard = [...standardVariables, 'BACKUP_DIR', 'VIDEO_DIR'];
    const own = [
      'found',
      'major',
      'minor',
      'stamp',
      'name',
      'videos',
      'partial',
      'partial_videos',
      'named',
      'h',
      'h4',
      'uuid',
      'stamped',
      'previous',
      'folder',
      'organisation',
      'video',
      'copy',
      'kept',
      'failure',
      'excess',
      'file',
      'size',
    ];

    expect(expanded).toEqual(expect.arrayContaining(['BACKUP_DIR', 'VIDEO_DIR']));
    expect(arithmetic).not.toEqual([]);
    expect(all.filter((name) => ![...standard, ...own].includes(name))).toEqual([]);
  });
});

/** A video file's place in the video folder and in a run's folder: `<organisation>/<video>.mp4`. */
function videoPath(organisation: string, video: string = randomUUID()): string {
  return join(organisation, `${video}.mp4`);
}

/** Writes a video file into `videos` as the server places one, of mode 0644; returns its place. */
async function putVideo(videos: string, organisation: string): Promise<string> {
  const path = videoPath(organisation);
  await mkdir(join(videos, organisation), { recursive: true });
  await writeFile(join(videos, path), `the video ${path}`, { mode: 0o644 });
  return path;
}

/** Every entry below `root` that is not a folder, by its path from `root`, sorted. */
async function filesBelow(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

/** The name of the dump a run stamped `stamp` writes, and of its video folder. */
function runNames(stamp: string): { dump: string; videos: string } {
  return { dump: `herstelcoach-${stamp}.dump`, videos: `herstelcoach-${stamp}.videos` };
}

/** Whether the tests run as root, which reads files and folders whatever their mode. */
const asRoot = process.getuid?.() === 0;

describe('backup.sh, the video files', () => {
  let tools: string;
  let backups: string;
  let videos: string;

  beforeEach(async () => {
    ({ tools, backups } = await toolsAndBackups());
    videos = join(folder, 'videos');
    await mkdir(videos, { mode: 0o700 });
    await writeTool(tools, 'pg_dump', fakePgDump(tools, 'pg_dump (PostgreSQL) 16.16'));
  });

  afterEach(async () => {
    // A folder of mode 0000 cannot be listed, so it is opened again before the test's folder is
    // removed.
    if (existsSync(join(folder, 'closed'))) {
      await chmod(join(folder, 'closed'), 0o700);
    }
  });

  /**
   * Runs `backup.sh` at `stamp`: a stand-in for `date` prints what `date -u +%Y%m%dT%H%M%SZ`
   * prints at that time, so that each run of a test has a name of its own.
   */
  async function runAt(stamp: string): Promise<Run> {
    await writeTool(tools, 'date', `#!/bin/sh\necho ${stamp}\n`);
    return runBackupWith(tools, backups, videos);
  }

  it("writes beside the dump, under its stamp, every organisation's video files byte for byte, mode 0600 in folders of mode 0700, and nothing from incoming/", async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    const held = [
      await putVideo(videos, first),
      await putVideo(videos, first),
      await putVideo(videos, second),
    ].sort();
    // What the store keeps in incoming/: an upload being received and converted, and the start
    // check's probe folder; and a file of a video's name there.
    const upload = join(videos, 'incoming', randomUUID());
    await mkdir(upload, { recursive: true });
    await writeFile(join(upload, 'input'), 'an upload');
    await writeFile(join(upload, 'output.mp4'), 'a converted upload');
    await writeFile(join(videos, 'incoming', `${randomUUID()}.mp4`), 'not a placed video');
    await mkdir(join(videos, 'incoming', 'start-check-a1B2c3'));
    const names = runNames('20300101T000000Z');

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toBe(`${names.dump} ${fakeDump.length} bytes\n`);
    expect((await readdir(backups)).sort()).toEqual([names.dump, names.videos]);
    const made = join(backups, names.videos);
    expect(await filesBelow(made)).toEqual(held);
    for (const path of held) {
      expect(await readFile(join(made, path), 'utf8')).toBe(`the video ${path}`);
      const copy = await lstat(join(made, path));
      expect(copy.isFile()).toBe(true);
      expect(copy.mode & 0o777, path).toBe(0o600);
      // A copy, not a link to the video folder's file.
      expect(copy.ino).not.toBe((await lstat(join(videos, path))).ino);
    }
    for (const path of [made, join(made, first), join(made, second)]) {
      expect((await stat(path)).mode & 0o777, path).toBe(0o700);
    }
  });

  it('copies no link, nothing through one, and no file or folder of another name', async () => {
    const organisation = randomUUID();
    const held = await putVideo(videos, organisation);
    const secret = join(folder, 'secret');
    await writeFile(secret, 'a secret the backup container can read');
    await symlink(secret, join(videos, videoPath(organisation)));
    await writeFile(join(videos, organisation, 'notes.txt'), 'not a video');
    await writeFile(join(videos, `${videoPath(organisation)}.part`), 'not a video');
    await mkdir(join(videos, videoPath(organisation)));
    const elsewhere = join(folder, 'elsewhere');
    await putVideo(elsewhere, organisation);
    await symlink(join(elsewhere, organisation), join(videos, randomUUID()));
    await putVideo(videos, 'not-an-organisation');
    await putVideo(videos, randomUUID().toUpperCase());

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const made = join(backups, runNames('20300101T000000Z').videos);
    expect(await filesBelow(made)).toEqual([held]);
    expect(await readdir(made)).toEqual([organisation]);
  });

  it("writes the folder under a dotted partial name with the dump's stamp and process number, holding the first copy while the dump is written", async () => {
    const held = await putVideo(videos, randomUUID());
    const listing = join(tools, 'listing');
    const copied = join(tools, 'copied');
    await writeTool(
      tools,
      'pg_dump',
      fakePgDump(
        tools,
        'pg_dump (PostgreSQL) 16.16',
        `ls -A '${backups}' > '${listing}'; cd '${backups}' && find . -type f -name '*.mp4' > '${copied}'`,
      ),
    );

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const dumpPartial = basename(await readFile(join(tools, fileArgument), 'utf8'));
    const pid = /^\.herstelcoach-20300101T000000Z\.([0-9]+)\.partial$/.exec(dumpPartial)?.[1];
    expect(pid).toBeDefined();
    const folderPartial = `.herstelcoach-20300101T000000Z.${pid}.videos.partial`;
    expect((await readFile(listing, 'utf8')).trimEnd().split('\n').sort()).toEqual(
      [dumpPartial, folderPartial].sort(),
    );
    expect((await readFile(copied, 'utf8')).trimEnd()).toBe(`./${join(folderPartial, held)}`);
    expect((await readdir(backups)).sort()).toEqual(
      Object.values(runNames('20300101T000000Z')).sort(),
    );
  });

  it("links, in a second run, each file the first run's folder holds, and copies a new one", async () => {
    const organisation = randomUUID();
    const kept = await putVideo(videos, organisation);
    expect((await runAt('20300101T000000Z')).code).toBe(0);
    const added = await putVideo(videos, organisation);

    const result = await runAt('20300102T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const first = join(backups, runNames('20300101T000000Z').videos);
    const second = join(backups, runNames('20300102T000000Z').videos);
    expect(await filesBelow(second)).toEqual([kept, added].sort());
    const linked = await lstat(join(second, kept));
    expect(linked.isFile()).toBe(true);
    expect(linked.ino).toBe((await lstat(join(first, kept))).ino);
    expect(linked.nlink).toBe(2);
    const copy = await lstat(join(second, added));
    expect(copy.isFile()).toBe(true);
    expect(copy.nlink).toBe(1);
    expect(copy.mode & 0o777).toBe(0o600);
    expect(await readFile(join(second, added), 'utf8')).toBe(`the video ${added}`);
  });

  it('holds a file that appeared while the dump was written, and one removed meanwhile', async () => {
    const organisation = randomUUID();
    const removed = await putVideo(videos, organisation);
    const appeared = videoPath(organisation);
    await writeTool(
      tools,
      'pg_dump',
      fakePgDump(
        tools,
        'pg_dump (PostgreSQL) 16.16',
        `printf 'ready meanwhile' > '${join(videos, appeared)}'; rm -f '${join(videos, removed)}'`,
      ),
    );

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const made = join(backups, runNames('20300101T000000Z').videos);
    expect(await filesBelow(made)).toEqual([removed, appeared].sort());
    expect(await readFile(join(made, appeared), 'utf8')).toBe('ready meanwhile');
    expect(await readFile(join(made, removed), 'utf8')).toBe(`the video ${removed}`);
  });

  it('leaves nothing behind when the dump fails, and a later run links from the last completed run, never from what a failed run left', async () => {
    const organisation = randomUUID();
    const shared = await putVideo(videos, organisation);
    expect((await runAt('20300101T000000Z')).code).toBe(0);
    const before = (await readdir(backups)).sort();
    await writeTool(tools, 'pg_dump', fakePgDump(tools, 'pg_dump (PostgreSQL) 16.16', 'exit 1'));

    const failed = await runAt('20300102T000000Z');

    expect(failed.code).not.toBe(0);
    expect(failed.stdout).toBe('');
    expect((await readdir(backups)).sort()).toEqual(before);

    // What runs stopped by a kill can leave, each newer than the completed run: a partial folder,
    // a folder whose dump never got its name, and a dump whose folder never got its own.
    const leftOver = [
      join(backups, '.herstelcoach-20300103T000000Z.41.videos.partial'),
      join(backups, runNames('20300104T000000Z').videos),
    ];
    for (const left of leftOver) {
      await mkdir(join(left, organisation), { recursive: true, mode: 0o700 });
      await copyFile(join(videos, shared), join(left, shared));
    }
    await writeFile(join(backups, runNames('20300105T000000Z').dump), fakeDump, { mode: 0o600 });
    await writeTool(tools, 'pg_dump', fakePgDump(tools, 'pg_dump (PostgreSQL) 16.16'));

    const later = await runAt('20300106T000000Z');

    expect(later).toMatchObject({ code: 0, stderr: '' });
    const linked = await lstat(join(backups, runNames('20300106T000000Z').videos, shared));
    const completed = await lstat(join(backups, runNames('20300101T000000Z').videos, shared));
    expect(linked.ino).toBe(completed.ino);
    expect(linked.nlink).toBe(2);
  });

  it("removes a dump's folder with it when it rotates the dump out, and a file the folder shared stays in the newer runs whole", async () => {
    const organisation = randomUUID();
    const shared = await putVideo(videos, organisation);
    // As fourteen runs leave them: each dump with its folder, the one file linked from run to run.
    const older = stampedNames(Date.UTC(2020, 0, 1), 14);
    const oldest = join(backups, videoFolderOf(older[0] ?? ''), shared);
    for (const [index, name] of older.entries()) {
      await writeFile(join(backups, name), 'an older backup', { mode: 0o600 });
      await mkdir(join(backups, videoFolderOf(name), organisation), {
        recursive: true,
        mode: 0o700,
      });
      const path = join(backups, videoFolderOf(name), shared);
      await (index === 0 ? copyFile(join(videos, shared), path) : link(oldest, path));
    }
    await mkdir(join(backups, 'herstelcoach-before-upgrade.videos'));
    const names = runNames('20300101T000000Z');

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect((await readdir(backups)).sort()).toEqual(
      [
        ...older.slice(1).flatMap((name) => [name, videoFolderOf(name)]),
        'herstelcoach-before-upgrade.videos',
        names.dump,
        names.videos,
      ].sort(),
    );
    const made = await lstat(join(backups, names.videos, shared));
    expect(made.isFile()).toBe(true);
    expect(made.ino).toBe((await lstat(join(backups, videoFolderOf(older[13] ?? ''), shared))).ino);
    expect(made.nlink).toBe(14);
    for (const name of [...older.slice(1).map(videoFolderOf), names.videos]) {
      expect(await readFile(join(backups, name, shared), 'utf8'), name).toBe(`the video ${shared}`);
    }
  });

  // A pass-through stand-in for `cp`: the video removed by the server between the script finding
  // it and the copy, which a real run cannot be timed to produce.
  it('leaves out a video removed while it is copied, and completes', async () => {
    const organisation = randomUUID();
    const held = await putVideo(videos, organisation);
    const removed = await putVideo(videos, organisation);
    await writeTool(
      tools,
      'cp',
      `#!/bin/sh
for argument do
  if [ "$argument" = '${join(videos, removed)}' ]; then
    rm -f -- "$argument"
  fi
done
exec '${onPath('cp')}' "$@"
`,
    );

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(await filesBelow(join(backups, runNames('20300101T000000Z').videos))).toEqual([held]);
  });

  it.each([
    { mode: 0o755, shown: '0755' },
    { mode: 0o400, shown: '0400' },
  ])('gives a copy of a video of mode $shown the mode 0600', async ({ mode }) => {
    const video = await putVideo(videos, randomUUID());
    await chmod(join(videos, video), mode);

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const copy = await lstat(join(backups, runNames('20300101T000000Z').videos, video));
    expect(copy.mode & 0o777).toBe(0o600);
  });

  it('links from the newest completed run, not an older one', async () => {
    const organisation = randomUUID();
    await putVideo(videos, organisation);
    expect((await runAt('20300101T000000Z')).code).toBe(0);
    const added = await putVideo(videos, organisation);
    expect((await runAt('20300102T000000Z')).code).toBe(0);

    const result = await runAt('20300103T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const linked = await lstat(join(backups, runNames('20300103T000000Z').videos, added));
    const second = await lstat(join(backups, runNames('20300102T000000Z').videos, added));
    expect(linked.ino).toBe(second.ino);
    expect(linked.nlink).toBe(2);
  });

  it('fails when its folder cannot be named, removing its dump and leaving no partial folder', async () => {
    const names = runNames('20300101T000000Z');
    // A folder of the run's name with no dump beside it, which the rename cannot replace.
    const taken = join(backups, names.videos, randomUUID());
    await mkdir(taken, { recursive: true });
    await writeFile(join(taken, 'left.mp4'), 'left there');
    await putVideo(videos, randomUUID());

    const result = await runAt('20300101T000000Z');

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`could not name the video folder ${names.videos}`);
    expect(await readdir(backups)).toEqual([names.videos]);
    expect(await readFile(join(taken, 'left.mp4'), 'utf8')).toBe('left there');
  });

  it('removes, after the rotation, a stamped folder whose dump is gone, and keeps any other', async () => {
    const orphan = join(backups, 'herstelcoach-20200101T000000Z.videos');
    await mkdir(join(orphan, randomUUID()), { recursive: true });
    const kept = stampedNames(Date.UTC(2020, 0, 2), 1)[0] ?? '';
    await writeFile(join(backups, kept), 'an older backup', { mode: 0o600 });
    await mkdir(join(backups, videoFolderOf(kept)));
    await mkdir(join(backups, 'herstelcoach-before-upgrade.videos'));
    const names = runNames('20300101T000000Z');

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect((await readdir(backups)).sort()).toEqual(
      [
        kept,
        videoFolderOf(kept),
        'herstelcoach-before-upgrade.videos',
        names.dump,
        names.videos,
      ].sort(),
    );
  });

  // A pass-through stand-in for `cp`: a link put in the video's place by a server taken over,
  // between the script's check and the copy, which a real run cannot be timed to produce.
  it('leaves out a video a link replaced while it is copied, and copies nothing it points to', async () => {
    const organisation = randomUUID();
    const held = await putVideo(videos, organisation);
    const replaced = await putVideo(videos, organisation);
    const secret = join(folder, 'secret');
    await writeFile(secret, 'a secret the backup container can read');
    await writeTool(
      tools,
      'cp',
      `#!/bin/sh
for argument do
  if [ "$argument" = '${join(videos, replaced)}' ]; then
    rm -f -- "$argument"
    ln -s '${secret}' "$argument"
  fi
done
exec '${onPath('cp')}' "$@"
`,
    );

    const result = await runAt('20300101T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(await filesBelow(join(backups, runNames('20300101T000000Z').videos))).toEqual([held]);
    for (const path of await filesBelow(backups)) {
      expect(await readFile(join(backups, path), 'utf8'), path).not.toContain('a secret');
    }
  });

  it("copies a video afresh when the previous run's file is a link, and links nothing it points to", async () => {
    const organisation = randomUUID();
    const video = await putVideo(videos, organisation);
    expect((await runAt('20300101T000000Z')).code).toBe(0);
    const secret = join(folder, 'secret');
    await writeFile(secret, 'a secret the backup container can read');
    const earlier = join(backups, runNames('20300101T000000Z').videos, video);
    await rm(earlier);
    await symlink(secret, earlier);

    const result = await runAt('20300102T000000Z');

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const path = join(backups, runNames('20300102T000000Z').videos, video);
    const copy = await lstat(path);
    expect(copy.isFile()).toBe(true);
    expect(copy.nlink).toBe(1);
    expect(await readFile(path, 'utf8')).toBe(`the video ${video}`);
  });

  // Root reads a file or folder of mode 0000 all the same, so these three mean nothing when the
  // tests run as root, and are skipped there.
  it.skipIf(asRoot)(
    'fails, leaving nothing behind and naming the file, when a video cannot be read',
    async () => {
      const unreadable = await putVideo(videos, randomUUID());
      await chmod(join(videos, unreadable), 0o000);

      const result = await runAt('20300101T000000Z');

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(unreadable);
      expect(await readdir(backups)).toEqual([]);
    },
  );

  it.each([
    ['empty', async () => ''],
    ['a path where nothing is', async () => join(folder, 'absent')],
    [
      'a file',
      async () => {
        await writeFile(join(folder, 'a-file'), '');
        return join(folder, 'a-file');
      },
    ],
  ])('stops before writing anything when VIDEO_DIR is %s', async (_, videoDir) => {
    videos = await videoDir();

    const result = await runAt('20300101T000000Z');

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('VIDEO_DIR');
    expect(await readdir(backups)).toEqual([]);
  });

  it.skipIf(asRoot)(
    'stops before writing anything when VIDEO_DIR is a folder that cannot be read',
    async () => {
      videos = join(folder, 'closed');
      await mkdir(videos, { mode: 0o000 });

      const result = await runAt('20300101T000000Z');

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('VIDEO_DIR');
      expect(await readdir(backups)).toEqual([]);
    },
  );

  it.skipIf(asRoot)(
    "fails, leaving nothing behind and naming it, when an organisation's folder cannot be read",
    async () => {
      const organisation = randomUUID();
      await putVideo(videos, organisation);
      await chmod(join(videos, organisation), 0o000);
      try {
        const result = await runAt('20300101T000000Z');

        expect(result.code).not.toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(join(videos, organisation));
        expect(await readdir(backups)).toEqual([]);
      } finally {
        await chmod(join(videos, organisation), 0o700);
      }
    },
  );
});

/** The four tables whose `ended_at` the restore sets. */
const endingTables = ['sessions', 'invitations', 'password_resets', 'second_step_links'];

/** The start of each message `restore-check.sql` refuses with, in the order it checks. */
const refusals = {
  connection: (owner: string, connected: string) =>
    `restore refused: it must connect as the owner role ${owner}, which may not be a superuser; ` +
    `it is connected as ${connected}`,
  relations: 'restore refused: the public schema already holds relations',
  missing: (role: string) => `restore refused: the role ${role} does not exist`,
  member: (role: string) =>
    `restore refused: the role ${role} is a member of another role, or another role is a member of it`,
  settings: (role: string) =>
    `restore refused: the role ${role} has role-level settings, or settings are stored for this database`,
  attributes: (role: string) =>
    `restore refused: the role ${role} has other attributes than the init script gives it`,
};

/** The messages of the checks `end-sessions-and-links.sql` makes on the restored database. */
const restoredRefusals = {
  open: (table: string) =>
    `restore refused: the table ${table} still has a row with no ended_at after the restore ended them`,
  isolation: (tables: string) =>
    `restore refused: these tables hold an organisation's data but have row-level security off ` +
    `or no policy: ${tables}`,
};

/** The message of the check `database-rights.sql` makes after it has set the rights. */
const rightsRefusal = (database: string, role: string) =>
  `the database-level rights of ${database} were not set: PUBLIC still holds CONNECT or ` +
  `TEMPORARY there, or ${role} lacks CONNECT`;

/** The video directory a restore test restores into: an empty one, made for each test. */
let restoredVideos: string;

/**
 * Runs `restore.sh` on `file` into the target and `restoredVideos`, as the owner role, with
 * `options` before the file, under the umask 022 as `runBackupScript` runs `backup.sh`.
 */
function runRestore(
  file: string,
  changes: Readonly<Record<string, string>> = {},
  options: readonly string[] = [],
): Promise<Run> {
  return run(
    '/bin/sh',
    ['-c', 'umask 022 && exec "$0" "$@"', restoreScript, ...options, file],
    scriptEnvironment(BACKUP_TARGET_DATABASE, { VIDEO_DIR: restoredVideos, ...changes }),
  );
}

/** The line `restore.sh` prints for an exercise whose ready video has no file. */
function missingLine(exercise: Exercise): string {
  return (
    `video file missing: exercise ${exercise.id} of organisation ${exercise.organisationId}, ` +
    `video ${exercise.videoId}`
  );
}

/** The lines of a restore's output that name an exercise left without its video file. */
function missingIn(stdout: string): string[] {
  return stdout.split('\n').filter((line) => line.startsWith('video file missing: '));
}

/** The last line of a restore's output: how many exercises are left without their video file. */
function missingCount(count: number): string {
  return `restore.sh: exercises with a ready video but no file: ${count}`;
}

function lastLine(stdout: string): string | undefined {
  return stdout.trimEnd().split('\n').at(-1);
}

/** Runs `restore.sh` on `file` into the target, with the tools in `tools` first on `PATH`. */
function runRestoreWith(tools: string, file: string): Promise<Run> {
  return runRestore(file, { PATH: `${tools}:${process.env.PATH ?? ''}` });
}

/**
 * Runs `restore-check.sql` alone on the target, with the two role names it is given, connected as
 * `user`: the owner role unless another is named.
 */
function runRestoreCheck(
  roles: { owner_role: string; app_role: string },
  user: string = OWNER_ROLE,
): Promise<Run> {
  return run(
    'psql',
    [
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '--single-transaction',
      '-v',
      `owner_role=${roles.owner_role}`,
      '-v',
      `app_role=${roles.app_role}`,
      '-f',
      restoreCheck,
    ],
    scriptEnvironment(BACKUP_TARGET_DATABASE, { PGUSER: user }),
  );
}

/**
 * Runs `database-rights.sql` alone on the target, connected as `user`, outside a transaction as the
 * database's init script runs it.
 */
function runDatabaseRights(user: string): Promise<Run> {
  return run(
    'psql',
    ['-X', '-v', 'ON_ERROR_STOP=1', '-v', `app_role=${APPLICATION_ROLE}`, '-f', databaseRights],
    scriptEnvironment(BACKUP_TARGET_DATABASE, { PGUSER: user }),
  );
}

/**
 * Makes a backup of the source after the owner role has run `change` on it, into `into`, and runs
 * `undo` once the backup is written, whether or not it was; returns the backup's path.
 */
async function backupOfChangedSource(into: string, change: string, undo: string): Promise<string> {
  await asOwner(BACKUP_SOURCE_DATABASE, (client) => client.query(change));
  try {
    const made = await runBackup(into);
    if (made.code !== 0) {
      throw new Error(`backup.sh failed: ${made.stderr}`);
    }
    return join(into, made.stdout.split(' ')[0] ?? '');
  } finally {
    await asOwner(BACKUP_SOURCE_DATABASE, (client) => client.query(undo));
  }
}

/** Runs `work` with a setting stored for the target database, reset afterwards. */
async function withTargetSetting(work: () => Promise<void>): Promise<void> {
  const database = escapeIdentifier(BACKUP_TARGET_DATABASE);
  await asOwner(BACKUP_TARGET_DATABASE, (client) =>
    client.query(`alter database ${database} set lock_timeout = '1min'`),
  );
  try {
    await work();
  } finally {
    await asOwner(BACKUP_TARGET_DATABASE, (client) =>
      client.query(`alter database ${database} reset lock_timeout`),
    );
  }
}

const restoreTemporary = /^herstelcoach-restore\.[A-Za-z0-9]+$/;
const emittedCopy = 'emitted.sql';

/**
 * A stand-in for `tool` that passes every call on to the real one, found on the test's own
 * `PATH`. Asked for `--version`, it prints `reports` instead when one is given. The real tools
 * print one line, recorded from the installed ones as `psql (PostgreSQL) 16.16 (Ubuntu
 * 16.16-0ubuntu0.24.04.1)` and `pg_restore (PostgreSQL) 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)`;
 * the lines the tests pass as `reports` follow that form, with versions that are made up (no
 * source — implementation-derived). Its first other call — for psql, the restore's load, before
 * the list of missing videos — it notes in `<tool>.called` in `tools`, one argument to a line. On
 * any other call it copies a file of the restore's temporary naming among its arguments to
 * `emitted.sql` there, and adds `after` — shell text — to the arguments it passes on.
 */
function passOn(tools: string, tool: string, { reports = '', after = '' } = {}): string {
  const real = onPath(tool);
  const called = join(tools, `${tool}.called`);
  return `#!/bin/sh
if [ "$1" = --version ]; then
  ${reports === '' ? `exec '${real}' "$@"` : `echo '${reports}'; exit 0`}
fi
if [ ! -e '${called}' ]; then
  printf '%s\\n' "$@" > '${called}'
fi
for argument do
  case $argument in
    /tmp/herstelcoach-restore.*) cp "$argument" '${join(tools, emittedCopy)}' ;;
  esac
done
exec '${real}' "$@" ${after}
`;
}

/** The files of the restore's temporary naming in `/tmp`. */
async function restoreTemporaries(): Promise<string[]> {
  return (await readdir('/tmp')).filter((name) => restoreTemporary.test(name));
}

/**
 * Empties the target and gives it back the database-level rights the setup left there: CONNECT
 * for everyone, TEMPORARY for the owner role alone, and nothing granted to the application role.
 * Clears the setting `withTargetSetting` stores, which a run stopped inside it leaves behind.
 */
async function freshTarget(): Promise<void> {
  await emptyDatabase(BACKUP_TARGET_DATABASE);
  await asOwner(BACKUP_TARGET_DATABASE, async (client) => {
    const database = escapeIdentifier(BACKUP_TARGET_DATABASE);
    await client.query(`alter database ${database} reset lock_timeout`);
    await client.query(`grant connect on database ${database} to public`);
    await client.query(`revoke temporary on database ${database} from public`);
    await client.query(
      `revoke all on database ${database} from ${escapeIdentifier(APPLICATION_ROLE)}`,
    );
  });
}

type DatabaseState = { schemas: string[]; relations: string[]; rights: string | null };

/** The schemas, the relations in `public` and the database-level rights of `database`. */
async function stateOf(database: string): Promise<DatabaseState> {
  const schemas = await schemasOf(database);
  return asOwner(database, async (client) => {
    const relations = await client.query<{ name: string }>(
      `select relname as name from pg_class
        where relnamespace = 'public'::regnamespace order by 1`,
    );
    const rights = await client.query<{ rights: string | null }>(
      'select datacl::text as rights from pg_database where datname = current_database()',
    );
    return {
      schemas,
      relations: relations.rows.map((row) => row.name),
      rights: rights.rows[0]?.rights ?? null,
    };
  });
}

/** What everyone, the application role and the owner role may do on `database` as a whole. */
async function rightsOf(database: string): Promise<Record<string, boolean>> {
  return asOwner(database, async (client) => {
    const { rows } = await client.query<Record<string, boolean>>(
      `select has_database_privilege('public', d.oid, 'CONNECT') as "publicConnects",
              has_database_privilege('public', d.oid, 'TEMPORARY') as "publicMakesTemporary",
              has_database_privilege($1, d.oid, 'CONNECT') as "applicationConnects",
              has_database_privilege($1, d.oid, 'TEMPORARY') as "applicationMakesTemporary",
              has_database_privilege($2, d.oid, 'TEMPORARY') as "ownerMakesTemporary"
         from pg_database d where d.datname = current_database()`,
      [APPLICATION_ROLE, OWNER_ROLE],
    );
    return rows[0] ?? {};
  });
}

/**
 * Every row of every table of `database`, by `<schema>.<table>`, each row as the text of its JSON
 * and sorted; without `ended_at` in the four tables the restore ends, unless `withEndedAt`. The
 * tables are found in the catalogue, every schema but PostgreSQL's own.
 */
async function rowsOf(
  database: string,
  { withEndedAt }: { withEndedAt: boolean },
): Promise<Record<string, string[]>> {
  return asOwner(database, async (client) => {
    const tables = await client.query<{ schema: string; name: string }>(
      `select schemaname as schema, tablename as name from pg_tables
        where schemaname not like 'pg\\_%' and schemaname <> 'information_schema'
        order by 1, 2`,
    );
    const found: Record<string, string[]> = {};
    for (const { schema, name } of tables.rows) {
      const leftOut =
        !withEndedAt && schema === 'public' && endingTables.includes(name) ? ` - 'ended_at'` : '';
      const { rows } = await client.query<{ row: string }>(
        `select (to_jsonb(t)${leftOut})::text as row
           from ${escapeIdentifier(schema)}.${escapeIdentifier(name)} t order by 1`,
      );
      found[`${schema}.${name}`] = rows.map((row) => row.row);
    }
    return found;
  });
}

/** The `ended_at` of every row of the four tables the restore ends, by table and id. */
async function endsOf(database: string): Promise<Record<string, Record<string, Date | null>>> {
  return asOwner(database, async (client) => {
    const found: Record<string, Record<string, Date | null>> = {};
    for (const table of endingTables) {
      const { rows } = await client.query<{ id: string; ended_at: Date | null }>(
        `select id, ended_at from public.${escapeIdentifier(table)}`,
      );
      found[table] = Object.fromEntries(rows.map((row) => [row.id, row.ended_at]));
    }
    return found;
  });
}

/** The schema checks' catalogue rules, run on `database` as the owner role. */
async function schemaViolationsOf(database: string): Promise<string[]> {
  const pool = new Pool({ connectionString: localDatabaseUrl(OWNER_ROLE, database, process.env) });
  try {
    const client = await pool.connect();
    try {
      await client.query('begin');
      return await checkSchema(client, expectedSchema);
    } finally {
      await client.query('rollback');
      client.release();
    }
  } finally {
    await pool.end();
  }
}

/** The source's exercises with an uploaded, ready video, and where the server holds their files. */
type SourceVideos = {
  /** One per organisation, its file in the video directory throughout the backup. */
  held: { exercise: Exercise; path: string; bytes: Buffer }[];
  /** Its file in the video directory only while the dump is written. */
  meanwhile: Exercise;
};

/**
 * Adds to the source two organisations, each with a practitioner's exercise whose ready video's
 * file is written into `videos`, and one whose video is being prepared and one whose video failed,
 * neither with a file; and in the first, one more ready exercise whose file `meanwhile` is for the
 * backup to place.
 */
async function addSourceVideos(videos: string): Promise<SourceVideos> {
  const held: SourceVideos['held'] = [];
  let meanwhile: Exercise | undefined;
  const upload = (videoState: 'ready' | 'being_prepared' | 'failed') => ({
    videoId: randomUUID(),
    videoState,
    videoUploadedAt: at,
  });
  for (const organisation of await twoOrganisations()) {
    const practitioner = await makeAccount(organisation, { role: 'practitioner' });
    const exercise = await makeExercise(practitioner, upload('ready'));
    const path = videoPath(exercise.organisationId, exercise.videoId ?? '');
    const bytes = randomBytes(4096);
    await mkdir(join(videos, exercise.organisationId), { recursive: true, mode: 0o755 });
    await writeFile(join(videos, path), bytes, { mode: 0o644 });
    held.push({ exercise, path, bytes });
    await makeExercise(practitioner, upload('being_prepared'));
    await makeExercise(practitioner, upload('failed'));
    meanwhile ??= await makeExercise(practitioner, upload('ready'));
  }
  if (meanwhile === undefined) {
    throw new Error('twoOrganisations made no organisation');
  }
  return { held, meanwhile };
}

/**
 * A pass-through stand-in for `pg_dump`: the real one runs, and the video file `file` is in the
 * video directory only while it does — placed after the backup's first copy and removed before its
 * second, which a real run cannot be timed to produce.
 */
function dumpWithVideoMeanwhile(file: string): string {
  const real = onPath('pg_dump');
  return `#!/bin/sh
if [ "$1" = --version ]; then
  exec '${real}' "$@"
fi
printf 'ready meanwhile' > '${file}'
'${real}' "$@" || exit
rm -f -- '${file}'
`;
}

/** The lines of `stderr` that carry a refusal of `restore-check.sql`. */
function refusalsIn(stderr: string): string[] {
  return stderr.split('\n').filter((line) => line.includes('restore refused'));
}

describe('restore.sh', () => {
  let filled: FilledSource;
  let backups: string;
  let backup: string;
  let sourceFolder: string;
  let sourceVideos: SourceVideos;
  // A time before the sessions and links of the source expire.
  const checkedAt = new Date('2026-12-15T09:00:00.000Z');

  beforeAll(async () => {
    filled = await filledSource();
    backups = await mkdtemp(join(tmpdir(), 'herstelcoach-restore-test-'));
    sourceFolder = await mkdtemp(join(tmpdir(), 'herstelcoach-restore-source-'));
    const videos = join(sourceFolder, 'videos');
    const tools = join(sourceFolder, 'tools');
    await mkdir(videos);
    await mkdir(tools);
    sourceVideos = await addSourceVideos(videos);
    const { meanwhile } = sourceVideos;
    await writeTool(
      tools,
      'pg_dump',
      dumpWithVideoMeanwhile(
        join(videos, videoPath(meanwhile.organisationId, meanwhile.videoId ?? '')),
      ),
    );
    const made = await runBackupWith(tools, backups, videos);
    if (made.code !== 0) {
      throw new Error(`backup.sh failed: ${made.stderr}`);
    }
    backup = join(backups, made.stdout.split(' ')[0] ?? '');
  }, slowSetup);

  afterAll(async () => {
    await rm(backups, { recursive: true, force: true });
    await rm(sourceFolder, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await freshTarget();
    restoredVideos = join(folder, 'restored-videos');
    await mkdir(restoredVideos, { mode: 0o700 });
  });

  /**
   * A copy of the backup in the folder `into`, named for `stamp`, with an empty video folder beside
   * it unless `withVideos` is false; returns the paths of both.
   */
  async function backupCopy(
    into: string,
    { stamp = '20300101T000000Z', withVideos = true } = {},
  ): Promise<{ dump: string; videos: string }> {
    const names = runNames(stamp);
    const copy = { dump: join(into, names.dump), videos: join(into, names.videos) };
    await mkdir(into, { recursive: true });
    await copyFile(backup, copy.dump);
    if (withVideos) {
      await mkdir(copy.videos, { mode: 0o700 });
    }
    return copy;
  }

  it(
    'restores every row of every table into the emptied target, but the ended_at it sets, and every video file byte for byte into the empty video directory, lists the one removed between the backup’s two copies, and removes its temporary file',
    async () => {
      const temporaries = await restoreTemporaries();

      const result = await runRestore(backup);

      expect(result.code, result.stderr).toBe(0);
      const { held, meanwhile } = sourceVideos;
      expect(await readdir(restoredVideos)).toEqual(
        held.map(({ exercise }) => exercise.organisationId).sort(),
      );
      expect(await filesBelow(restoredVideos)).toEqual(held.map(({ path }) => path).sort());
      for (const { path, bytes } of held) {
        expect(await readFile(join(restoredVideos, path)), path).toEqual(bytes);
      }
      expect(missingIn(result.stdout)).toEqual([missingLine(meanwhile)]);
      expect(lastLine(result.stdout)).toBe(missingCount(1));
      const inSource = await rowsOf(BACKUP_SOURCE_DATABASE, { withEndedAt: false });
      expect(Object.keys(inSource)).toEqual(
        expect.arrayContaining([
          'drizzle.__drizzle_migrations',
          'public.sessions',
          'public.sign_in_attempts',
          'public.team_memberships',
        ]),
      );
      for (const [table, rows] of Object.entries(inSource)) {
        expect(rows.length, table).toBeGreaterThan(0);
      }
      expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: false })).toEqual(inSource);
      expect(await restoreTemporaries()).toEqual(temporaries);
    },
    slowSetup,
  );

  it(
    'leaves a database the schema checks pass on',
    async () => {
      expect(await schemaViolationsOf(BACKUP_TARGET_DATABASE)).not.toEqual([]);

      expect((await runRestore(backup)).code).toBe(0);

      expect(await schemaViolationsOf(BACKUP_TARGET_DATABASE)).toEqual([]);
    },
    slowSetup,
  );

  it(
    "ends every session and link open before the backup, keeps an earlier end as it was, and the server's session check refuses a session from before the backup",
    async () => {
      const clock = testClock(checkedAt);
      for (const token of filled.openTokens) {
        expect(await sessionLetsIn(BACKUP_SOURCE_DATABASE, token, clock)).toBe(true);
      }
      const before = await endsOf(BACKUP_SOURCE_DATABASE);

      expect((await runRestore(backup)).code).toBe(0);

      const after = await endsOf(BACKUP_TARGET_DATABASE);
      for (const table of endingTables) {
        const open = Object.entries(before[table] ?? {}).filter(([, ended]) => ended === null);
        expect(open.length, table).toBeGreaterThan(0);
        expect(Object.values(before[table] ?? {}), table).toContainEqual(at);
        expect(Object.keys(after[table] ?? {}).sort(), table).toEqual(
          Object.keys(before[table] ?? {}).sort(),
        );
        for (const [id, ended] of Object.entries(after[table] ?? {})) {
          expect(ended, `${table} ${id}`).toBeInstanceOf(Date);
          const earlier = before[table]?.[id];
          if (earlier !== null && earlier !== undefined) {
            expect(ended, `${table} ${id}`).toEqual(earlier);
          }
        }
      }
      for (const token of [...filled.openTokens, ...filled.endedTokens]) {
        expect(await sessionLetsIn(BACKUP_TARGET_DATABASE, token, clock)).toBe(false);
      }
    },
    slowSetup,
  );

  it(
    'takes CONNECT and TEMPORARY on the database from everyone, and gives CONNECT to the application role',
    async () => {
      expect(await rightsOf(BACKUP_TARGET_DATABASE)).toMatchObject({
        publicConnects: true,
        applicationMakesTemporary: false,
      });

      expect((await runRestore(backup)).code).toBe(0);

      expect(await rightsOf(BACKUP_TARGET_DATABASE)).toEqual({
        publicConnects: false,
        publicMakesTemporary: false,
        applicationConnects: true,
        applicationMakesTemporary: false,
        ownerMakesTemporary: true,
      });
    },
    slowSetup,
  );

  it('database-rights.sql fails, run as the application role, which cannot take the rights, and leaves them as they were', async () => {
    const before = await stateOf(BACKUP_TARGET_DATABASE);
    expect(await rightsOf(BACKUP_TARGET_DATABASE)).toMatchObject({ publicConnects: true });

    const result = await runDatabaseRights(APPLICATION_ROLE);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(rightsRefusal(BACKUP_TARGET_DATABASE, APPLICATION_ROLE));
    expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
  });

  it.each([
    ...endingTables.map((table) => ({
      what: `a trigger keeps a row of ${table} open`,
      change: `create function public.keep_open() returns trigger language plpgsql
                 as $$ begin new.ended_at := null; return new; end $$;
               create trigger keep_open before update on public.${table}
                 for each row execute function public.keep_open();`,
      undo: `drop trigger keep_open on public.${table}; drop function public.keep_open();`,
      reason: restoredRefusals.open(table),
    })),
    {
      what: 'a table with an organisation_id has row-level security off',
      change: 'alter table public.recovery_codes disable row level security',
      undo: 'alter table public.recovery_codes enable row level security',
      reason: restoredRefusals.isolation('recovery_codes'),
    },
    {
      what: 'the organisations table, which isolates on its id, has row-level security off',
      change: 'alter table public.organisations disable row level security',
      undo: 'alter table public.organisations enable row level security',
      reason: restoredRefusals.isolation('organisations'),
    },
    {
      what: 'a table with an organisation_id has no policy',
      change: `create table public.unguarded (organisation_id uuid);
               alter table public.unguarded enable row level security;`,
      undo: 'drop table public.unguarded',
      reason: restoredRefusals.isolation('unguarded'),
    },
  ])(
    'refuses a backup in which $what, after the load, and leaves no relation in public',
    async ({ change, undo, reason }) => {
      const changed = await backupOfChangedSource(folder, change, undo);
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestore(changed);

      expect(result.code).not.toBe(0);
      expect(refusalsIn(result.stderr)).toEqual([expect.stringContaining(reason)]);
      expect(before.relations).toEqual([]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    },
    slowSetup,
  );

  // A backup cannot carry this case: pg_dump refuses to dump a table under FORCE ROW LEVEL
  // SECURITY that hides rows from its owner ("query would be affected by row-level security policy
  // for table "sessions""), and the SQL pg_restore emits sets row_security off in its own header.
  // So the file runs alone on a restored target, after a statement that turns row_security on, in
  // one session and transaction, as the backup's SQL runs before it in the restore.
  it(
    'end-sessions-and-links.sql fails, rather than ending nothing, when the sessions are hidden from the owner role and row_security was turned on before it, and changes nothing',
    async () => {
      expect((await runRestore(backup)).code).toBe(0);
      await asOwner(BACKUP_TARGET_DATABASE, (client) =>
        client.query(
          `update public.sessions set ended_at = null;
           create policy hide_every_row on public.sessions as restrictive for all to public
             using (false);
           alter table public.sessions force row level security;`,
        ),
      );

      const result = await run(
        'psql',
        [
          '-X',
          '-v',
          'ON_ERROR_STOP=1',
          '--single-transaction',
          '-c',
          'set row_security = on',
          '-f',
          endSessionsAndLinks,
        ],
        scriptEnvironment(BACKUP_TARGET_DATABASE),
      );

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain(
        'ERROR:  query would be affected by row-level security policy for table "sessions"',
      );
      const stillOpen = await asOwner(BACKUP_TARGET_DATABASE, async (client) => {
        await client.query('alter table public.sessions no force row level security');
        const { rows } = await client.query<{ open: number }>(
          'select count(*)::int as open from public.sessions where ended_at is null',
        );
        return rows[0]?.open;
      });
      expect(stillOpen).toBe(filled.openTokens.length + filled.endedTokens.length);
    },
    slowSetup,
  );

  // A text check: a backup's SQL that changes search_path after the header pg_restore emits cannot
  // be produced by pg_dump from a source, so the search_path pin is held by this check alone.
  it('end-sessions-and-links.sql pins search_path and row_security before its first update', async () => {
    const statements = (await readFile(endSessionsAndLinks, 'utf8'))
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('--'));

    expect(statements.slice(0, 2)).toEqual([
      'set search_path = pg_catalog, pg_temp;',
      'set row_security = off;',
    ]);
    expect(statements[2]).toMatch(/^update /);
  });

  it(
    'replays the SQL pg_restore emits, marked with \\restrict, through one psql transaction on the four inputs in order',
    async () => {
      const { tools } = await toolsAndBackups();
      await writeTool(tools, 'psql', passOn(tools, 'psql'));

      const result = await runRestoreWith(tools, backup);

      expect(result.code, result.stderr).toBe(0);
      const called = (await readFile(join(tools, 'psql.called'), 'utf8')).trimEnd().split('\n');
      const inputs = called.slice(8);
      expect(called.slice(0, 8)).toEqual([
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '--single-transaction',
        '-v',
        `owner_role=${OWNER_ROLE}`,
        '-v',
        `app_role=${APPLICATION_ROLE}`,
      ]);
      expect(inputs.filter((_, at) => at % 2 === 0)).toEqual(['-f', '-f', '-f', '-f']);
      const files = inputs.filter((_, at) => at % 2 === 1).map((file) => resolve(file));
      expect(files).toEqual([
        restoreCheck,
        expect.stringMatching(/^\/tmp\/herstelcoach-restore\.[A-Za-z0-9]+$/),
        databaseRights,
        endSessionsAndLinks,
      ]);
      expect(existsSync(files[1] ?? '')).toBe(false);
      // The meta-commands of the emitted SQL: a COPY's data line can start with a backslash too,
      // but never with one followed by a lower-case letter.
      const emitted = (await readFile(join(tools, emittedCopy), 'utf8')).split('\n');
      const metaCommands = emitted.filter((line) => /^\\[a-z]/.test(line));
      expect(metaCommands).toEqual([
        expect.stringMatching(/^\\restrict [A-Za-z0-9]+$/),
        expect.stringMatching(/^\\unrestrict [A-Za-z0-9]+$/),
      ]);
      expect(metaCommands[1]?.split(' ')[1]).toBe(metaCommands[0]?.split(' ')[1]);
      expect(emitted.findIndex((line) => line.startsWith('CREATE'))).toBeGreaterThan(
        emitted.indexOf(metaCommands[0] ?? ''),
      );
    },
    slowSetup,
  );

  it(
    'refuses a restore into the database it restored, naming the relations in public, and changes nothing, in the database or in an empty video directory',
    async () => {
      expect((await runRestore(backup)).code).toBe(0);
      const rows = await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: true });
      const state = await stateOf(BACKUP_TARGET_DATABASE);
      const emptyVideos = join(folder, 'empty-videos');
      await mkdir(emptyVideos);

      const again = await runRestore(backup, { VIDEO_DIR: emptyVideos });

      expect(again.code).not.toBe(0);
      expect(refusalsIn(again.stderr)).toEqual([expect.stringContaining(refusals.relations)]);
      expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: true })).toEqual(rows);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(state);
      expect(await readdir(emptyVideos)).toEqual([]);
    },
    slowSetup,
  );

  describe('restore-check.sql, run alone on the emptied target', () => {
    const absent = 'herstelcoach_check_absent';

    it('passes with the two roles the init script makes, and changes nothing', async () => {
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestoreCheck({ owner_role: OWNER_ROLE, app_role: APPLICATION_ROLE });

      expect(result.code, result.stderr).toBe(0);
      expect(refusalsIn(result.stderr)).toEqual([]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    });

    it.each([false, true])(
      'refuses when it connects as the application role, first of all (relations in public: %s), and changes nothing',
      async (relations) => {
        if (relations) {
          await asOwner(BACKUP_TARGET_DATABASE, (client) =>
            client.query('create table public.left_behind (id int)'),
          );
        }
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestoreCheck(
          { owner_role: OWNER_ROLE, app_role: APPLICATION_ROLE },
          APPLICATION_ROLE,
        );

        expect(result.code).not.toBe(0);
        expect(refusalsIn(result.stderr)).toEqual([
          expect.stringContaining(refusals.connection(OWNER_ROLE, APPLICATION_ROLE)),
        ]);
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      },
    );

    // The test connects as the owner role, so an owner_role naming any other role is refused by
    // the first check, before that role is looked at. The only roles that can log in here are the
    // two fixed ones, so the checks after it are shown on app_role.
    it.each([CHECK_MEMBER_ROLE, CHECK_SETTING_ROLE, CHECK_NOLOGIN_ROLE, absent])(
      'refuses %s as owner_role, connected as the owner role, for the connection',
      async (role) => {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestoreCheck({ owner_role: role, app_role: APPLICATION_ROLE });

        expect(result.code).not.toBe(0);
        expect(refusalsIn(result.stderr)).toEqual([
          expect.stringContaining(refusals.connection(role, OWNER_ROLE)),
        ]);
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      },
    );

    // herstelcoach_check_nologin has a member, herstelcoach_check_member, so the membership check
    // refuses it before its attributes are compared. pg_database_owner, which PostgreSQL makes and
    // which cannot be given a member, differs from the init script's roles in its attributes
    // alone: it cannot log in.
    it.each([
      [CHECK_MEMBER_ROLE, refusals.member(CHECK_MEMBER_ROLE)],
      [CHECK_NOLOGIN_ROLE, refusals.member(CHECK_NOLOGIN_ROLE)],
      [CHECK_SETTING_ROLE, refusals.settings(CHECK_SETTING_ROLE)],
      ['pg_database_owner', refusals.attributes('pg_database_owner')],
      [absent, refusals.missing(absent)],
    ])('refuses %s as app_role, with the message "%s"', async (role, reason) => {
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestoreCheck({ owner_role: OWNER_ROLE, app_role: role });

      expect(result.code).not.toBe(0);
      expect(refusalsIn(result.stderr)).toEqual([expect.stringContaining(reason)]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    });

    it('names the relations in public before a missing role', async () => {
      await asOwner(BACKUP_TARGET_DATABASE, (client) =>
        client.query('create table public.left_behind (id int)'),
      );

      const result = await runRestoreCheck({ owner_role: OWNER_ROLE, app_role: absent });

      expect(result.code).not.toBe(0);
      expect(refusalsIn(result.stderr)).toEqual([expect.stringContaining(refusals.relations)]);
    });

    it('refuses a setting stored for the target database, naming the owner role first', async () => {
      await withTargetSetting(async () => {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestoreCheck({
          owner_role: OWNER_ROLE,
          app_role: APPLICATION_ROLE,
        });

        expect(result.code).not.toBe(0);
        expect(refusalsIn(result.stderr)).toEqual([
          expect.stringContaining(refusals.settings(OWNER_ROLE)),
        ]);
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      });
    });

    // With a setting stored for the database, the owner role fails the settings check and app_role
    // an earlier one. The earlier check's message shows that each check runs over both roles before
    // the next, rather than every check over one role before the other.
    it.each([
      [CHECK_MEMBER_ROLE, refusals.member(CHECK_MEMBER_ROLE)],
      [absent, refusals.missing(absent)],
    ])(
      'with a setting stored for the database, refuses %s as app_role with "%s"',
      async (role, reason) => {
        await withTargetSetting(async () => {
          const result = await runRestoreCheck({ owner_role: OWNER_ROLE, app_role: role });

          expect(result.code).not.toBe(0);
          expect(refusalsIn(result.stderr)).toEqual([expect.stringContaining(reason)]);
        });
      },
    );

    // Of the six attributes, only rolcanlogin is compared against a real role here, through the
    // check roles and pg_database_owner, which cannot log in. A role that is a superuser, or can
    // create roles or databases, replicate or bypass row-level security can be made only by a
    // superuser or a role that can create roles, and this test connects as neither; those five
    // comparisons are held by this text check alone.
    it('compares each of the six attributes roleOptions names, with the value it gives', async () => {
      const setup = await readFile(
        fileURLToPath(import.meta.resolve('@herstelcoach/api/test-support/local-databases.ts')),
        'utf8',
      );
      const attributeOf: Record<string, string> = {
        login: 'rolcanlogin',
        superuser: 'rolsuper',
        createrole: 'rolcreaterole',
        createdb: 'rolcreatedb',
        replication: 'rolreplication',
        bypassrls: 'rolbypassrls',
      };
      const options = /const roleOptions = '([^']*)';/.exec(setup)?.[1]?.split(' ') ?? [];
      const expected = options
        .map((option) => {
          const negated = option.startsWith('no');
          return `${attributeOf[negated ? option.slice(2) : option]} = ${!negated}`;
        })
        .sort();
      const check = await readFile(restoreCheck, 'utf8');
      const compared = [...check.matchAll(/\b(rol[a-z]+) = (true|false)\b/g)]
        .map((match) => `${match[1]} = ${match[2]}`)
        .sort();

      expect(options).toHaveLength(6);
      expect(expected.join('\n')).not.toContain('undefined');
      expect(compared).toEqual(expected);
    });

    // The runs above prove the first check refuses a connection as another role than owner_role.
    // That it also compares the session's own role, which differs from the current one only after
    // a superuser switches role, and refuses an owner role that is a superuser, a run here cannot
    // show: only a superuser can do either or make such a role, and this test connects as neither.
    // The session_user and rolsuper clauses, and the check's place first, are held by this text
    // check alone.
    it('checks first of all the session and current role, and that the owner role is no superuser', async () => {
      const check = (await readFile(restoreCheck, 'utf8'))
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n');
      const first = /\bif\b([\s\S]*?)\bthen\b/.exec(check);
      const condition = first?.[1] ?? '';

      expect(condition).toMatch(/\bsession_user <> owner_role\b/);
      expect(condition).toMatch(/\bcurrent_user <> owner_role\b/);
      expect(condition).toMatch(/\brolname = owner_role and rolsuper\b/);
      expect(first?.index).toBeLessThan(check.indexOf('pg_class'));
      expect(first?.index).toBeLessThan(check.indexOf('already holds relations'));
    });
  });

  it(
    'refuses a truncated backup at pg_restore, before psql runs, and leaves the target and the video directory as they were',
    async () => {
      const truncated = join(folder, 'truncated.dump');
      const whole = await readFile(backup);
      await writeFile(truncated, whole.subarray(0, Math.floor(whole.length / 2)));
      await putVideo(join(folder, 'truncated.videos'), randomUUID());
      const { tools } = await toolsAndBackups();
      await writeTool(tools, 'psql', passOn(tools, 'psql'));
      const before = await stateOf(BACKUP_TARGET_DATABASE);
      const temporaries = await restoreTemporaries();

      const result = await runRestoreWith(tools, truncated);

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('pg_restore: error');
      expect(existsSync(join(tools, 'psql.called'))).toBe(false);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      expect(await restoreTemporaries()).toEqual(temporaries);
      expect(await readdir(restoredVideos)).toEqual([]);
    },
    slowSetup,
  );

  it(
    "fails inside the load on a schema the dump makes and the target already has, with the load's own message, and leaves the target and the video directory as they were",
    async () => {
      // The migration runner's own schema, the first statement of the dump that makes something.
      await asOwner(BACKUP_TARGET_DATABASE, (client) => client.query('create schema drizzle'));
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestore(backup);

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('schema "drizzle" already exists');
      expect(refusalsIn(result.stderr)).toEqual([]);
      expect(before.schemas).toEqual(['drizzle', 'public']);
      expect(before.relations).toEqual([]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      expect(await readdir(restoredVideos)).toEqual([]);
    },
    slowSetup,
  );

  // psql runs its -c and -f inputs in the order given, and --single-transaction wraps all of them
  // in one BEGIN and COMMIT, rolled back when one fails under ON_ERROR_STOP: PostgreSQL 16's psql
  // reference page (`man psql`, the options -c and -1). So the statement added after the last -f
  // runs inside the restore's transaction.
  it(
    'fails on a statement after the ending of sessions and links, and leaves no relation in public and no video file',
    async () => {
      const { tools } = await toolsAndBackups();
      await writeTool(tools, 'psql', passOn(tools, 'psql', { after: `-c 'select 1/0'` }));
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestoreWith(tools, backup);

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('division by zero');
      const called = (await readFile(join(tools, 'psql.called'), 'utf8')).trimEnd().split('\n');
      expect(called.at(-1)).toMatch(/end-sessions-and-links\.sql$/);
      expect(result.stdout).toContain('UPDATE');
      expect(before.relations).toEqual([]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      expect(await readdir(restoredVideos)).toEqual([]);
    },
    slowSetup,
  );

  // 17.12 and 15.13 have a minor of 10 or more, so only the major version refuses them.
  it.each([
    ['psql', '17.2'],
    ['psql', '17.12'],
    ['psql', '16.9'],
    ['psql', '15.13'],
    ['pg_restore', '17.2'],
    ['pg_restore', '17.12'],
    ['pg_restore', '16.9'],
    ['pg_restore', '15.13'],
  ])(
    'stops before the database is touched, naming the version, when %s reports %s',
    async (tool, version) => {
      const { tools } = await toolsAndBackups();
      for (const each of ['psql', 'pg_restore']) {
        const reports = each === tool ? `${tool} (PostgreSQL) ${version}` : '';
        await writeTool(tools, each, passOn(tools, each, { reports }));
      }
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestoreWith(tools, backup);

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`${tool} (PostgreSQL) ${version}`);
      expect(result.stderr).toContain('16.10 or later');
      expect(existsSync(join(tools, 'psql.called'))).toBe(false);
      expect(existsSync(join(tools, 'pg_restore.called'))).toBe(false);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    },
    slowSetup,
  );

  it.each([
    ['psql', ''],
    ['psql', ' (Debian 16.10-1.pgdg120+1)'],
    ['pg_restore', ''],
    ['pg_restore', ' (Debian 16.10-1.pgdg120+1)'],
  ])(
    'accepts %s reporting 16.10%s',
    async (tool, distribution) => {
      const { tools } = await toolsAndBackups();
      const reports = `${tool} (PostgreSQL) 16.10${distribution}`;
      await writeTool(tools, tool, passOn(tools, tool, { reports }));

      const result = await runRestoreWith(tools, backup);

      expect(result.code, result.stderr).toBe(0);
      expect(existsSync(join(tools, `${tool}.called`))).toBe(true);
    },
    slowSetup,
  );

  it.each([
    ['pg_restore', 'psql'],
    ['psql', 'pg_restore'],
  ])(
    'stops before the database is touched, saying so, when no %s is on PATH',
    async (missing, present) => {
      const { tools } = await toolsAndBackups();
      // The version check reads each tool's line with sed, the one tool it needs besides them.
      await symlink(onPath('sed'), join(tools, 'sed'));
      await writeTool(tools, present, passOn(tools, present));
      const before = await stateOf(BACKUP_TARGET_DATABASE);

      const result = await runRestore(backup, { PATH: tools });

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('16.10 or later');
      expect(result.stderr).toContain(`no ${missing} on PATH`);
      expect(existsSync(join(tools, `${present}.called`))).toBe(false);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    },
    slowSetup,
  );

  it.each([
    { given: 'no file', args: [] },
    { given: 'two files', args: ['a.dump', 'b.dump'] },
    { given: 'the option alone', args: ['--without-videos'] },
    { given: 'an unknown option', args: ['--without-video', 'a.dump'] },
    { given: 'the option after the file', args: ['a.dump', '--without-videos'] },
  ])('stops, saying how it is called, when it is given $given', async ({ args }) => {
    const before = await stateOf(BACKUP_TARGET_DATABASE);

    const result = await run(
      restoreScript,
      args,
      scriptEnvironment(BACKUP_TARGET_DATABASE, { VIDEO_DIR: restoredVideos }),
    );

    expect(result.code).toBe(2);
    expect(result.stderr).toBe('usage: restore.sh [--without-videos] <backup file>\n');
    expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
  });

  it('reads no variable but the five PG ones, VIDEO_DIR and its own', async () => {
    const { all } = await variablesRead(restoreScript);
    const own = [
      'with_videos',
      'tool',
      'found',
      'major',
      'minor',
      'file',
      'videos',
      'taken',
      'db',
      'sql',
      'staging',
      'h',
      'h4',
      'uuid',
      'folder',
      'organisation',
      'video',
      'copy',
      'ready',
      'exercise',
      'held',
      'served',
      'missing',
    ];

    expect(all).toEqual(expect.arrayContaining(['file', 'sql', 'VIDEO_DIR']));
    expect(
      all.filter((name) => ![...standardVariables, 'VIDEO_DIR', ...own].includes(name)),
    ).toEqual([]);
  });

  // What these settings guard against is not built here: an operator in the backup's public schema
  // that the query would call instead of pg_catalog's, and a table under FORCE ROW LEVEL SECURITY
  // hiding rows from its owner, which pg_dump refuses to dump (the test of
  // end-sessions-and-links.sql above). The two settings before the list's query are held by this
  // text check alone.
  it('reads the ready videos with search_path pinned and row_security off before its query', async () => {
    const script = await readFile(restoreScript, 'utf8');
    const command = /ready=\$\(psql([\s\S]*?)\)\n/.exec(script)?.[1] ?? '';
    const query = command.indexOf('-c "select ');

    expect(command).toContain('from public.exercises');
    expect(query).toBeGreaterThan(0);
    for (const setting of [
      "-c 'set search_path = pg_catalog, pg_temp'",
      "-c 'set row_security = off'",
    ]) {
      expect(command).toContain(setting);
      expect(command.indexOf(setting), setting).toBeLessThan(query);
    }
  });

  it('copies only the regular files named <organisation id>/<video id>.mp4, through no link, and nothing else', async () => {
    const { dump, videos } = await backupCopy(join(folder, 'planted'));
    const organisation = randomUUID();
    const held = await putVideo(videos, organisation);
    const secret = join(folder, 'secret');
    await writeFile(secret, 'a secret the restore container can read');
    await symlink(secret, join(videos, videoPath(organisation)));
    await writeFile(join(videos, organisation, 'notes.txt'), 'not a video');
    await writeFile(join(videos, `${videoPath(organisation)}.part`), 'not a video');
    await mkdir(join(videos, videoPath(organisation)));
    const elsewhere = join(folder, 'elsewhere');
    const throughLink = randomUUID();
    await putVideo(elsewhere, throughLink);
    await symlink(join(elsewhere, throughLink), join(videos, randomUUID()));
    await putVideo(videos, 'not-an-organisation');
    await putVideo(videos, randomUUID().toUpperCase());
    await writeFile(join(videos, `${randomUUID()}.mp4`), 'a video outside an organisation');

    const result = await runRestore(dump);

    expect(result.code, result.stderr).toBe(0);
    expect(await filesBelow(restoredVideos)).toEqual([held]);
    expect(await readdir(restoredVideos)).toEqual([organisation]);
  });

  // A pass-through stand-in for `cp`: a link put in a video's place between the script's check
  // and the copy, which a real run cannot be timed to produce.
  it('leaves out a video a link replaced while it is copied, and copies nothing it points to', async () => {
    const { dump, videos } = await backupCopy(join(folder, 'swapped'));
    const organisation = randomUUID();
    const held = await putVideo(videos, organisation);
    const replaced = await putVideo(videos, organisation);
    const secret = join(folder, 'secret');
    await writeFile(secret, 'a secret the restore container can read');
    const { tools } = await toolsAndBackups();
    await writeTool(
      tools,
      'cp',
      `#!/bin/sh
for argument do
  if [ "$argument" = '${join(videos, replaced)}' ]; then
    rm -f -- "$argument"
    ln -s '${secret}' "$argument"
  fi
done
exec '${onPath('cp')}' "$@"
`,
    );

    const result = await runRestoreWith(tools, dump);

    expect(result.code, result.stderr).toBe(0);
    expect(await filesBelow(restoredVideos)).toEqual([held]);
  });

  // A pass-through stand-in for `mkdir`: another run's folder of the same name made between the
  // check that the video directory is empty and this run's mkdir — as two containers, each its
  // own process 1, can — which a real run cannot be timed to produce.
  it("fails, leaving another run's folder of its staging name alone, when it cannot make that folder", async () => {
    const { tools } = await toolsAndBackups();
    await writeTool(
      tools,
      'mkdir',
      `#!/bin/sh
for argument do
  case $argument in
    '${restoredVideos}'/.herstelcoach-restore.*.partial)
      '${onPath('mkdir')}' -- "$argument"
      printf 'another run' > "$argument/another-run"
      ;;
  esac
done
exec '${onPath('mkdir')}' "$@"
`,
    );
    const before = await stateOf(BACKUP_TARGET_DATABASE);

    const result = await runRestoreWith(tools, backup);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('File exists');
    const [other = '', ...more] = await readdir(restoredVideos);
    expect(other).toMatch(/^\.herstelcoach-restore\.[0-9]+\.partial$/);
    expect(more).toEqual([]);
    expect(await readFile(join(restoredVideos, other, 'another-run'), 'utf8')).toBe('another run');
    expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
  });

  // A pass-through stand-in for `mv`: a folder put in the place of each organisation's, after the
  // load committed and before its videos are moved there, which a real run cannot be timed to
  // produce.
  it(
    'fails when it cannot move the videos into place after the load, listing what is missing, with the database restored and no staging folder left',
    async () => {
      const { tools } = await toolsAndBackups();
      await writeTool(
        tools,
        'mv',
        `#!/bin/sh
for last do :; done
if [ ! -e "$last" ]; then
  '${onPath('mkdir')}' -- "$last"
  printf 'in the way' > "$last/in-the-way"
fi
exec '${onPath('mv')}' "$@"
`,
      );

      const result = await runRestoreWith(tools, backup);

      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        `restore.sh restored the database but could not move every video into ${restoredVideos}`,
      );
      expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: false })).toEqual(
        await rowsOf(BACKUP_SOURCE_DATABASE, { withEndedAt: false }),
      );
      const ready = [...sourceVideos.held.map(({ exercise }) => exercise), sourceVideos.meanwhile];
      expect(missingIn(result.stdout).sort()).toEqual(ready.map(missingLine).sort());
      expect(lastLine(result.stdout)).toBe(missingCount(ready.length));
      const [first = ''] = sourceVideos.held.map(({ exercise }) => exercise.organisationId).sort();
      expect(await filesBelow(restoredVideos)).toEqual([join(first, 'in-the-way')]);
    },
    slowSetup,
  );

  it('refuses a video directory that holds a name with a control character, showing it without that character', async () => {
    await writeFile(join(restoredVideos, '\u001b[31mred'), '');

    const result = await runRestore(backup);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(`${restoredVideos} is not empty; it holds ?[31mred\n`);
    expect(result.stderr).not.toContain('\u001b');
  });

  it(
    'lists no exercise and counts 0 when the backup has no ready video',
    async () => {
      const ids = [...sourceVideos.held.map(({ exercise }) => exercise), sourceVideos.meanwhile]
        .map(({ id }) => `'${id}'`)
        .join(', ');
      const into = join(folder, 'none-ready');
      await mkdir(into);
      const dump = await backupOfChangedSource(
        into,
        `update public.exercises set video_state = 'failed' where id in (${ids})`,
        `update public.exercises set video_state = 'ready' where id in (${ids})`,
      );

      const result = await runRestore(dump);

      expect(result.code, result.stderr).toBe(0);
      expect(missingIn(result.stdout)).toEqual([]);
      expect(result.stdout).not.toContain('video file missing');
      expect(lastLine(result.stdout)).toBe(missingCount(0));
    },
    slowSetup,
  );

  it(
    'lists no exercise and counts 0 when every ready video has its file in the backup',
    async () => {
      const { dump, videos } = await backupCopy(join(folder, 'all-present'));
      const { held, meanwhile } = sourceVideos;
      const paths = [
        ...held.map(({ path }) => path),
        videoPath(meanwhile.organisationId, meanwhile.videoId ?? ''),
      ];
      for (const path of paths) {
        await mkdir(dirname(join(videos, path)), { recursive: true });
        await writeFile(join(videos, path), `the video ${path}`);
      }

      const result = await runRestore(dump);

      expect(result.code, result.stderr).toBe(0);
      expect(await filesBelow(restoredVideos)).toEqual(paths.sort());
      expect(missingIn(result.stdout)).toEqual([]);
      expect(lastLine(result.stdout)).toBe(missingCount(0));
    },
    slowSetup,
  );

  it.skipIf(asRoot)(
    "refuses before it changes anything, naming it, when the backup's video folder cannot be read",
    async () => {
      const { dump, videos } = await backupCopy(join(folder, 'unreadable'));
      await putVideo(videos, randomUUID());
      await chmod(videos, 0o000);
      try {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestore(dump);

        expect(result.code).not.toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(`cannot read the backup's video folder ${videos}`);
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
        expect(await readdir(restoredVideos)).toEqual([]);
      } finally {
        await chmod(videos, 0o700);
      }
    },
  );

  it('gives each restored file the mode 0600 and each folder 0700, readable and writable by the user that restored them, and a file the backup shares with another run a file of its own', async () => {
    const runs = join(folder, 'runs');
    const { dump, videos } = await backupCopy(runs);
    const organisation = randomUUID();
    const shared = await putVideo(videos, organisation);
    // The newer run's folder, which holds the same file as a hard link, as backup.sh makes it.
    const newer = join(runs, runNames('20300102T000000Z').videos);
    await mkdir(join(newer, organisation), { recursive: true });
    await link(join(videos, shared), join(newer, shared));
    const wide = await putVideo(videos, organisation);
    await chmod(join(videos, wide), 0o755);
    const readOnly = await putVideo(videos, organisation);
    await chmod(join(videos, readOnly), 0o400);

    const result = await runRestore(dump);

    expect(result.code, result.stderr).toBe(0);
    expect(await filesBelow(restoredVideos)).toEqual([shared, wide, readOnly].sort());
    for (const path of [shared, wide, readOnly]) {
      const restored = join(restoredVideos, path);
      const made = await lstat(restored);
      expect(made.isFile(), path).toBe(true);
      expect(made.mode & 0o777, path).toBe(0o600);
      expect(made.uid, path).toBe(process.getuid?.());
      expect(made.nlink, path).toBe(1);
      await expect(access(restored, constants.R_OK | constants.W_OK)).resolves.toBeUndefined();
      expect(await readFile(restored, 'utf8')).toBe(`the video ${path}`);
    }
    expect((await lstat(join(restoredVideos, shared))).ino).not.toBe(
      (await lstat(join(videos, shared))).ino,
    );
    expect((await lstat(join(videos, shared))).nlink).toBe(2);
    expect((await stat(join(restoredVideos, organisation))).mode & 0o777).toBe(0o700);
  });

  it.each([
    ['absent', async () => {}],
    [
      'a link to a folder of videos',
      async (videos: string) => {
        const real = join(folder, 'real-videos');
        await putVideo(real, randomUUID());
        await symlink(real, videos);
      },
    ],
    ['a file', async (videos: string) => writeFile(videos, '')],
  ])(
    'refuses before it changes anything, saying so, when the video folder beside the dump is %s',
    async (_, make) => {
      const { dump, videos } = await backupCopy(join(folder, 'alone'), { withVideos: false });
      await make(videos);
      const before = await stateOf(BACKUP_TARGET_DATABASE);
      const temporaries = await restoreTemporaries();

      const result = await runRestore(dump);

      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`restore refused: the backup's video folder ${videos}`);
      expect(result.stderr).toContain('--without-videos');
      expect(before.relations).toEqual([]);
      expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      expect(await readdir(restoredVideos)).toEqual([]);
      expect(await restoreTemporaries()).toEqual(temporaries);
    },
  );

  it.each([
    { given: 'absent', withVideos: false },
    { given: 'there, holding the videos', withVideos: true },
  ])(
    'restores the database without the videos when told to, the folder beside the dump $given, and lists every ready video as missing',
    async ({ withVideos }) => {
      const { dump, videos } = await backupCopy(join(folder, 'without'), { withVideos });
      if (withVideos) {
        await putVideo(videos, sourceVideos.meanwhile.organisationId);
      }

      const result = await runRestore(dump, {}, ['--without-videos']);

      expect(result.code, result.stderr).toBe(0);
      expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: false })).toEqual(
        await rowsOf(BACKUP_SOURCE_DATABASE, { withEndedAt: false }),
      );
      expect(await readdir(restoredVideos)).toEqual([]);
      const ready = [...sourceVideos.held.map(({ exercise }) => exercise), sourceVideos.meanwhile];
      expect(missingIn(result.stdout).sort()).toEqual(ready.map(missingLine).sort());
      expect(lastLine(result.stdout)).toBe(missingCount(ready.length));
    },
    slowSetup,
  );

  it(
    'restores the database without the videos into a video directory that holds files, when told to, and leaves those files as they were',
    async () => {
      const { dump, videos } = await backupCopy(join(folder, 'kept'));
      await putVideo(videos, sourceVideos.meanwhile.organisationId);
      const kept = await putVideo(restoredVideos, randomUUID());
      await writeFile(join(restoredVideos, 'left.txt'), 'left there');
      const held = await filesBelow(restoredVideos);

      const result = await runRestore(dump, {}, ['--without-videos']);

      expect(result.code, result.stderr).toBe(0);
      expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: false })).toEqual(
        await rowsOf(BACKUP_SOURCE_DATABASE, { withEndedAt: false }),
      );
      expect(await filesBelow(restoredVideos)).toEqual(held);
      expect(await readFile(join(restoredVideos, kept), 'utf8')).toBe(`the video ${kept}`);
      expect(await readFile(join(restoredVideos, 'left.txt'), 'utf8')).toBe('left there');
      const ready = [...sourceVideos.held.map(({ exercise }) => exercise), sourceVideos.meanwhile];
      expect(missingIn(result.stdout).sort()).toEqual(ready.map(missingLine).sort());
      expect(lastLine(result.stdout)).toBe(missingCount(ready.length));
    },
    slowSetup,
  );

  it(
    'lists, without the videos, only the ready video whose file the video directory lacks, and counts 1',
    async () => {
      const { dump } = await backupCopy(join(folder, 'volume-kept'), { withVideos: false });
      await keepVolume();

      const result = await runRestore(dump, {}, ['--without-videos']);

      expect(result.code, result.stderr).toBe(0);
      expect(missingIn(result.stdout)).toEqual([missingLine(sourceVideos.meanwhile)]);
      expect(lastLine(result.stdout)).toBe(missingCount(1));
      expect(await filesBelow(restoredVideos)).toEqual(
        sourceVideos.held.map(({ path }) => path).sort(),
      );
    },
    slowSetup,
  );

  /**
   * Writes into the video directory, as a kept video volume, the files of the held videos — not of
   * the one the server held only while the backup was written.
   */
  async function keepVolume(): Promise<void> {
    for (const { path, bytes } of sourceVideos.held) {
      await mkdir(dirname(join(restoredVideos, path)), { recursive: true });
      await writeFile(join(restoredVideos, path), bytes);
    }
  }

  /** The missing lines for the first held video and the one held only while the backup was written. */
  function firstHeldAndMeanwhile(): string[] {
    const [first] = sourceVideos.held;
    if (first === undefined) {
      throw new Error('the source holds no video');
    }
    return [missingLine(first.exercise), missingLine(sourceVideos.meanwhile)].sort();
  }

  // The server serves a video only from an organisation folder that is no link, as a regular file
  // that is no link and that it can read: the list names every other as missing.
  it.each([
    [
      'its file is a link to a video elsewhere',
      async (path: string) => {
        const elsewhere = join(folder, 'elsewhere.mp4');
        await writeFile(elsewhere, 'a video elsewhere');
        await rm(join(restoredVideos, path));
        await symlink(elsewhere, join(restoredVideos, path));
      },
    ],
    [
      'its organisation folder is a link to a folder that holds the file',
      async (path: string) => {
        const real = join(folder, 'real-organisation');
        await rename(join(restoredVideos, dirname(path)), real);
        await symlink(real, join(restoredVideos, dirname(path)));
      },
    ],
  ])(
    'lists, without the videos, a ready video as missing when %s',
    async (_, make) => {
      const { dump } = await backupCopy(join(folder, 'linked'), { withVideos: false });
      await keepVolume();
      await make(sourceVideos.held[0]?.path ?? '');

      const result = await runRestore(dump, {}, ['--without-videos']);

      expect(result.code, result.stderr).toBe(0);
      expect(missingIn(result.stdout).sort()).toEqual(firstHeldAndMeanwhile());
      expect(lastLine(result.stdout)).toBe(missingCount(2));
    },
    slowSetup,
  );

  it.skipIf(asRoot)(
    'lists, without the videos, a ready video as missing when its file cannot be read',
    async () => {
      const { dump } = await backupCopy(join(folder, 'unreadable-kept'), { withVideos: false });
      await keepVolume();
      const unreadable = join(restoredVideos, sourceVideos.held[0]?.path ?? '');
      await chmod(unreadable, 0o000);
      try {
        const result = await runRestore(dump, {}, ['--without-videos']);

        expect(result.code, result.stderr).toBe(0);
        expect(missingIn(result.stdout).sort()).toEqual(firstHeldAndMeanwhile());
        expect(lastLine(result.stdout)).toBe(missingCount(2));
      } finally {
        await chmod(unreadable, 0o600);
      }
    },
    slowSetup,
  );

  it.skipIf(asRoot)(
    'restores without the videos into a video directory it can read but not write, and refuses that directory with the videos',
    async () => {
      const { dump } = await backupCopy(join(folder, 'read-only'), { withVideos: false });
      await keepVolume();
      await chmod(restoredVideos, 0o500);
      try {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const refused = await runRestore(backup);

        expect(refused.code).not.toBe(0);
        expect(refused.stdout).toBe('');
        expect(refused.stderr).toContain(
          `restore.sh cannot write the folder VIDEO_DIR names: ${restoredVideos}`,
        );
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);

        const result = await runRestore(dump, {}, ['--without-videos']);

        expect(result.code, result.stderr).toBe(0);
        expect(await rowsOf(BACKUP_TARGET_DATABASE, { withEndedAt: false })).toEqual(
          await rowsOf(BACKUP_SOURCE_DATABASE, { withEndedAt: false }),
        );
        expect(missingIn(result.stdout)).toEqual([missingLine(sourceVideos.meanwhile)]);
        expect(lastLine(result.stdout)).toBe(missingCount(1));
      } finally {
        await chmod(restoredVideos, 0o700);
      }
      expect(await filesBelow(restoredVideos)).toEqual(
        sourceVideos.held.map(({ path }) => path).sort(),
      );
    },
    slowSetup,
  );

  it.each([
    ['an organisation’s folder', (videos: string) => putVideo(videos, randomUUID())],
    ['a file', (videos: string) => writeFile(join(videos, 'left.txt'), '')],
    [
      'a dotted folder',
      (videos: string) => mkdir(join(videos, '.herstelcoach-restore.41.partial')),
    ],
    ['a file named incoming', (videos: string) => writeFile(join(videos, 'incoming'), '')],
    ['a link named incoming', (videos: string) => symlink(folder, join(videos, 'incoming'))],
  ])('refuses, before it changes anything, a video directory that holds %s', async (_, put) => {
    await put(restoredVideos);
    const held = await filesBelow(restoredVideos);
    const before = await stateOf(BACKUP_TARGET_DATABASE);

    const result = await runRestore(backup);

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(
      `restore refused: the video directory ${restoredVideos} is not empty`,
    );
    expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
    expect(await filesBelow(restoredVideos)).toEqual(held);
  });

  it(
    'restores into a video directory that holds only the server’s incoming/, and leaves what that holds',
    async () => {
      const upload = join('incoming', randomUUID(), 'input');
      await mkdir(dirname(join(restoredVideos, upload)), { recursive: true });
      await writeFile(join(restoredVideos, upload), 'an upload a stopped server left');

      const result = await runRestore(backup);

      expect(result.code, result.stderr).toBe(0);
      expect(await filesBelow(restoredVideos)).toEqual(
        [upload, ...sourceVideos.held.map(({ path }) => path)].sort(),
      );
    },
    slowSetup,
  );

  it.each([
    ['empty', async () => ''],
    ['a path where nothing is', async () => join(folder, 'absent')],
    [
      'a file',
      async () => {
        await writeFile(join(folder, 'a-file'), '');
        return join(folder, 'a-file');
      },
    ],
  ])('stops before it changes anything when VIDEO_DIR is %s', async (_, videoDir) => {
    const before = await stateOf(BACKUP_TARGET_DATABASE);

    const result = await runRestore(backup, { VIDEO_DIR: await videoDir() });

    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('VIDEO_DIR');
    expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
  });

  // Root reads and writes a folder whatever its mode, so these mean nothing when the tests run as
  // root, and are skipped there.
  it.skipIf(asRoot)(
    'stops before it changes anything when VIDEO_DIR is a folder that cannot be written',
    async () => {
      await chmod(restoredVideos, 0o500);
      try {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestore(backup);

        expect(result.code).not.toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain('VIDEO_DIR');
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
      } finally {
        await chmod(restoredVideos, 0o700);
      }
    },
  );

  it.skipIf(asRoot)(
    "fails before it changes anything, naming it, when an organisation's folder in the backup cannot be read",
    async () => {
      const { dump, videos } = await backupCopy(join(folder, 'closed'));
      const organisation = randomUUID();
      await putVideo(videos, organisation);
      await chmod(join(videos, organisation), 0o000);
      try {
        const before = await stateOf(BACKUP_TARGET_DATABASE);

        const result = await runRestore(dump);

        expect(result.code).not.toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(join(videos, organisation));
        expect(await stateOf(BACKUP_TARGET_DATABASE)).toEqual(before);
        expect(await readdir(restoredVideos)).toEqual([]);
      } finally {
        await chmod(join(videos, organisation), 0o700);
      }
    },
  );
});
