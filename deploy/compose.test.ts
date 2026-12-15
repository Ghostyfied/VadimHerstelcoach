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
import { join } from 'node:path';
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

/** The Dockerfile's instructions: continued lines joined, comments and blank lines left out, spaces collapsed. */
async function instructions(dockerfile: string): Promise<string[]> {
  return (await text(dockerfile))
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
    .replaceAll('\\\n', ' ')
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter((line) => line !== '');
}

/** The Dockerfile's stages, each beginning with its FROM instruction. */
async function stages(dockerfile: string): Promise<string[][]> {
  const found: string[][] = [];
  for (const instruction of await instructions(dockerfile)) {
    if (instruction.startsWith('FROM ')) {
      found.push([]);
    }
    found.at(-1)?.push(instruction);
  }
  return found;
}

async function finalStage(dockerfile: string): Promise<string[]> {
  return (await stages(dockerfile)).at(-1) ?? [];
}

/** The words of a stage's one `RUN pnpm install` instruction. */
function install(stage: readonly string[]): string[] {
  const installs = stage.filter((instruction) => /^RUN pnpm install( |$)/.test(instruction));
  expect(installs).toHaveLength(1);
  return installs[0]?.split(' ') ?? [];
}

/** The commands of a stage's RUN instructions, split at `&&`. */
function commands(stage: readonly string[]): string[] {
  return stage
    .filter((instruction) => instruction.startsWith('RUN '))
    .flatMap((instruction) => instruction.slice('RUN '.length).split(' && '));
}

