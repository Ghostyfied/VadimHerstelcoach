import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..');
const serverDockerfile = join(import.meta.dirname, 'server.Dockerfile');
const proxyDockerfile = join(import.meta.dirname, 'proxy.Dockerfile');
const caddyfile = join(import.meta.dirname, 'proxy', 'Caddyfile');
const runScript = join(import.meta.dirname, 'scripts', 'run.sh');

type Run = { code: number; stdout: string; stderr: string };
type Recorded = { startedBy: string; arguments: string[]; environment: Map<string, string> };

function run(
  file: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string> },
): Promise<Run> {
  return new Promise((resolve) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({ code, stdout, stderr });
    });
  });
}

function text(path: string): Promise<string> {
  return readFile(path, 'utf8');
}

const rootPackage: { packageManager: string; scripts: Record<string, string> } = JSON.parse(
  readFileSync(join(repositoryRoot, 'package.json'), 'utf8'),
);

/** The trimmed lines between `opener` and the brace that closes it, nested blocks included. */
function block(source: string, opener: string): string[] {
  const lines = source.split('\n').map((line) => line.trim());
  const start = lines.indexOf(opener);
  if (start === -1) {
    throw new Error(`no block ${opener}`);
  }
  let depth = 1;
  const inside: string[] = [];
  for (const line of lines.slice(start + 1)) {
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    if (depth === 0) {
      return inside;
    }
    inside.push(line);
  }
  throw new Error(`the block ${opener} is not closed`);
}

describe('the Dockerfiles', () => {
  it('build every Node.js stage from node:<the version in .nvmrc>-slim, the server in two stages', async () => {
    const version = (await text(join(repositoryRoot, '.nvmrc'))).trim();
    const server = (await text(serverDockerfile)).split('\n').filter((l) => l.startsWith('FROM '));
    const proxy = (await text(proxyDockerfile)).split('\n').filter((l) => l.startsWith('FROM '));
    const nodeStage = new RegExp(`^FROM node:${version.replaceAll('.', '\\.')}-slim( AS \\S+)?$`);

    expect(server).toHaveLength(2);
    expect(server.filter((line) => !nodeStage.test(line))).toEqual([]);
    expect(proxy.filter((line) => line.startsWith('FROM node:'))).toHaveLength(1);
    expect(proxy.filter((line) => line.startsWith('FROM node:') && !nodeStage.test(line))).toEqual(
      [],
    );
  });

  it('install the pnpm that packageManager names, and no other', async () => {
    const pinned = rootPackage.packageManager;

    for (const dockerfile of [serverDockerfile, proxyDockerfile]) {
      const named = (await text(dockerfile)).match(/pnpm@\S+/g);
      expect(named).toEqual([pinned]);
    }
  });

  it('copy THIRD-PARTY-NOTICES.md, the notice of the common-password list, into the server image', async () => {
    const copies = (await text(serverDockerfile))
      .split('\n')
      .filter((line) => line.startsWith('COPY ') && !line.includes('--from='));

    expect(copies.some((line) => line.split(/\s+/).includes('THIRD-PARTY-NOTICES.md'))).toBe(true);
  });

  it('are built from a context that keeps out secrets, environment files, tests and records', async () => {
    const ignored = (await text(join(repositoryRoot, '.dockerignore')))
      .split('\n')
      .map((line) => line.trim());

    expect(ignored).toEqual(
      expect.arrayContaining([
        '.git',
        'node_modules',
        '**/node_modules',
        '**/dist',
        '.env',
        '**/.env',
        'deploy/secrets*',
        'deploy/backups*',
        '**/*.test.ts',
        '**/*.test.tsx',
        'apps/api/test-support',
        'e2e',
        '.ndf',
        '.claude',
        'docs',
      ]),
    );
  });
});

describe('the Caddyfile', () => {
  it('tells the proxy to record nothing: no log directive, no log_credentials, and no trusted_proxies', async () => {
    const tokens = (await text(caddyfile)).split(/\s+/);

    expect(tokens).not.toContain('log');
    expect(tokens).not.toContain('log_credentials');
    expect(tokens).not.toContain('trusted_proxies');
  });

  it('limits a header to 16KiB, the headers to 10s, the body to 30s and an idle connection to 2m', async () => {
    const source = await text(caddyfile);

    expect(source.split('\n')[0]).toBe('{');
    expect(block(source, 'servers {')).toContain('max_header_size 16KiB');
    expect(block(source, 'timeouts {').sort()).toEqual(
      ['idle 2m', 'read_body 30s', 'read_header 10s'].sort(),
    );
  });

  it('sets the four headers and removes Server in one deferred header block', async () => {
    expect(block(await text(caddyfile), 'header {').sort()).toEqual(
      [
        'defer',
        `Content-Security-Policy "default-src 'self'; frame-ancestors 'none'"`,
        'Strict-Transport-Security "max-age=31536000"',
        'X-Content-Type-Options nosniff',
        'Referrer-Policy no-referrer',
        '-Server',
      ].sort(),
    );
  });
});

