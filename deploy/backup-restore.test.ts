import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { applyMigrations } from '@herstelcoach/api/src/cli/migrate.ts';
import {
  closeWorkerConnections,
  useBackupSourceDatabase,
  workerDatabaseName,
} from '@herstelcoach/api/test-support/databases.ts';
import {
  makeAccount,
  makeAuditEntry,
  makeInvitation,
  makeMembership,
  makePasswordReset,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  twoOrganisations,
} from '@herstelcoach/api/test-support/factories.ts';
import {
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
import { Client, escapeIdentifier } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const scripts = join(import.meta.dirname, 'scripts');
const backupScript = join(scripts, 'backup.sh');
const backupName = /^herstelcoach-[0-9]{8}T[0-9]{6}Z\.dump$/;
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

/** Runs `backup.sh` against the source database into `folder`. */
function runBackup(folder: string, changes: Readonly<Record<string, string>> = {}): Promise<Run> {
  return run(
    backupScript,
    [],
    scriptEnvironment(BACKUP_SOURCE_DATABASE, { BACKUP_DIR: folder, ...changes }),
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

/** Runs `backup.sh` into `backups`, with the tools in `tools` first on `PATH`. */
function runBackupWith(tools: string, backups: string): Promise<Run> {
  return run(
    backupScript,
    [],
    scriptEnvironment(BACKUP_SOURCE_DATABASE, {
      BACKUP_DIR: backups,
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
 * `file-argument` in `tools`.
 */
function fakePgDump(tools: string, reported: string): string {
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

/** Fills the source with the factories: two organisations, with open sessions and links. */
async function fillSource(): Promise<void> {
  for (const organisation of await twoOrganisations()) {
    const practitioner = await makeAccount(organisation, { role: 'practitioner' });
    const client = await makeAccount(organisation);
    await makeMembership(client, practitioner);
    await makeAuditEntry(practitioner, { clientAccountId: client.id, createdAt: at });
    await makeRecoveryCode(practitioner);
    await makeSession(practitioner, { expiresAt: later });
    await makeSession(client, { expiresAt: later });
    await makeInvitation(practitioner, { expiresAt: later });
    await makePasswordReset(client, { expiresAt: later, createdAt: at });
    await makeSecondStepLink(practitioner, { expiresAt: later, createdAt: at });
  }
  // `sign_in_attempts` has no factory: its rows are counted by a hash of an address.
  await asOwner(BACKUP_SOURCE_DATABASE, (client) =>
    client.query(
      `insert into sign_in_attempts (address_hash, failed_at)
       values (decode(repeat('ab', 32), 'hex'), $1), (decode(repeat('cd', 32), 'hex'), $1)`,
      [at],
    ),
  );
}

let folder: string;

beforeAll(async () => {
  await requireSetup();
  useBackupSourceDatabase();
}, slowSetup);

afterAll(async () => {
  await closeWorkerConnections();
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
    await emptyDatabase(BACKUP_SOURCE_DATABASE);
    await applyMigrations(localDatabaseUrl(OWNER_ROLE, BACKUP_SOURCE_DATABASE, process.env));
    await fillSource();
  }, slowSetup);

  it('writes one dump of mode 0600 that pg_restore reads, and prints its name and size', async () => {
    const result = await runBackup(folder);

    expect(result).toMatchObject({ code: 0, stderr: '' });
    const files = await readdir(folder);
    expect(files).toHaveLength(1);
    const [name = ''] = files;
    expect(name).toMatch(backupName);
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
      const files = await readdir(backups);
      expect(files).toHaveLength(1);
      const [name = ''] = files;
      expect(name).toMatch(backupName);
      expect(result.stdout).toBe(`${name} ${fakeDump.length} bytes\n`);
    },
  );

  it('stops before writing anything, saying so, when no pg_dump is on PATH', async () => {
    const { tools, backups } = await toolsAndBackups();
    // The version check reads pg_dump's line with sed, the one tool it needs besides pg_dump.
    await symlink(onPath('sed'), join(tools, 'sed'));

    const result = await run(
      backupScript,
      [],
      scriptEnvironment(BACKUP_SOURCE_DATABASE, { BACKUP_DIR: backups, PATH: tools }),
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
    expect(await readdir(backups)).toEqual([expect.stringMatching(backupName)]);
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
    expect((await readdir(folder)).sort()).toEqual([made, ...ahead.slice(1)]);
  });

  it('removes the partial files a stopped run left more than a day ago, and no other', async () => {
    const hour = 60 * 60 * 1000;
    const now = Date.now();
    // Each file and how long ago it was last written; the day's boundary lies between 23 and 25
    // hours.
    const leftOver: [string, number][] = [
      ['.herstelcoach-20200101T000000Z.partial', 48 * hour],
      ['.herstelcoach-20200102T000000Z.41.partial', 48 * hour],
      ['.herstelcoach-20200103T000000Z.43.partial', 25 * hour],
    ];
    const kept: [string, number][] = [
      ['.herstelcoach-20200104T000000Z.42.partial', 0],
      ['.herstelcoach-20200105T000000Z.44.partial', 23 * hour],
      ['.other-20200101T000000Z.partial', 48 * hour],
    ];
    for (const [name, age] of [...leftOver, ...kept]) {
      await writeFile(join(folder, name), 'part of a dump', { mode: 0o600 });
      const written = new Date(now - age);
      await utimes(join(folder, name), written, written);
    }

    const result = await runBackup(folder);

    expect(result.code).toBe(0);
    const files = await readdir(folder);
    expect(files).toEqual(expect.arrayContaining(kept.map(([name]) => name)));
    for (const [name] of leftOver) {
      expect(files).not.toContain(name);
    }
    expect(files).toHaveLength(kept.length + 1);
  });

  it('reads no variable but the five PG ones, BACKUP_DIR and its own', async () => {
    const script = (await readFile(backupScript, 'utf8'))
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    const expanded = [...script.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)].map(
      (match) => match[1],
    );
    // Inside `$(( … ))` the shell reads a bare name as a variable too.
    const arithmetic = [...script.matchAll(/\$\(\(([^)]*)\)\)/g)].flatMap((match) =>
      [...(match[1] ?? '').matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((name) => name[0]),
    );
    const standard = ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'BACKUP_DIR'];
    const own = ['found', 'major', 'minor', 'stamp', 'name', 'partial', 'excess', 'file', 'size'];

    expect(expanded).toContain('BACKUP_DIR');
    expect(arithmetic).not.toEqual([]);
    expect(
      [...new Set([...expanded, ...arithmetic])].filter(
        (name) => ![...standard, ...own].includes(name),
      ),
    ).toEqual([]);
  });
});