function braces(line: string): number {
  return (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
}

/** The trimmed, non-blank lines between `opener` and the brace that closes it, nested blocks included. */
function block(source: string, opener: string): string[] {
  const lines = source.split('\n').map((line) => line.trim());
  const start = lines.indexOf(opener);
  if (start === -1) {
    throw new Error(`no block ${opener}`);
  }
  let depth = 1;
  const inside: string[] = [];
  for (const line of lines.slice(start + 1)) {
    depth += braces(line);
    if (depth === 0) {
      return inside;
    }
    if (line !== '') {
      inside.push(line);
    }
  }
  throw new Error(`the block ${opener} is not closed`);
}

/** The lines directly inside `opener`'s block, not those of the blocks nested in it. */
function children(source: string, opener: string): string[] {
  let depth = 0;
  const direct: string[] = [];
  for (const line of block(source, opener)) {
    if (depth === 0) {
      direct.push(line);
    }
    depth += braces(line);
  }
  return direct;
}

describe('the Dockerfiles', () => {
  it('build from node:<the version in .nvmrc>-slim: the server in two such stages, the proxy in one and then caddy:2', async () => {
    const node = `node:${(await text(join(repositoryRoot, '.nvmrc'))).trim()}-slim`;
    const images = async (dockerfile: string) =>
      (await stages(dockerfile)).map(([from]) => from?.split(' ')[1]);

    expect(await images(serverDockerfile)).toEqual([node, node]);
    expect(await images(proxyDockerfile)).toEqual([node, 'caddy:2']);
  });

  it.each([
    { image: 'server', dockerfile: serverDockerfile },
    { image: 'proxy', dockerfile: proxyDockerfile },
  ])(
    'install, for the $image, the pnpm that packageManager names, and no other',
    async ({ dockerfile }) => {
      const installs = (await instructions(dockerfile)).filter((instruction) =>
        instruction.startsWith('RUN npm install --global pnpm@'),
      );

      expect(installs).toEqual([`RUN npm install --global ${rootPackage.packageManager}`]);
    },
  );

  it.each([
    { image: 'server', dockerfile: serverDockerfile },
    { image: 'proxy', dockerfile: proxyDockerfile },
  ])(
    'copy, for the $image, only the manifests and the lockfile before the install',
    async ({ dockerfile }) => {
      const [build = []] = await stages(dockerfile);
      const installAt = build.findIndex((instruction) =>
        instruction.startsWith('RUN pnpm install'),
      );
      const copied = build
        .slice(0, installAt)
        .filter((instruction) => instruction.startsWith('COPY '))
        .flatMap((instruction) => instruction.split(' ').slice(1, -1));

      expect(installAt).toBeGreaterThan(0);
      expect(
        copied.filter(
          (source) =>
            !['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'].includes(source) &&
            !/^[a-z-]+\/[a-z-]+\/package\.json$/.test(source),
        ),
      ).toEqual([]);
    },
  );

  it('install, for the server, the production dependencies of the API from the frozen lockfile', async () => {
    const [build = []] = await stages(serverDockerfile);
    const words = install(build);

    expect(words).toEqual(expect.arrayContaining(['--frozen-lockfile', '--prod']));
    expect(words[words.indexOf('--filter') + 1]).toBe('@herstelcoach/api...');
  });

  it('install, for the proxy, every dependency of the web app from the frozen lockfile', async () => {
    const [build = []] = await stages(proxyDockerfile);
    const words = install(build);

    expect(words).toContain('--frozen-lockfile');
    expect(words).not.toContain('--prod');
    expect(words[words.indexOf('--filter') + 1]).toBe('@herstelcoach/web...');
  });

  it('give the proxy’s build tsconfig.base.json with the web app’s source, after the install', async () => {
    const [build = []] = await stages(proxyDockerfile);
    const installAt = build.findIndex((instruction) => instruction.startsWith('RUN pnpm install'));
    const copiedAfter = build
      .slice(installAt + 1)
      .filter((instruction) => instruction.startsWith('COPY '))
      .flatMap((instruction) => instruction.split(' ').slice(1, -1));

    expect(copiedAfter).toEqual(expect.arrayContaining(['tsconfig.base.json', 'apps/web']));
  });

  it('copy THIRD-PARTY-NOTICES.md, the notice of the common-password list, into the server’s final stage', async () => {
    const copies = (await finalStage(serverDockerfile)).filter(
      (instruction) => instruction.startsWith('COPY ') && !instruction.includes('--from='),
    );

    expect(copies.some((line) => line.split(' ').includes('THIRD-PARTY-NOTICES.md'))).toBe(true);
  });

  it('run the server as node from /app with node apps/api/src/server.ts', async () => {
    expect(await finalStage(serverDockerfile)).toEqual(
      expect.arrayContaining([
        'USER node',
        'WORKDIR /app',
        'CMD ["node", "apps/api/src/server.ts"]',
      ]),
    );
  });

  it('install postgresql-client-16 in the server from the PostgreSQL repository for bookworm, its key fetched over HTTPS only by a curl removed again', async () => {
    const run = commands(await finalStage(serverDockerfile));
    const keyFetches = run.filter(
      (command) =>
        command.startsWith('curl ') &&
        command.endsWith(' https://www.postgresql.org/media/keys/ACCC4CF8.asc'),
    );

    expect(run).toContain(
      "echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' > /etc/apt/sources.list.d/pgdg.list",
    );
    expect(
      run.some(
        (command) =>
          command.startsWith('apt-get install ') &&
          command.split(' ').includes('postgresql-client-16'),
      ),
    ).toBe(true);
    expect(keyFetches).toHaveLength(1);
    expect(keyFetches[0]?.split(' ')).toEqual(
      expect.arrayContaining(['--fail', '--proto', "'=https'", '--tlsv1.2']),
    );
    expect(
      run
        .slice(run.indexOf(keyFetches[0] ?? ''))
        .some(
          (command) => command.startsWith('apt-get purge ') && command.split(' ').includes('curl'),
        ),
    ).toBe(true);
  });

  it('copy the built web app to /srv and the Caddyfile into the proxy’s final stage, and validate it there', async () => {
    const final = await finalStage(proxyDockerfile);

    expect(final).toEqual(
      expect.arrayContaining([
        'COPY --from=build /app/apps/web/dist /srv',
        'COPY deploy/proxy/Caddyfile /etc/caddy/Caddyfile',
      ]),
    );
    // After the copy: the base image ships a Caddyfile of its own at that path.
    expect(final.at(-1)).toBe(
      'RUN SITE_ADDRESS=example.com caddy validate --config /etc/caddy/Caddyfile',
    );
  });

  it('are built from a context that keeps out secrets, environment files, keys, dumps, tests and records, and takes nothing back', async () => {
    const ignored = (await text(join(repositoryRoot, '.dockerignore')))
      .split('\n')
      .map((line) => line.trim());

    expect(ignored).toEqual(
      expect.arrayContaining([
        '.git',
        'node_modules',
        '**/node_modules',
        '**/dist',
        '**/*.tsbuildinfo',
        '.env',
        '**/.env',
        '**/.env.*',
        'deploy/secrets*',
        'deploy/backups*',
        '**/*.pem',
        '**/*.key',
        '**/*.dump',
        '**/*.test.ts',
        '**/*.test.tsx',
        'apps/api/test-support',
        'e2e',
        '.ndf',
        '.claude',
        'docs',
      ]),
    );
    expect(ignored.filter((line) => line.startsWith('!'))).toEqual([]);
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
    expect(children(source, 'servers {')).toEqual(['max_header_size 16KiB', 'timeouts {']);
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

  it('gives the site that header block and the two handles, in that order, and nothing else', async () => {
    expect(children(await text(caddyfile), '{$SITE_ADDRESS} {')).toEqual([
      'header {',
      'handle /api/* {',
      'handle {',
    ]);
  });

  it('hands /api/* to the server, uncached, and nothing more', async () => {
    expect(block(await text(caddyfile), 'handle /api/* {')).toEqual([
      'header >Cache-Control no-store',
      'reverse_proxy server:3000',
    ]);
  });

  it('serves the web app from /srv, compressed, with index.html for every path it does not have', async () => {
    expect(block(await text(caddyfile), 'handle {')).toEqual([
      'root * /srv',
      'encode zstd gzip',
      'try_files {path} /index.html',
      'file_server',
    ]);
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

  /** The variables beginning with PG that a started process saw. */
  function pgVariables(environment: Map<string, string>): Record<string, string> {
    return Object.fromEntries([...environment].filter(([name]) => name.startsWith('PG')));
  }

  const theFive = {
    PGHOST: 'db',
    PGPORT: '5432',
    PGUSER: 'herstelcoach_owner',
    PGDATABASE: 'herstelcoach',
    PGPASSWORD: password,
  };

  function withoutPasswordFile(): Record<string, string> {
    const { MIGRATION_DATABASE_PASSWORD_FILE: _, ...environment } = containerEnvironment();
    return environment;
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
    { given: 'backup with an argument', args: ['backup', 'extra'] },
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

      expect(pgVariables((await started()).environment)).toEqual(theFive);
    },
  );

  it.each([
    { given: 'a newline followed by PGHOST=evil', value: 'smuggled\nPGHOST=evil' },
    { given: 'an =', value: 'PGHOST=evil' },
  ])(
    'backup gives backup.sh exactly the five, the real PGHOST among them, when a PG variable holds $given',
    async ({ value }) => {
      const result = await runSh(['backup'], {
        ...containerEnvironment(),
        PGHERSTELCOACH_SMUGGLED: value,
      });

      expect(result.code).toBe(0);
      expect(pgVariables((await started()).environment)).toEqual(theFive);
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

  it.each([
    { given: 'a file', files: [backupFile] },
    { given: 'a file name holding a space', files: ['/backups/herstelcoach 20261215.dump'] },
    { given: 'no file', files: [] },
  ])('restore, given $given, hands restore.sh exactly that and nothing else', async ({ files }) => {
    const result = await runSh(['restore', ...files], containerEnvironment());

    expect(result.code).toBe(0);
    expect((await started()).arguments).toEqual(files);
  });

  it('backup with an argument exits 2 before it looks for the password file', async () => {
    const result = await runSh(['backup', 'extra'], withoutPasswordFile());

    expect(result.code).toBe(2);
    expect(await recorded()).toBeUndefined();
  });

  it.each([
    {
      given: 'a space, both quotes and $HOME',
      content: `pass word 'one' "two" $HOME`,
      expected: `pass word 'one' "two" $HOME`,
    },
    {
      given: 'a closing newline',
      content: 'password-from-the-file\n',
      expected: 'password-from-the-file',
    },
  ])(
    'backup hands on a password holding $given exactly, without a closing newline',
    async ({ content, expected }) => {
      await writeFile(passwordFile, content);

      const result = await runSh(['backup'], containerEnvironment());

      expect(result.code).toBe(0);
      expect((await started()).environment.get('PGPASSWORD')).toBe(expected);
    },
  );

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
    { given: 'a password file holding only a newline', file: 'newline' },
  ])('backup, given $given, fails and starts nothing', async ({ file }) => {
    await writeFile(join(folder, 'empty'), '');
    await writeFile(join(folder, 'newline'), '\n');
    const environment = withoutPasswordFile();
    const given =
      file === undefined
        ? environment
        : { ...environment, MIGRATION_DATABASE_PASSWORD_FILE: join(folder, file) };

    const result = await runSh(['backup'], given);

    expect(result.code).toBe(1);
    expect(await recorded()).toBeUndefined();
  });

  describe('the commands run by node', () => {
    const migrate = 'apps/api/src/cli/migrate.ts';
    const hostCommands = 'apps/api/src/cli/host-commands.ts';
    const options = ['--org', "Jan's Fysio", '--email=owner@example.invalid'];

    it('are the entry files the root db:migrate and cli scripts name', () => {
      const { scripts } = rootPackage;

      expect(scripts['db:migrate']?.split(' ')).toContain(migrate);
      expect(scripts.cli).toMatch(/^cd apps\/api && node /);
      expect(scripts.cli?.split(' ')).toContain('src/cli/host-commands.ts');
    });

    it.each([
      { command: 'migrate', args: [], expected: [migrate] },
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
