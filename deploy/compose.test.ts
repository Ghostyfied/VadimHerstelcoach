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
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..');
const serverDockerfile = join(import.meta.dirname, 'server.Dockerfile');
const proxyDockerfile = join(import.meta.dirname, 'proxy.Dockerfile');
const caddyfile = join(import.meta.dirname, 'proxy', 'Caddyfile');
const runScript = join(import.meta.dirname, 'scripts', 'run.sh');
const composeFile = join(import.meta.dirname, 'compose.yaml');
const productionExample = join(import.meta.dirname, 'production.env.example');
const initScript = join(import.meta.dirname, 'db', 'init', '10-roles-and-database.sh');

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

// The production Compose file, as Compose itself resolves it. The shapes below were read from the
// installed Compose's own output (`docker compose config --format json`, v5.4.0) — no source; our
// own run: environment is always a map of strings, secrets `{ source, target }`, a volume
// `{ type, source, target, read_only }`, a port `{ target, published }` with `published` a string,
// `depends_on` `{ condition }`, and a key the file does not set is absent or null.

type Mount = { type: string; source?: string; target: string; read_only?: boolean };
type Service = {
  image?: string;
  build?: { context: string; dockerfile: string; args?: Record<string, string> };
  entrypoint?: string[] | null;
  command?: string[] | null;
  profiles?: string[];
  depends_on?: Record<string, { condition: string }>;
  environment?: Record<string, string | null>;
  secrets?: { source: string; target: string }[];
  volumes?: Mount[];
  ports?: { target: number; published?: string; host_ip?: string }[];
  healthcheck?: { test: string[] };
  restart?: string;
  stop_grace_period?: string;
  working_dir?: string;
  user?: string;
  read_only?: boolean;
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
  logging?: { driver: string; options?: Record<string, string> };
};
type Configuration = {
  services: Record<string, Service>;
  secrets?: Record<string, { file: string }>;
  volumes?: Record<string, { name?: string } | null>;
};

/**
 * The configuration Compose resolves from `file` and the environment file `envFile`, every profile
 * included. Only PATH is handed on: a variable of the caller's shell would take the place of the
 * environment file's value.
 */
function composeConfig(
  file: string,
  envFile: string,
  path = process.env.PATH ?? '',
): Promise<Configuration> {
  const args = ['compose', '--env-file', envFile, '-f', file, '--profile', '*', 'config'];
  return new Promise((resolve, reject) => {
    execFile(
      'docker',
      [...args, '--format', 'json'],
      { env: { PATH: path }, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error?.code === 'ENOENT') {
          reject(
            new Error(
              'The Docker client (docker) is not on PATH. The Compose configuration test needs it; it needs no Docker daemon.',
            ),
          );
        } else if (error !== null) {
          reject(new Error(`Compose refused the configuration: ${stderr.trim()}`));
        } else {
          resolve(JSON.parse(stdout) as Configuration);
        }
      },
    );
  });
}

/** The `NAME=value` lines of an environment file, comments and blank lines left out. */
function settingsOf(source: string): Map<string, string> {
  return new Map(
    source
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => {
        const at = line.indexOf('=');
        return [line.slice(0, at), line.slice(at + 1)] as const;
      }),
  );
}

/** Each `$` of a Compose file that is not `$$` and not the form `${NAME:?}`. */
function interpolationsNotRequired(source: string): string[] {
  return [...source.replaceAll('$$', '').matchAll(/\$(\{[^}]*\}|[A-Za-z_][A-Za-z0-9_]*)?/g)]
    .map((match) => match[0])
    .filter((found) => !/^\$\{[A-Z][A-Z0-9_]*:\?\}$/.test(found));
}

/** The names a Compose file interpolates. */
function interpolatedNames(source: string): string[] {
  return [
    ...new Set([...source.matchAll(/\$\{([A-Z][A-Z0-9_]*):\?\}/g)].map((match) => match[1] ?? '')),
  ].sort();
}

/** `source` with its one `from` replaced by `to`. */
function replaceOnce(source: string, from: string, to: string): string {
  const parts = source.split(from);
  if (parts.length !== 2) {
    throw new Error(`expected ${JSON.stringify(from)} once, found it ${parts.length - 1} times`);
  }
  return parts.join(to);
}

/** A change of `compose.yaml`: its one `from` in the block of the service `name` replaced by `to`. */
function inService(name: string, from: string, to: string): (yaml: string) => string {
  return (yaml) => {
    const lines = yaml.split('\n');
    const start = lines.indexOf(`  ${name}:`);
    if (start === -1) {
      throw new Error(`no service ${name}`);
    }
    const after = lines.findIndex(
      (line, at) => at > start && line !== '' && !line.startsWith('    '),
    );
    const end = after === -1 ? lines.length : after;
    const block = lines.slice(start, end).join('\n');
    return [...lines.slice(0, start), replaceOnce(block, from, to), ...lines.slice(end)].join('\n');
  };
}