describe('run.sh', () => {
  const password = 'password-from-the-file';
  let folder: string;
  let record: string;
  let tools: string;
  let passwordFile: string;

  /**
   * A stand-in for `backup.sh`, `restore.sh` or `node` (no source — implementation-derived: it
   * only records how it was started). It writes the path it was started by, its arguments and its
   * environment into the record folder.
   */
  function recorder(): string {
    return `#!/bin/sh
printf '%s' "$0" > '${join(record, 'started-by')}'
: > '${join(record, 'arguments')}'
for argument do
  printf '%s\\0' "$argument" >> '${join(record, 'arguments')}'
done
env -0 > '${join(record, 'environment')}'
`;
  }

  async function writeExecutable(path: string, content: string): Promise<void> {
    await writeFile(path, content);
    await chmod(path, 0o755);
  }

  /** What the stand-in recorded, or nothing when none was started. */
  async function recorded(): Promise<Recorded | undefined> {
    if ((await readdir(record)).length === 0) {
      return undefined;
    }
    const fields = (name: string) =>
      text(join(record, name)).then((content) => content.split('\0').slice(0, -1));
    const environment = new Map(
      (await fields('environment')).map((entry) => {
        const at = entry.indexOf('=');
        return [entry.slice(0, at), entry.slice(at + 1)] as const;
      }),
    );
    return {
      startedBy: await text(join(record, 'started-by')),
      arguments: await fields('arguments'),
      environment,
    };
  }

  async function started(): Promise<Recorded> {
    const seen = await recorded();
    if (seen === undefined) {
      throw new Error('nothing was started');
    }
    return seen;
  }

  /** Runs `run.sh` as the Compose file starts it: by `deploy/scripts/run.sh` from the image's folder. */
  function runSh(args: readonly string[], env: Record<string, string>): Promise<Run> {
    return run('deploy/scripts/run.sh', args, {
      cwd: folder,
      env: { PATH: `${tools}:${process.env.PATH ?? ''}`, ...env },
    });
  }

  /** The environment the Compose file gives `cli`, with variables a shell or image could add. */
  function containerEnvironment(): Record<string, string> {
    return {
      PGHOST: 'db',
      PGPORT: '5432',
      PGUSER: 'herstelcoach_owner',
      PGDATABASE: 'herstelcoach',
      PGPASSWORD: 'a-password-set-before-run-sh',
      PGOPTIONS: '-c search_path=elsewhere',
      PGSERVICE: 'elsewhere',
      PGSSLMODE: 'disable',
      PGHERSTELCOACH_MADE_UP: 'made-up',
      BACKUP_DIR: '/backups',
      MIGRATION_DATABASE_PASSWORD_FILE: passwordFile,
    };
  }

  const backupFile = '/backups/herstelcoach-20261215T030000Z.dump';
  const scriptCommands = [
    { command: 'backup', args: [], script: 'backup.sh' },
    { command: 'restore', args: [backupFile], script: 'restore.sh' },
  ];

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'herstelcoach-run-'));
    record = join(folder, 'record');
    tools = join(folder, 'tools');
    passwordFile = join(folder, 'owner_db_password');
    const scripts = join(folder, 'deploy', 'scripts');
    await mkdir(scripts, { recursive: true });
    await mkdir(record);
    await mkdir(tools);
    await copyFile(runScript, join(scripts, 'run.sh'));
    await chmod(join(scripts, 'run.sh'), 0o755);
    await writeExecutable(join(scripts, 'backup.sh'), recorder());
    await writeExecutable(join(scripts, 'restore.sh'), recorder());
    await writeExecutable(join(tools, 'node'), recorder());
    await writeFile(passwordFile, password);
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it.each([
    { given: 'an unknown command', args: ['unknown'] },
    { given: 'no command', args: [] },
  ])('given $given, prints the list of commands, exits 2 and starts nothing', async ({ args }) => {
    const result = await runSh(args, containerEnvironment());

    expect(result.code).toBe(2);
    for (const command of ['migrate', 'setup', 'owner-recovery', 'backup', 'restore <file>']) {
      expect(result.stderr).toContain(command);
    }
    expect(await recorded()).toBeUndefined();
  });

  it.each(scriptCommands)(
    '$command starts $script by a path with a slash, from run.sh’s own folder',
    async ({ command, args, script }) => {
      const result = await runSh([command, ...args], containerEnvironment());

      expect(result.code).toBe(0);
      expect((await started()).startedBy).toBe(`deploy/scripts/${script}`);
    },
  );

  it.each(scriptCommands)(
    '$command gives $script the five PG variables, the password from the file, and no other PG variable',
    async ({ command, args }) => {
      await runSh([command, ...args], containerEnvironment());
      const { environment } = await started();

      expect(
        Object.fromEntries([...environment].filter(([name]) => name.startsWith('PG'))),
      ).toEqual({
        PGHOST: 'db',
        PGPORT: '5432',
        PGUSER: 'herstelcoach_owner',
        PGDATABASE: 'herstelcoach',
        PGPASSWORD: password,
      });
    },
  );

  it.each(scriptCommands)(
    '$command puts the password in no argument of $script',
    async ({ command, args }) => {
      await runSh([command, ...args], containerEnvironment());
      const seen = await started();

      expect(seen.arguments.filter((argument) => argument.includes(password))).toEqual([]);
      expect(seen.startedBy).not.toContain(password);
    },
  );

  it('backup passes BACKUP_DIR through and hands backup.sh no argument', async () => {
    await runSh(['backup'], containerEnvironment());
    const seen = await started();

    expect(seen.environment.get('BACKUP_DIR')).toBe('/backups');
    expect(seen.arguments).toEqual([]);
  });

  it('restore hands restore.sh its file argument and nothing else', async () => {
    await runSh(['restore', backupFile], containerEnvironment());

    expect((await started()).arguments).toEqual([backupFile]);
  });

  it('backup works with PGPORT unset, as the Compose file leaves it', async () => {
    const { PGPORT: _, ...withoutPort } = containerEnvironment();
    const result = await runSh(['backup'], withoutPort);
    const { environment } = await started();

    expect(result.code).toBe(0);
    expect([...environment.keys()].filter((name) => name.startsWith('PG')).sort()).toEqual(
      ['PGDATABASE', 'PGHOST', 'PGPASSWORD', 'PGUSER'].sort(),
    );
  });

  it.each([
    { given: 'no MIGRATION_DATABASE_PASSWORD_FILE', file: undefined },
    { given: 'a password file that does not exist', file: 'missing' },
    { given: 'an empty password file', file: 'empty' },
  ])('backup, given $given, fails and starts nothing', async ({ file }) => {
    await writeFile(join(folder, 'empty'), '');
    const { MIGRATION_DATABASE_PASSWORD_FILE: _, ...environment } = containerEnvironment();
    const given =
      file === undefined
        ? environment
        : { ...environment, MIGRATION_DATABASE_PASSWORD_FILE: join(folder, file) };

    const result = await runSh(['backup'], given);

    expect(result.code).toBe(1);
    expect(await recorded()).toBeUndefined();
  });

  describe('the commands run by node', () => {
    const { scripts } = rootPackage;
    // `cd apps/api && node --env-file-if-exists=../../.env src/cli/host-commands.ts`
    const cli = /^cd (\S+) && node (?:--\S+ )*(\S+)$/.exec(scripts.cli ?? '');
    const migrate = /^node (\S+)$/.exec(scripts['db:migrate'] ?? '');
    if (cli?.[1] === undefined || cli[2] === undefined || migrate?.[1] === undefined) {
      throw new Error('the root cli or db:migrate script no longer has the expected shape');
    }
    const hostCommands = posix.join(cli[1], cli[2]);
    const options = ['--org', "Jan's Fysio", '--email=owner@example.invalid'];

    it.each([
      { command: 'migrate', args: [], expected: [migrate[1]] },
      { command: 'setup', args: options, expected: [hostCommands, 'setup', ...options] },
      {
        command: 'owner-recovery',
        args: options,
        expected: [hostCommands, 'owner-recovery', ...options],
      },
    ])(
      '$command starts node on the entry file of the root script, with the arguments handed on and no PGPASSWORD',
      async ({ command, args, expected }) => {
        const result = await runSh([command, ...args], {
          MIGRATION_DATABASE_PASSWORD_FILE: passwordFile,
        });
        const seen = await started();

        expect(result.code).toBe(0);
        expect(seen.arguments).toEqual(expected);
        expect(seen.environment.has('PGPASSWORD')).toBe(false);
        expect([...seen.environment.values()].filter((value) => value.includes(password))).toEqual(
          [],
        );
      },
    );
  });

  it('is, with backup.sh and restore.sh, executable in git', async () => {
    const names = ['run.sh', 'backup.sh', 'restore.sh'].map((name) => `deploy/scripts/${name}`);
    const listed = await run('git', ['ls-files', '-s', '--', ...names], {
      cwd: repositoryRoot,
      env: { PATH: process.env.PATH ?? '' },
    });

    expect(listed.code).toBe(0);
    expect(
      listed.stdout
        .trim()
        .split('\n')
        .map((line) => {
          const [mode, , , path] = line.split(/\s+/);
          return `${path} ${mode}`;
        })
        .sort(),
    ).toEqual(names.map((name) => `${name} 100755`).sort());
  });
});