/** A change of `compose.yaml` anywhere in the file. */
function inFile(from: string, to: string): (yaml: string) => string {
  return (yaml) => replaceOnce(yaml, from, to);
}

const serviceNames = ['cli', 'db', 'proxy', 'restore', 'server'];
const ownerRole = 'herstelcoach_owner';
const appRole = 'herstelcoach_app';
const database = 'herstelcoach';
const serverHealthCheck =
  "fetch('http://127.0.0.1:3000/api/health').then((response) => process.exit(response.status === 200 ? 0 : 1), () => process.exit(1))";

/** The secrets of each service, as `design.md` (Secrets) gives them. */
const secretsOf: Record<string, string[]> = {
  cli: ['address_hash_key', 'owner_db_password', 'smtp_password'],
  db: ['app_db_password', 'owner_db_password', 'postgres_password'],
  proxy: [],
  restore: ['owner_db_password'],
  server: ['address_hash_key', 'app_db_password', 'second_step_key', 'smtp_password'],
};

type Context = { root: string; example: Map<string, string> };

function service(configuration: Configuration, name: string): Service {
  expect(configuration.services[name], `the service ${name}`).toBeDefined();
  return configuration.services[name] ?? {};
}

function environment(configuration: Configuration, name: string): Record<string, string | null> {
  return service(configuration, name).environment ?? {};
}

function each<T>(configuration: Configuration, read: (service: Service) => T): Record<string, T> {
  return Object.fromEntries(
    Object.entries(configuration.services).map(([name, found]) => [name, read(found)]),
  );
}

/** The mounts of a service at `target`, as `{ type, source, read_only }`. */
function mountsAt(configuration: Configuration, name: string, target: string) {
  return (service(configuration, name).volumes ?? [])
    .filter((mount) => mount.target === target)
    .map(({ type, source, read_only }) => ({ type, source, read_only: read_only === true }));
}

/** The settings each service is given, with `value` standing for the environment file's. */
function expectEnvironments(configuration: Configuration, value: (name: string) => string): void {
  const mail = {
    MAIL_TRANSPORT: 'smtp',
    SMTP_HOST: value('SMTP_HOST'),
    SMTP_PORT: value('SMTP_PORT'),
    SMTP_SECURE: value('SMTP_SECURE'),
    SMTP_USER: value('SMTP_USER'),
    MAIL_FROM: value('MAIL_FROM'),
    SMTP_PASSWORD_FILE: '/run/secrets/smtp_password',
  };
  expect(each(configuration, (found) => found.environment)).toEqual({
    db: { POSTGRES_PASSWORD_FILE: '/run/secrets/postgres_password' },
    cli: {
      APP_ENV: 'production',
      MIGRATION_DATABASE_URL: `postgres://${ownerRole}@db:5432/${database}`,
      MIGRATION_DATABASE_PASSWORD_FILE: '/run/secrets/owner_db_password',
      PUBLIC_BASE_URL: value('PUBLIC_BASE_URL'),
      ADDRESS_HASH_KEY_FILE: '/run/secrets/address_hash_key',
      ...mail,
      PGHOST: 'db',
      PGUSER: ownerRole,
      PGDATABASE: database,
      BACKUP_DIR: '/backups',
    },
    server: {
      APP_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '3000',
      DATABASE_URL: `postgres://${appRole}@db:5432/${database}`,
      DATABASE_PASSWORD_FILE: '/run/secrets/app_db_password',
      PUBLIC_BASE_URL: value('PUBLIC_BASE_URL'),
      SECOND_STEP_KEY_FILE: '/run/secrets/second_step_key',
      SECOND_STEP_KEY_ID: value('SECOND_STEP_KEY_ID'),
      ADDRESS_HASH_KEY_FILE: '/run/secrets/address_hash_key',
      ...mail,
    },
    proxy: { SITE_ADDRESS: value('SITE_ADDRESS') },
    restore: {
      PGHOST: 'db',
      PGUSER: ownerRole,
      PGDATABASE: database,
      MIGRATION_DATABASE_PASSWORD_FILE: '/run/secrets/owner_db_password',
    },
  });
  expect(configuration.volumes?.['db-data']?.name).toBe(value('DB_VOLUME'));
  for (const name of ['cli', 'restore']) {
    expect(mountsAt(configuration, name, '/backups').map(({ source }) => source)).toEqual([
      value('BACKUP_DIR_HOST'),
    ]);
  }
  expect(
    Object.fromEntries(
      Object.entries(configuration.secrets ?? {}).map(([name, { file }]) => [name, file]),
    ),
  ).toEqual(
    Object.fromEntries(
      [...new Set(Object.values(secretsOf).flat())].map((name) => [
        name,
        `${value('SECRETS_DIR')}/${name}`,
      ]),
    ),
  );
}

type Rule = {
  rule: string;
  holds: (configuration: Configuration, context: Context) => void;
  breaks: { change: string; apply: (yaml: string) => string }[];
};

/**
 * The rules the production configuration keeps. Each is shown to fail on a copy of `compose.yaml`
 * changed in a temporary folder to break exactly that rule.
 */
const rules: Rule[] = [
  {
    rule: 'runs the five services: db on postgres:16, cli, server and restore on the server image, proxy on its own',
    holds: (configuration, { root }) => {
      const serverImage = { context: root, dockerfile: 'deploy/server.Dockerfile' };
      expect(Object.keys(configuration.services).sort()).toEqual(serviceNames);
      expect(service(configuration, 'db').image).toBe('postgres:16');
      expect(each(configuration, (found) => found.build)).toEqual({
        db: undefined,
        cli: serverImage,
        server: serverImage,
        restore: serverImage,
        proxy: { context: root, dockerfile: 'deploy/proxy.Dockerfile' },
      });
    },
    breaks: [
      {
        change: 'builds cli from the proxy Dockerfile',
        apply: inService(
          'cli',
          '    build: *server-build\n',
          '    build:\n      context: ..\n      dockerfile: deploy/proxy.Dockerfile\n',
        ),
      },
    ],
  },
  {
    rule: 'starts cli with run.sh migrate, the restore with run.sh restore and no command, and the server with the image’s own',
    holds: (configuration) => {
      expect(
        each(configuration, ({ entrypoint, command }) => ({
          entrypoint: entrypoint ?? null,
          command: command ?? null,
        })),
      ).toEqual({
        db: { entrypoint: null, command: null },
        cli: { entrypoint: ['deploy/scripts/run.sh'], command: ['migrate'] },
        server: { entrypoint: null, command: null },
        proxy: { entrypoint: null, command: null },
        restore: { entrypoint: ['deploy/scripts/run.sh', 'restore'], command: null },
      });
    },
    breaks: [
      {
        change: 'gives the restore a command',
        apply: inService(
          'restore',
          '    restart: "no"\n',
          '    restart: "no"\n    command: ["/backups/herstelcoach-20261215T030000Z.dump"]\n',
        ),
      },
    ],
  },
  {
    rule: 'has the restore service, with the profile restore',
    holds: (configuration) => {
      expect(service(configuration, 'restore').profiles).toEqual(['restore']);
    },
    breaks: [
      {
        change: 'leaves out its profile',
        apply: inService('restore', '    profiles: [restore]\n', ''),
      },
    ],
  },
  {
    rule: 'gives the server neither owner_db_password nor postgres_password, nor a MIGRATION_ setting',
    holds: (configuration) => {
      const server = service(configuration, 'server');
      expect(
        (server.secrets ?? [])
          .map(({ source }) => source)
          .filter((source) => ['owner_db_password', 'postgres_password'].includes(source)),
      ).toEqual([]);
      expect(
        Object.keys(server.environment ?? {}).filter((name) => name.startsWith('MIGRATION_')),
      ).toEqual([]);
    },
    breaks: [
      {
        change: 'gives the server owner_db_password',
        apply: inService('server', '    secrets:\n', '    secrets:\n      - owner_db_password\n'),
      },
      {
        change: 'gives the server postgres_password',
        apply: inService('server', '    secrets:\n', '    secrets:\n      - postgres_password\n'),
      },
      {
        change: 'gives the server MIGRATION_DATABASE_URL',
        apply: inService(
          'server',
          '    environment:\n',
          `    environment:\n      MIGRATION_DATABASE_URL: postgres://${ownerRole}@db:5432/${database}\n`,
        ),
      },
    ],
  },
  {
    rule: 'gives each secret to exactly the services that use it, from a file in SECRETS_DIR',
    holds: (configuration, { example }) => {
      expect(
        each(configuration, (found) =>
          (found.secrets ?? []).map(({ source, target }) => `${source} ${target}`).sort(),
        ),
      ).toEqual(
        Object.fromEntries(
          Object.entries(secretsOf).map(([name, secrets]) => [
            name,
            secrets.map((secret) => `${secret} /run/secrets/${secret}`),
          ]),
        ),
      );
      expect(
        Object.entries(configuration.secrets ?? {})
          .map(([name, { file }]) => `${name} ${file}`)
          .sort(),
      ).toEqual(
        [...new Set(Object.values(secretsOf).flat())]
          .map((name) => `${name} ${example.get('SECRETS_DIR')}/${name}`)
          .sort(),
      );
    },
    breaks: [
      {
        change: 'gives the proxy smtp_password',
        apply: inService(
          'proxy',
          '    restart: unless-stopped\n',
          '    restart: unless-stopped\n    secrets:\n      - smtp_password\n',
        ),
      },
      {
        change: 'reads smtp_password from a file outside SECRETS_DIR',
        apply: inFile(`\${SECRETS_DIR:?}/smtp_password`, '/etc/elsewhere/smtp_password'),
      },
    ],
  },
  {
    rule: 'gives no service build arguments',
    holds: (configuration) => {
      expect(each(configuration, (found) => found.build?.args)).toEqual(
        Object.fromEntries(serviceNames.map((name) => [name, undefined])),
      );
    },
    breaks: [
      {
        change: 'gives the server image a build argument',
        apply: inFile(
          '  dockerfile: deploy/server.Dockerfile\n',
          '  dockerfile: deploy/server.Dockerfile\n  args:\n    NODE_ENV: production\n',
        ),
      },
      {
        change: 'gives the proxy a build argument',
        apply: inService(
          'proxy',
          '      dockerfile: deploy/proxy.Dockerfile\n',
          '      dockerfile: deploy/proxy.Dockerfile\n      args:\n        NODE_ENV: production\n',
        ),
      },
    ],
  },
  {
    rule: 'names no setting ending in PASSWORD or _KEY, and gives no address carrying a password',
    holds: (configuration) => {
      const settings = Object.values(configuration.services).flatMap((found) =>
        Object.entries(found.environment ?? {}),
      );
      expect(
        settings.map(([name]) => name).filter((name) => /(PASSWORD|_KEY)$/.test(name)),
      ).toEqual([]);
      expect(
        settings
          .map(([, value]) => value ?? '')
          .filter((value) => (URL.parse(value)?.password ?? '') !== ''),
      ).toEqual([]);
    },
    breaks: [
      {
        change: 'gives the server SMTP_PASSWORD',
        apply: inService(
          'server',
          '    environment:\n',
          '    environment:\n      SMTP_PASSWORD: not-a-real-one\n',
        ),
      },
      {
        change: 'gives cli ADDRESS_HASH_KEY',
        apply: inService(
          'cli',
          '    environment:\n',
          '    environment:\n      ADDRESS_HASH_KEY: not-a-real-one\n',
        ),
      },
      {
        change: 'writes a password into the server’s DATABASE_URL',
        apply: inService('server', `${appRole}@db`, `${appRole}:not-a-real-one@db`),
      },
    ],
  },
  {
    rule: 'gives no service NAPI_RS_NATIVE_LIBRARY_PATH',
    holds: (configuration) => {
      expect(
        Object.entries(configuration.services)
          .filter(([, found]) => 'NAPI_RS_NATIVE_LIBRARY_PATH' in (found.environment ?? {}))
          .map(([name]) => name),
      ).toEqual([]);
    },
    breaks: [
      {
        change: 'gives the server NAPI_RS_NATIVE_LIBRARY_PATH',
        apply: inService(
          'server',
          '    environment:\n',
          '    environment:\n      NAPI_RS_NATIVE_LIBRARY_PATH: /tmp/argon2.node\n',
        ),
      },
    ],
  },
  {
    rule: 'logs every service through json-file, 10m a file, 3 files',
    holds: (configuration) => {
      expect(each(configuration, (found) => found.logging)).toEqual(
        Object.fromEntries(
          serviceNames.map((name) => [
            name,
            { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } },
          ]),
        ),
      );
    },
    breaks: [
      {
        change: 'leaves the proxy’s logging out',
        apply: inService('proxy', '    logging: *logging\n', ''),
      },
      { change: 'logs 100m a file', apply: inFile('    max-size: 10m\n', '    max-size: 100m\n') },
      { change: 'keeps 5 files', apply: inFile('    max-file: "3"\n', '    max-file: "5"\n') },
      {
        change: 'logs through the local driver',
        apply: inFile('  driver: json-file\n', '  driver: local\n'),
      },
    ],
  },
  {
    rule: 'runs the server and cli with APP_ENV=production, the server on HOST=0.0.0.0 and PORT=3000',
    holds: (configuration) => {
      const server = environment(configuration, 'server');
      expect(environment(configuration, 'cli').APP_ENV).toBe('production');
      expect([server.APP_ENV, server.HOST, server.PORT]).toEqual(['production', '0.0.0.0', '3000']);
    },
    breaks: [
      {
        change: 'runs cli in development',
        apply: inService('cli', 'APP_ENV: production', 'APP_ENV: development'),
      },
      {
        change: 'runs the server in development',
        apply: inService('server', 'APP_ENV: production', 'APP_ENV: development'),
      },
      {
        change: 'has the server listen on 127.0.0.1',
        apply: inService('server', 'HOST: 0.0.0.0', 'HOST: 127.0.0.1'),
      },
      {
        change: 'has the server listen on 3300',
        apply: inService('server', 'PORT: 3000', 'PORT: 3300'),
      },
    ],
  },
  {
    rule: 'publishes ports 80 and 443 of the proxy and no port of any other service',
    holds: (configuration) => {
      expect(
        each(configuration, (found) =>
          (found.ports ?? []).map(
            ({ host_ip, published, target }) => `${host_ip ?? ''}:${published}:${target}`,
          ),
        ),
      ).toEqual({ db: [], cli: [], server: [], restore: [], proxy: [':80:80', ':443:443'] });
    },
    breaks: [
      {
        change: 'publishes the database’s port',
        apply: inService(
          'db',
          '    image: postgres:16\n',
          '    image: postgres:16\n    ports:\n      - "5432:5432"\n',
        ),
      },
      {
        change: 'publishes the server’s port',
        apply: inService(
          'server',
          '    restart: unless-stopped\n',
          '    restart: unless-stopped\n    ports:\n      - "3000:3000"\n',
        ),
      },
    ],
  },
  {
    rule: 'never restarts cli or the restore, and restarts db, the server and the proxy unless stopped',
    holds: (configuration) => {
      expect(each(configuration, (found) => found.restart ?? 'no')).toEqual({
        db: 'unless-stopped',
        cli: 'no',
        server: 'unless-stopped',
        proxy: 'unless-stopped',
        restore: 'no',
      });
    },
    breaks: [
      {
        change: 'restarts cli on failure',
        apply: inService('cli', 'restart: "no"', 'restart: on-failure'),
      },
      {
        change: 'restarts the restore on failure',
        apply: inService('restore', 'restart: "no"', 'restart: on-failure'),
      },
      {
        change: 'restarts db always',
        apply: inService('db', 'restart: unless-stopped', 'restart: always'),
      },
      {
        change: 'leaves the proxy’s restart out',
        apply: inService('proxy', '    restart: unless-stopped\n', ''),
      },
    ],
  },
  {
    rule: 'starts cli once db is healthy, the server once cli has completed, the proxy once the server is healthy, and the restore once db alone is healthy',
    holds: (configuration) => {
      expect(
        each(configuration, (found) =>
          Object.entries(found.depends_on ?? {}).map(
            ([name, { condition }]) => `${name} ${condition}`,
          ),
        ),
      ).toEqual({
        db: [],
        cli: ['db service_healthy'],
        server: ['cli service_completed_successfully'],
        proxy: ['server service_healthy'],
        restore: ['db service_healthy'],
      });
    },
    breaks: [
      {
        change: 'starts the server once cli has started',
        apply: inService(
          'server',
          'condition: service_completed_successfully',
          'condition: service_started',
        ),
      },
      {
        change: 'starts cli once db has started',
        apply: inService('cli', 'condition: service_healthy', 'condition: service_started'),
      },
      {
        change: 'has the restore wait for cli as well',
        apply: inService(
          'restore',
          '    depends_on:\n',
          '    depends_on:\n      cli:\n        condition: service_completed_successfully\n',
        ),
      },
    ],
  },
  {
    rule: 'gives the server 30 seconds to stop',
    holds: (configuration) => {
      expect(service(configuration, 'server').stop_grace_period).toBe('30s');
    },
    breaks: [
      {
        change: 'gives it 10 seconds',
        apply: inService('server', 'stop_grace_period: 30s', 'stop_grace_period: 10s'),
      },
    ],
  },
  {
    rule: 'sets no working_dir or user for cli and the restore, and read_only for no service',
    holds: (configuration) => {
      expect(
        ['cli', 'restore'].map((name) => {
          const { working_dir, user } = service(configuration, name);
          return { working_dir, user };
        }),
      ).toEqual([{}, {}]);
      expect(
        Object.entries(configuration.services)
          .filter(([, found]) => found.read_only !== undefined)
          .map(([name]) => name),
      ).toEqual([]);
    },
    breaks: [
      {
        change: 'sets cli’s working_dir',
        apply: inService(
          'cli',
          '    restart: "no"\n',
          '    restart: "no"\n    working_dir: /app\n',
        ),
      },
      {
        change: 'sets the restore’s user',
        apply: inService('restore', '    restart: "no"\n', '    restart: "no"\n    user: node\n'),
      },
      {
        change: 'sets the proxy read_only',
        apply: inService(
          'proxy',
          '    restart: unless-stopped\n',
          '    restart: unless-stopped\n    read_only: true\n',
        ),
      },
    ],
  },
  {
    rule: 'gives cli PGHOST, PGUSER, PGDATABASE and BACKUP_DIR, the restore the first three, and neither PGPORT nor PGPASSWORD',
    holds: (configuration) => {
      const clientSettings = (name: string) =>
        Object.fromEntries(
          Object.entries(environment(configuration, name)).filter(
            ([setting]) => setting.startsWith('PG') || setting === 'BACKUP_DIR',
          ),
        );
      const connection = { PGHOST: 'db', PGUSER: ownerRole, PGDATABASE: database };
      expect(clientSettings('cli')).toEqual({ ...connection, BACKUP_DIR: '/backups' });
      expect(clientSettings('restore')).toEqual(connection);
    },
    breaks: [
      {
        change: 'leaves cli’s BACKUP_DIR out',
        apply: inService('cli', '      BACKUP_DIR: /backups\n', ''),
      },
      {
        change: 'leaves the restore’s PGDATABASE out',
        apply: inService('restore', `      PGDATABASE: ${database}\n`, ''),
      },
      {
        change: 'gives cli PGPORT',
        apply: inService('cli', '    environment:\n', '    environment:\n      PGPORT: "5432"\n'),
      },
      {
        change: 'gives the restore PGPASSWORD',
        apply: inService(
          'restore',
          '    environment:\n',
          '    environment:\n      PGPASSWORD: not-a-real-one\n',
        ),
      },
    ],
  },
  {
    rule: 'mounts the backup folder at /backups, read-write for cli and read-only for the restore',
    holds: (configuration, { example }) => {
      const backups = example.get('BACKUP_DIR_HOST');
      expect(mountsAt(configuration, 'cli', '/backups')).toEqual([
        { type: 'bind', source: backups, read_only: false },
      ]);
      expect(mountsAt(configuration, 'restore', '/backups')).toEqual([
        { type: 'bind', source: backups, read_only: true },
      ]);
    },
    breaks: [
      {
        change: 'mounts it read-only for cli',
        apply: inService('cli', ':/backups\n', ':/backups:ro\n'),
      },
      {
        change: 'mounts it read-write for the restore',
        apply: inService('restore', ':/backups:ro\n', ':/backups\n'),
      },
      {
        change: 'mounts it at /backup for cli',
        apply: inService('cli', ':/backups\n', ':/backup\n'),
      },
    ],
  },
  {
    rule: 'keeps the database in the volume DB_VOLUME names, mounts the init folder and database-rights.sql read-only, and the proxy’s state in two volumes',
    holds: (configuration, { root, example }) => {
      const db = join(root, 'deploy', 'db');
      expect(configuration.volumes?.['db-data']?.name).toBe(example.get('DB_VOLUME'));
      expect(
        each(configuration, (found) =>
          (found.volumes ?? [])
            .filter((mount) => mount.target !== '/backups')
            .map(
              ({ type, source, target, read_only }) =>
                `${type} ${source} ${target} ${read_only === true}`,
            ),
        ),
      ).toEqual({
        db: [
          'volume db-data /var/lib/postgresql/data false',
          `bind ${join(db, 'init')} /docker-entrypoint-initdb.d true`,
          `bind ${join(db, 'database-rights.sql')} /herstelcoach/database-rights.sql true`,
        ],
        cli: [],
        server: [],
        proxy: ['volume caddy-data /data false', 'volume caddy-config /config false'],
        restore: [],
      });
    },
    breaks: [
      { change: 'leaves the volume’s name out', apply: inFile(`    name: \${DB_VOLUME:?}\n`, '') },
      {
        change: 'mounts the init folder read-write',
        apply: inService(
          'db',
          ':/docker-entrypoint-initdb.d:ro\n',
          ':/docker-entrypoint-initdb.d\n',
        ),
      },
    ],
  },
  {
    rule: 'checks the health of db with pg_isready over TCP, of the server with its health route, and of the proxy with wget on Caddy’s admin endpoint',
    holds: (configuration) => {
      expect(each(configuration, (found) => found.healthcheck?.test)).toEqual({
        db: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
        cli: undefined,
        server: ['CMD', 'node', '-e', serverHealthCheck],
        proxy: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:2019/config/'],
        restore: undefined,
      });
    },
    breaks: [
      {
        change: 'checks the proxy with curl',
        apply: inService('proxy', '"wget", "-q", "-O", "/dev/null"', '"curl", "-fsS"'),
      },
    ],
  },
  {
    rule: 'drops every capability of the proxy but NET_BIND_SERVICE, and lets it gain no privilege',
    holds: (configuration) => {
      const proxy = service(configuration, 'proxy');
      expect(proxy.cap_drop).toEqual(['ALL']);
      expect(proxy.cap_add).toEqual(['NET_BIND_SERVICE']);
      expect(proxy.security_opt).toContain('no-new-privileges:true');
    },
    breaks: [
      {
        change: 'drops only NET_RAW',
        apply: inService('proxy', 'cap_drop: [ALL]', 'cap_drop: [NET_RAW]'),
      },
      {
        change: 'adds CHOWN back as well',
        apply: inService(
          'proxy',
          'cap_add: [NET_BIND_SERVICE]',
          'cap_add: [NET_BIND_SERVICE, CHOWN]',
        ),
      },
      {
        change: 'leaves no-new-privileges out',
        apply: inService('proxy', '    security_opt: ["no-new-privileges:true"]\n', ''),
      },
    ],
  },
];

describe('the production Compose file', () => {
  let example: Map<string, string>;
  let production: Configuration;
  const folders: string[] = [];

  async function folder(): Promise<string> {
    const made = await mkdtemp(join(tmpdir(), 'herstelcoach-compose-'));
    folders.push(made);
    return made;
  }

  /** The configuration of a copy of compose.yaml with `apply` made to it, beside a deploy/ folder. */
  async function brokenCopy(
    apply: (yaml: string) => string,
    envFile = productionExample,
  ): Promise<{ configuration: Configuration; context: Context }> {
    const root = await folder();
    await mkdir(join(root, 'deploy'));
    const copy = join(root, 'deploy', 'compose.yaml');
    await writeFile(copy, apply(await text(composeFile)));
    return { configuration: await composeConfig(copy, envFile), context: { root, example } };
  }

  /** The environment file with each value changed: to a path for a folder, else to a word. */
  async function changedEnvironmentFile(): Promise<{
    file: string;
    value: (name: string) => string;
  }> {
    const value = (name: string) =>
      ['SECRETS_DIR', 'BACKUP_DIR_HOST'].includes(name) ? `/changed/${name}` : `changed-${name}`;
    const file = join(await folder(), 'changed.env');
    await writeFile(file, [...example.keys()].map((name) => `${name}=${value(name)}\n`).join(''));
    return { file, value };
  }

  beforeAll(async () => {
    example = settingsOf(await text(productionExample));
    production = await composeConfig(composeFile, productionExample);
  });

  afterAll(async () => {
    await Promise.all(folders.map((made) => rm(made, { recursive: true, force: true })));
  });

  it('is accepted by Compose with production.env.example, and a copy with a key Compose does not know is refused', async () => {
    await expect(composeConfig(composeFile, productionExample)).resolves.toHaveProperty('services');
    await expect(
      brokenCopy(inService('server', 'stop_grace_period: 30s', 'stop_grace_perod: 30s')),
    ).rejects.toThrow(/^Compose refused the configuration: .*stop_grace_perod/s);
  });

  it('fails, naming the Docker client, when docker is not on PATH', async () => {
    await expect(composeConfig(composeFile, productionExample, await folder())).rejects.toThrow(
      'The Docker client (docker) is not on PATH',
    );
  });

  it.each(rules)('$rule', ({ holds }) => {
    holds(production, { root: repositoryRoot, example });
  });

  it.each(
    rules.flatMap(({ rule, holds, breaks }) =>
      breaks.map(({ change, apply }) => ({ rule, change, holds, apply })),
    ),
  )('fails "$rule" on a copy that $change', async ({ holds, apply }) => {
    const { configuration, context } = await brokenCopy(apply);
    let failure: unknown;
    try {
      holds(configuration, context);
    } catch (error) {
      failure = error;
    }

    expect((failure as Error | undefined)?.name).toBe('AssertionError');
  });

  it('gives each service exactly its settings, each value but the fixed ones from the environment file, SMTP_SECURE among them', async () => {
    const { file, value } = await changedEnvironmentFile();

    expectEnvironments(await composeConfig(composeFile, file), value);
  });

  it('fails the settings check on a copy that fixes cli’s SMTP_SECURE', async () => {
    const { file, value } = await changedEnvironmentFile();
    const { configuration } = await brokenCopy(
      inService('cli', `SMTP_SECURE: \${SMTP_SECURE:?}`, 'SMTP_SECURE: "true"'),
      file,
    );

    expect(() => expectEnvironments(configuration, value)).toThrow();
  });
});

describe('compose.yaml and production.env.example as text', () => {
  it(`interpolate every value in the form \${NAME:?} and no other`, async () => {
    expect(interpolationsNotRequired(await text(composeFile))).toEqual([]);
  });

  it.each([
    `\${SITE_ADDRESS}`,
    '$SITE_ADDRESS',
    `\${SITE_ADDRESS:-app.example.invalid}`,
    `\${SITE_ADDRESS?}`,
    `\${SITE_ADDRESS:?set it}`,
  ])('the interpolation check finds %s, and passes $$ by', (form) => {
    expect(interpolationsNotRequired(`SITE_ADDRESS: ${form}\ntest: $$HOME\n`)).toEqual([form]);
  });

  it('the example names exactly the variables compose.yaml interpolates, the guide’s eight among them', async () => {
    const names = [...settingsOf(await text(productionExample)).keys()].sort();

    expect(names).toEqual(interpolatedNames(await text(composeFile)));
    expect(names).toEqual(
      expect.arrayContaining([
        'SITE_ADDRESS',
        'PUBLIC_BASE_URL',
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_USER',
        'MAIL_FROM',
        'SECOND_STEP_KEY_ID',
      ]),
    );
  });

  it('the example gives the three fixed values and addresses under .invalid only, and no secret', async () => {
    const example = settingsOf(await text(productionExample));
    const host = (name: string) => example.get(name) ?? '';

    expect([
      example.get('SECRETS_DIR'),
      example.get('BACKUP_DIR_HOST'),
      example.get('DB_VOLUME'),
    ]).toEqual(['/etc/herstelcoach/secrets', '/var/backups/herstelcoach', 'herstelcoach-db']);
    expect(host('SITE_ADDRESS')).toBe('app.example.invalid');
    expect(host('PUBLIC_BASE_URL')).toBe('https://app.example.invalid');
    expect(host('SMTP_HOST')).toBe('smtp.example.invalid');
    expect(host('MAIL_FROM')).toBe('herstelcoach@example.invalid');
    expect(
      [...example].filter(
        ([name, value]) => value.includes('@') || /(PASSWORD|_KEY|SECRET|TOKEN)$/.test(name),
      ),
    ).toEqual([
      ['SMTP_USER', 'herstelcoach@example.invalid'],
      ['MAIL_FROM', 'herstelcoach@example.invalid'],
    ]);
  });

  it('the example says above each setting, in a comment line, what to put there', async () => {
    const lines = (await text(productionExample)).split('\n');

    expect(
      lines.filter((line, at) => /^[A-Z]/.test(line) && !(lines[at - 1] ?? '').startsWith('# ')),
    ).toEqual([]);
  });
});

describe('10-roles-and-database.sh', () => {
  /** The role options local-databases.ts creates its roles with; the file does not export them. */
  async function localRoleOptions(): Promise<string> {
    const setup = await readFile(
      fileURLToPath(import.meta.resolve('@herstelcoach/api/test-support/local-databases.ts')),
      'utf8',
    );
    const options = /const roleOptions = '([^']*)';/.exec(setup)?.[1];
    expect(options).toBeDefined();
    return options ?? '';
  }

  /** The options of each role the script creates. */
  function roleOptionsIn(script: string): Record<string, string> {
    return Object.fromEntries(
      [...script.matchAll(/^create role (\S+) (.*) password :'\w+';$/gm)].map((match) => [
        match[1],
        match[2],
      ]),
    );
  }

  /** The script's heredocs: each delimiter as written, and the lines inside it. */
  function heredocs(script: string): { delimiter: string; lines: string[] }[] {
    const lines = script.split('\n');
    return lines.flatMap((line, at) => {
      const delimiter = /<<-?\s*(\S+)\s*$/.exec(line)?.[1];
      if (delimiter === undefined) {
        return [];
      }
      const word = delimiter.replace(/^'(.*)'$/, '$1');
      const end = lines.indexOf(word, at + 1);
      return [{ delimiter, lines: lines.slice(at + 1, end === -1 ? undefined : end) }];
    });
  }

  it('creates both roles with exactly the options of roleOptions in local-databases.ts', async () => {
    const options = await localRoleOptions();

    expect(roleOptionsIn(await text(initScript))).toEqual({
      [ownerRole]: options,
      [appRole]: options,
    });
  });

  it('the role-options check finds a role whose options differ', async () => {
    const options = await localRoleOptions();
    const changed = (await text(initScript)).replace(
      `${appRole} ${options}`,
      `${appRole} ${options.replace('nobypassrls', 'bypassrls')}`,
    );

    expect(roleOptionsIn(changed)[appRole]).not.toBe(options);
  });

  it('runs one psql, stopping at the first error, on one quoted heredoc: the passwords read by \\set from the secret files, the roles, the database owned by the owner role, and database-rights.sql with both role names', async () => {
    const script = await text(initScript);
    const options = await localRoleOptions();

    expect(script.split('\n').filter((line) => /^\s*psql /.test(line))).toEqual([
      `psql -v ON_ERROR_STOP=1 --no-psqlrc --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'`,
    ]);
    expect(heredocs(script)).toEqual([
      {
        delimiter: "'SQL'",
        lines: [
          '\\set owner_password `cat /run/secrets/owner_db_password`',
          '\\set app_password `cat /run/secrets/app_db_password`',
          `create role ${ownerRole} ${options} password :'owner_password';`,
          `create role ${appRole} ${options} password :'app_password';`,
          `create database ${database} owner ${ownerRole};`,
          `\\connect ${database}`,
          `\\set owner_role ${ownerRole}`,
          `\\set app_role ${appRole}`,
          '\\i /herstelcoach/database-rights.sql',
        ],
      },
    ]);
  });

  it('reads no password in the shell: outside the heredoc no command substitution and no cat', async () => {
    const script = await text(initScript);
    const inside = new Set(heredocs(script).flatMap(({ lines }) => lines));
    const shell = script.split('\n').filter((line) => !inside.has(line) && !line.startsWith('#'));

    expect(shell.filter((line) => /`|\$\(|\bcat\b/.test(line))).toEqual([]);
  });

  it('stops before psql when a password file is missing or empty', async () => {
    const lines = (await text(initScript)).split('\n');
    const beforePsql = lines.slice(
      0,
      lines.findIndex((line) => line.startsWith('psql ')),
    );

    expect(beforePsql).toEqual(
      expect.arrayContaining([
        'for secret in owner_db_password app_db_password; do',
        '  if [ ! -s "/run/secrets/$secret" ]; then',
        '    exit 1',
      ]),
    );
  });

  it('is executable in git', async () => {
    const listed = await run(
      'git',
      ['ls-files', '-s', '--', 'deploy/db/init/10-roles-and-database.sh'],
      {
        cwd: repositoryRoot,
        env: { PATH: process.env.PATH ?? '' },
      },
    );

    expect(listed.code).toBe(0);
    expect(listed.stdout.split(/\s+/)[0]).toBe('100755');
  });
});
