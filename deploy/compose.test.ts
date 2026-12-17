import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..');
const serverDockerfile = join(import.meta.dirname, 'server.Dockerfile');
const proxyDockerfile = join(import.meta.dirname, 'proxy.Dockerfile');
const caddyfile = join(import.meta.dirname, 'proxy', 'Caddyfile');
const viteConfig = join(repositoryRoot, 'apps', 'web', 'vite.config.ts');
const exercisesRoutes = join(
  repositoryRoot,
  'apps',
  'api',
  'src',
  'library',
  'exercises.routes.ts',
);
const createAppSource = join(repositoryRoot, 'apps', 'api', 'src', 'http', 'create-app.ts');
const sharedLibrary = join(repositoryRoot, 'packages', 'shared', 'src', 'library.ts');
const hostingGuide = join(import.meta.dirname, 'HOSTING.md');
const runScript = join(import.meta.dirname, 'scripts', 'run.sh');
const composeFile = join(import.meta.dirname, 'compose.yaml');
const productionExample = join(import.meta.dirname, 'production.env.example');
const initScript = join(import.meta.dirname, 'db', 'init', '10-roles-and-database.sh');

/** The Debian release the server image names: its ffmpeg is that release's package. */
const serverRelease = 'bookworm';
/** Where the server image makes the video directory, and the services mount the video volume. */
const videoDir = '/videos';
/** The server's process limit, threads included: 18 were measured with a conversion running. */
const serverProcessLimit = 256;
/** The lines of the Compose files under each service's `core:`, soft and hard at 0. */
const coreFileLimit = '        soft: 0\n        hard: 0\n';

type Run = { code: number; stdout: string; stderr: string };
type Recorded = { startedBy: string; arguments: string[]; environment: Map<string, string> };

/** Runs `file`; `input`, when given, is its standard input. */
function run(
  file: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string>; input?: string | undefined },
): Promise<Run> {
  const { input, ...started } = options;
  return new Promise((resolve) => {
    const child = execFile(file, args, started, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({ code, stdout, stderr });
    });
    if (input !== undefined) {
      child.stdin?.end(input);
    }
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

/** Whether a RUN command is an `apt-get install` of `name`, among others. */
function installs(name: string): (command: string) => boolean {
  return (command) => command.startsWith('apt-get install ') && command.split(' ').includes(name);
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

/** The value the Caddyfile's header block gives `name`, quotes included; throws when the block sets it not exactly once. */
async function headerValue(name: string): Promise<string> {
  const values = block(await text(caddyfile), 'header {')
    .filter((line) => line.startsWith(`${name} `))
    .map((line) => line.slice(name.length + 1));
  if (values.length !== 1) {
    throw new Error(`the Caddyfile's header block sets ${name} ${values.length} times`);
  }
  return values[0] ?? '';
}

/** A route path as a whole-path regular expression: each `:param` one segment, the rest literal. */
function routePattern(path: string): string {
  const segments = path
    .split('/')
    .map((segment) =>
      segment.startsWith(':') ? '[^/]+' : segment.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    );
  return `^${segments.join('/')}$`;
}

/** The bytes a Caddyfile size in KiB or MiB stands for: Caddy reads those units as powers of 1,024. */
function caddySize(size: string): number {
  const parsed = size.match(/^(\d+)(KiB|MiB)$/);
  if (parsed?.[1] === undefined) {
    throw new Error(`not a size in KiB or MiB: ${size}`);
  }
  return Number(parsed[1]) * 1024 ** (parsed[2] === 'KiB' ? 1 : 2);
}

/** The Caddyfile's Permissions-Policy: each feature and its allowlist; throws on a member it cannot read or a feature listed twice. */
async function permissionsPolicy(): Promise<Map<string, string[]>> {
  const quoted = (await headerValue('Permissions-Policy')).match(/^`([^`]+)`$/)?.[1];
  if (quoted === undefined) {
    throw new Error('no backtick-quoted Permissions-Policy in the Caddyfile');
  }
  const features = new Map<string, string[]>();
  for (const member of quoted.split(', ')) {
    const parsed = member.match(/^([a-z-]+)=\(([^()]*)\)$/);
    if (parsed?.[1] === undefined || parsed[2] === undefined) {
      throw new Error(`not a feature and its allowlist: ${member}`);
    }
    if (features.has(parsed[1])) {
      throw new Error(`${parsed[1]} listed twice`);
    }
    features.set(parsed[1], parsed[2] === '' ? [] : parsed[2].split(' '));
  }
  return features;
}

describe('the Dockerfiles', () => {
  it('build the server from node:<the version in .nvmrc>-bookworm-slim in both stages, and the proxy from node:<the version>-slim and then caddy:2', async () => {
    const version = (await text(join(repositoryRoot, '.nvmrc'))).trim();
    const images = async (dockerfile: string) =>
      (await stages(dockerfile)).map(([from]) => from?.split(' ')[1]);
    const server = `node:${version}-${serverRelease}-slim`;

    expect(await images(serverDockerfile)).toEqual([server, server]);
    expect(await images(proxyDockerfile)).toEqual([`node:${version}-slim`, 'caddy:2']);
  });

  it('install the ffmpeg package in the server from the release’s own sources, before the PostgreSQL repository is added, without recommended packages', async () => {
    const run = commands(await finalStage(serverDockerfile));
    const installsFfmpeg = run.findIndex(installs('ffmpeg'));
    const addsRepository = run.findIndex((command) =>
      command.endsWith(' > /etc/apt/sources.list.d/pgdg.list'),
    );

    expect(installsFfmpeg).toBeGreaterThan(0);
    expect(run[installsFfmpeg]?.split(' ')).toContain('--no-install-recommends');
    expect(run.slice(0, installsFfmpeg)).toContain('apt-get update');
    expect(installsFfmpeg).toBeLessThan(addsRepository);
  });

  it('set FFMPEG_PATH and FFPROBE_PATH in the server’s final stage to where the ffmpeg package puts the two programs', async () => {
    const settings = (await finalStage(serverDockerfile))
      .filter((instruction) => instruction.startsWith('ENV '))
      .flatMap((instruction) => instruction.slice('ENV '.length).split(' '));

    // Debian 12's ffmpeg package installs both in /usr/bin, as `dpkg -L ffmpeg` lists in the built
    // image (docs/references/ffmpeg.md).
    expect(settings.sort()).toEqual(
      ['FFMPEG_PATH=/usr/bin/ffmpeg', 'FFPROBE_PATH=/usr/bin/ffprobe'].sort(),
    );
  });

  it('make the video directory in the server’s final stage, the server user’s alone, so a new volume mounted there starts as theirs', async () => {
    expect(commands(await finalStage(serverDockerfile))).toContain(
      `install -d -o node -g node -m 0700 ${videoDir}`,
    );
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

  it('install postgresql-client-16 in the server from the PostgreSQL repository for the release its base names, its key fetched over HTTPS only by a curl removed again', async () => {
    const run = commands(await finalStage(serverDockerfile));
    const keyFetches = run.filter(
      (command) =>
        command.startsWith('curl ') &&
        command.endsWith(' https://www.postgresql.org/media/keys/ACCC4CF8.asc'),
    );

    expect(run).toContain(
      `echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${serverRelease}-pgdg main' > /etc/apt/sources.list.d/pgdg.list`,
    );
    expect(run.some(installs('postgresql-client-16'))).toBe(true);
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

  it('limits a header to 16KiB, the headers to 10s, a body to 1m between two reads at under 1024 bytes a second and 30m in all, an answer to 1m between two writes, and an idle connection to 2m', async () => {
    const source = await text(caddyfile);

    expect(source.split('\n')[0]).toBe('{');
    expect(children(source, 'servers {')).toEqual(['max_header_size 16KiB', 'timeouts {']);
    expect(block(source, 'timeouts {').sort()).toEqual(
      [
        'idle 2m',
        'read_body 30m',
        'read_body_idle 1m 1024',
        'read_header 10s',
        'write_idle 1m',
      ].sort(),
    );
  });

  it('names an upload by a PUT on exactly the upload route’s path under /api, capitals counted as Hono counts them, and everything else by the negation of those same two conditions', async () => {
    const source = await text(caddyfile);
    const routes = await text(exercisesRoutes);
    const streamRoutes = [...routes.matchAll(/\.fullStream\(\s*'([A-Z]+)',\s*'([^']+)'/g)];
    const prefix = (await text(createAppSource)).match(/^const apiPrefix = '([^']+)';$/m)?.[1];

    expect(streamRoutes, 'stream routes in exercises.routes.ts').toHaveLength(1);
    expect(prefix, 'no apiPrefix in create-app.ts').toBeDefined();
    const [, method, path] = streamRoutes[0] ?? [];
    const upload = block(source, '@upload {');

    expect(upload).toEqual([`method ${method}`, `path_regexp ${routePattern(`${prefix}${path}`)}`]);
    expect(upload).toEqual(['method PUT', 'path_regexp ^/api/exercises/[^/]+/video-upload$']);
    expect(children(source, '@notUpload {')).toEqual(['not {']);
    expect(block(source, 'not {')).toEqual(upload);
  });

  it('holds an upload’s body to 500MiB, the server’s largest upload, and every other body to 100KiB, the server’s limit on any other body', async () => {
    const source = await text(caddyfile);
    const largestUpload = (await text(sharedLibrary)).match(
      /^export const VIDEO_UPLOAD_MAX_BYTES = ([\d_]+);$/m,
    )?.[1];
    const otherBodyKiB = (await text(createAppSource)).match(
      /^const maxBodyBytes = (\d+) \* 1024;$/m,
    )?.[1];

    expect(largestUpload, 'no VIDEO_UPLOAD_MAX_BYTES in packages/shared').toBeDefined();
    expect(otherBodyKiB, 'no maxBodyBytes in create-app.ts').toBeDefined();
    expect(block(source, 'request_body @upload {')).toEqual(['max_size 500MiB']);
    expect(block(source, 'request_body @notUpload {')).toEqual(['max_size 100KiB']);
    expect(caddySize('500MiB')).toBe(Number(largestUpload?.replaceAll('_', '')));
    expect(caddySize('100KiB')).toBe(Number(otherBodyKiB) * 1024);
  });

  it('passes a body on as it arrives: no request_buffers', async () => {
    const tokens = (await text(caddyfile)).split(/\s+/);

    expect(tokens).not.toContain('request_buffers');
    expect(tokens).not.toContain('buffer_requests');
  });

  it('sets the five headers and removes Server in one deferred header block', async () => {
    expect(block(await text(caddyfile), 'header {').sort()).toEqual(
      [
        'defer',
        `Content-Security-Policy "default-src 'self'; base-uri 'self'; form-action 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'"`,
        `Permissions-Policy \`camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=(), fullscreen=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com"), picture-in-picture=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com"), encrypted-media=(self "https://www.youtube-nocookie.com" "https://player.vimeo.com")\``,
        'Strict-Transport-Security "max-age=31536000"',
        'X-Content-Type-Options nosniff',
        'Referrer-Policy no-referrer',
        '-Server',
      ].sort(),
    );
  });

  it('sends the same content security policy as the web app’s preview', async () => {
    const proxyPolicy = (await headerValue('Content-Security-Policy')).match(/^"([^"]+)"$/)?.[1];
    const previewPolicy = (await text(viteConfig)).match(
      /'Content-Security-Policy':\s*"([^"]+)"/,
    )?.[1];

    expect(proxyPolicy, 'no quoted policy in the Caddyfile').toBeDefined();
    expect(previewPolicy, 'no policy in apps/web/vite.config.ts').toBeDefined();
    expect(proxyPolicy).toBe(previewPolicy);
  });

  it('gives fullscreen, picture-in-picture and encrypted-media to the page and the two player hosts only, and every other feature it lists to nobody', async () => {
    const features = await permissionsPolicy();
    const players = ['self', '"https://www.youtube-nocookie.com"', '"https://player.vimeo.com"'];
    const playerFeatures = ['fullscreen', 'picture-in-picture', 'encrypted-media'];

    for (const feature of playerFeatures) {
      expect(features.get(feature), feature).toEqual(players);
    }
    const others = [...features].filter(([feature]) => !playerFeatures.includes(feature));
    expect(others.map(([feature]) => feature)).toEqual(
      expect.arrayContaining([
        'camera',
        'microphone',
        'geolocation',
        'payment',
        'usb',
        'browsing-topics',
      ]),
    );
    for (const [feature, allowlist] of others) {
      expect(allowlist, feature).toEqual([]);
    }
  });

  it('has the hosting guide name both player hosts the policy allows frames from', async () => {
    const policy = (await headerValue('Content-Security-Policy')).match(/^"([^"]+)"$/)?.[1] ?? '';
    const frameSources = policy
      .split('; ')
      .find((directive) => directive.startsWith('frame-src '))
      ?.split(' ')
      .slice(1);
    const guide = await text(hostingGuide);

    expect(frameSources).toHaveLength(2);
    for (const host of frameSources ?? []) {
      expect(guide, host).toContain(host);
    }
  });

  it('gives the site the two matchers, their two body limits, that header block and the two handles, in that order, and nothing else', async () => {
    expect(children(await text(caddyfile), '{$SITE_ADDRESS} {')).toEqual([
      '@upload {',
      '@notUpload {',
      'request_body @upload {',
      'request_body @notUpload {',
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
    expect(result.stderr).toBe(
      'usage: run.sh migrate | setup <options> | owner-recovery <options> | backup | restore [--without-videos] <file>\n',
    );
    expect(await recorded()).toBeUndefined();
  });

  it('the hosting guide quotes the list of commands as run.sh prints it', async () => {
    const result = await runSh(['unknown'], containerEnvironment());

    expect(await text(hostingGuide)).toContain(`\n${result.stderr.trimEnd()}\n`);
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
    { given: '--without-videos and a file', files: ['--without-videos', backupFile] },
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
});

// The production Compose file, as Compose itself resolves it. The shapes below were read from the
// installed Compose's own output (`docker compose config --format json`, v5.4.0) — no source; our
// own run: environment is always a map of strings, secrets `{ source, target }`, a volume
// `{ type, source, target, read_only }`, a port `{ target, published }` with `published` a string,
// `depends_on` `{ condition, required }`, a health check's durations Go strings (`1m0s`),
// `mem_limit` and `memswap_limit` bytes as a string, `pids_limit` a number, and a key the file does
// not set is absent or null.

type Mount = { type: string; source?: string; target: string; read_only?: boolean };
type Service = {
  image?: string;
  build?: { context: string; dockerfile: string; args?: Record<string, string> };
  entrypoint?: string[] | null;
  command?: string[] | null;
  profiles?: string[];
  depends_on?: Record<string, { condition: string; required: boolean }>;
  environment?: Record<string, string | null>;
  secrets?: { source: string; target: string }[];
  volumes?: Mount[];
  ports?: { target: number; published?: string; host_ip?: string }[];
  healthcheck?: {
    test: string[];
    interval?: string;
    timeout?: string;
    retries?: number;
    start_period?: string;
  };
  restart?: string;
  stop_grace_period?: string;
  working_dir?: string;
  user?: string;
  read_only?: boolean;
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
  logging?: { driver: string; options?: Record<string, string> };
  init?: boolean;
  /** Bytes, as a string. */
  mem_limit?: string;
  memswap_limit?: string;
  pids_limit?: number;
  /** A limit as one number for soft and hard alike, or as `{ soft, hard }`; a zero is left out. */
  ulimits?: Record<string, number | { soft?: number; hard?: number }>;
};
type Configuration = {
  name: string;
  services: Record<string, Service>;
  secrets?: Record<string, { file: string }>;
  volumes?: Record<string, { name?: string } | null>;
};

/**
 * The configuration Compose resolves from `files`, in that order, and the environment file
 * `envFile`, every profile included. Only PATH is handed on: a variable of the caller's shell would
 * take the place of the environment file's value.
 */
function composeConfig(
  files: string | readonly string[],
  envFile: string,
  path = process.env.PATH ?? '',
): Promise<Configuration> {
  const named = (typeof files === 'string' ? [files] : files).flatMap((file) => ['-f', file]);
  const args = ['compose', '--env-file', envFile, ...named, '--profile', '*', 'config'];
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

/** The lines of a Compose file that still hold a `$` once each `${NAME:?}` is taken out. */
function interpolationsNotRequired(source: string): string[] {
  return source
    .replaceAll(/\$\{[A-Z][A-Z0-9_]*:\?\}/g, '')
    .split('\n')
    .filter((line) => line.includes('$'));
}

/** A size as Compose resolves it, in bytes: a whole number followed by k, m or g, each 1,024 of the one before. */
function bytesOf(size: string): string {
  const [, amount, unit] = /^(\d+)([kmg])$/.exec(size) ?? [];
  if (amount === undefined || unit === undefined) {
    throw new Error(`not a size in k, m or g: ${size}`);
  }
  return String(Number(amount) * 1024 ** ('kmg'.indexOf(unit) + 1));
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

/** Where the block of the service `name` starts in a Compose file's lines, and where it ends. */
function serviceBlock(lines: readonly string[], name: string): { start: number; end: number } {
  const start = lines.indexOf(`  ${name}:`);
  if (start === -1) {
    throw new Error(`no service ${name}`);
  }
  const after = lines.findIndex(
    (line, at) => at > start && line !== '' && !line.startsWith('    '),
  );
  return { start, end: after === -1 ? lines.length : after };
}

/** A change of a Compose file: its one `from` in the block of the service `name` replaced by `to`. */
function inService(name: string, from: string, to: string): (yaml: string) => string {
  return (yaml) => {
    const lines = yaml.split('\n');
    const { start, end } = serviceBlock(lines, name);
    const block = lines.slice(start, end).join('\n');
    return [...lines.slice(0, start), replaceOnce(block, from, to), ...lines.slice(end)].join('\n');
  };
}

/** A change of a Compose file: the block of the service `name` taken out. */
function withoutService(name: string): (yaml: string) => string {
  return (yaml) => {
    const lines = yaml.split('\n');
    const { start, end } = serviceBlock(lines, name);
    return [...lines.slice(0, start), ...lines.slice(end)].join('\n');
  };
}

/** The changes made one after the other. */
function together(...changes: ((yaml: string) => string)[]): (yaml: string) => string {
  return (yaml) => changes.reduce((changed, change) => change(changed), yaml);
}

/** A change of `compose.yaml` anywhere in the file. */
function inFile(from: string, to: string): (yaml: string) => string {
  return (yaml) => replaceOnce(yaml, from, to);
}

/** A change of `compose.yaml`: `lines` added to the service `name`, under its own line. */
function addTo(name: string, ...lines: string[]): (yaml: string) => string {
  return inFile(`\n  ${name}:\n`, `\n  ${name}:\n${lines.map((line) => `    ${line}\n`).join('')}`);
}

/** A change of `compose.yaml`: `entry` added to the environment of the service `name`. */
function addEnvironment(name: string, entry: string): (yaml: string) => string {
  return inService(name, '    environment:\n', `    environment:\n      ${entry}\n`);
}

const serviceNames = ['cli', 'db', 'proxy', 'restore', 'server'];
const ownerRole = 'herstelcoach_owner';
const appRole = 'herstelcoach_app';
const database = 'herstelcoach';

/** The secrets of each service, as `design.md` (Secrets) gives them. */
const secretsOf: Record<string, string[]> = {
  cli: ['address_hash_key', 'owner_db_password', 'smtp_password'],
  db: ['app_db_password', 'owner_db_password', 'postgres_password'],
  proxy: [],
  restore: ['owner_db_password'],
  server: ['address_hash_key', 'app_db_password', 'second_step_key', 'smtp_password'],
};

/** The repository root a configuration was resolved from, and each value of its environment file. */
type Context = { root: string; value: (name: string) => string };

function service(configuration: Configuration, name: string): Service {
  expect(configuration.services[name], `the service ${name}`).toBeDefined();
  return configuration.services[name] ?? {};
}

function each<T>(configuration: Configuration, read: (service: Service) => T): Record<string, T> {
  return Object.fromEntries(
    Object.entries(configuration.services).map(([name, found]) => [name, read(found)]),
  );
}

/** A mount as `<type> <source> <target> <read-only>`. */
function mountText({ type, source, target, read_only }: Mount): string {
  return `${type} ${source} ${target} ${read_only === true}`;
}

/** The mounts of a service at `target`, as `{ type, source, read_only }`. */
function mountsAt(configuration: Configuration, name: string, target: string) {
  return (service(configuration, name).volumes ?? [])
    .filter((mount) => mount.target === target)
    .map(({ type, source, read_only }) => ({ type, source, read_only: read_only === true }));
}

type Rule<C = Context> = {
  rule: string;
  holds: (configuration: Configuration, context: C) => void;
  breaks: { change: string; apply: (yaml: string) => string }[];
};

/**
 * The rules the production configuration keeps. Each is shown to fail on a copy of `compose.yaml`
 * changed in a temporary folder to break exactly that rule.
 */
const rules: Rule[] = [
  {
    rule: 'is the project herstelcoach',
    holds: (configuration) => {
      expect(configuration.name).toBe('herstelcoach');
    },
    breaks: [{ change: 'leaves the name out', apply: inFile('\nname: herstelcoach\n', '\n') }],
  },
  {
    rule: 'runs the five services: db on postgres:16, cli, server and restore on the one server image, the proxy on its own',
    holds: (configuration, { root }) => {
      const server = {
        image: 'herstelcoach-server',
        build: { context: root, dockerfile: 'deploy/server.Dockerfile' },
      };
      expect(each(configuration, ({ image, build }) => ({ image, build }))).toEqual({
        db: { image: 'postgres:16' },
        cli: server,
        server,
        restore: server,
        proxy: {
          image: 'herstelcoach-proxy',
          build: { context: root, dockerfile: 'deploy/proxy.Dockerfile' },
        },
      });
    },
    breaks: [
      {
        change: 'adds a sixth service',
        apply: inFile('\nvolumes:\n', '\n  mail:\n    image: axllent/mailpit\n\nvolumes:\n'),
      },
      {
        change: 'runs db on postgres:17',
        apply: inService('db', 'image: postgres:16', 'image: postgres:17'),
      },
      {
        change: 'gives the restore an image name of its own',
        apply: addTo('restore', 'image: herstelcoach-restore'),
      },
      {
        change: 'builds cli from the proxy Dockerfile',
        apply: addTo('cli', 'build:', '  context: ..', '  dockerfile: deploy/proxy.Dockerfile'),
      },
      {
        change: 'names the proxy’s image otherwise',
        apply: inService('proxy', 'image: herstelcoach-proxy', 'image: herstelcoach-web'),
      },
      {
        change: 'gives the server image a build argument',
        apply: inFile(
          '    dockerfile: deploy/server.Dockerfile\n',
          '    dockerfile: deploy/server.Dockerfile\n    args:\n      NODE_ENV: production\n',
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
    rule: 'starts db with terse error logging, cli with run.sh migrate, the restore with run.sh restore and no command, and the server with the image’s own',
    holds: (configuration) => {
      expect(
        each(configuration, ({ entrypoint, command }) => ({
          entrypoint: entrypoint ?? null,
          command: command ?? null,
        })),
      ).toEqual({
        db: { entrypoint: null, command: ['postgres', '-c', 'log_error_verbosity=terse'] },
        cli: { entrypoint: ['deploy/scripts/run.sh'], command: ['migrate'] },
        server: { entrypoint: null, command: null },
        proxy: { entrypoint: null, command: null },
        restore: { entrypoint: ['deploy/scripts/run.sh', 'restore'], command: null },
      });
    },
    breaks: [
      {
        change: 'gives the restore a command',
        apply: addTo('restore', 'command: ["/backups/herstelcoach-20261215T030000Z.dump"]'),
      },
      {
        change: 'logs db’s errors with their detail',
        apply: inService('db', 'log_error_verbosity=terse', 'log_error_verbosity=default'),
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
      {
        change: 'names the restore service otherwise',
        apply: inFile('\n  restore:\n', '\n  restorer:\n'),
      },
    ],
  },
  {
    rule: 'gives each secret to exactly the services that use it, from a file in SECRETS_DIR',
    holds: (configuration, { value }) => {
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
          .map((name) => `${name} ${value('SECRETS_DIR')}/${name}`)
          .sort(),
      );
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
        change: 'gives the proxy smtp_password',
        apply: addTo('proxy', 'secrets: [smtp_password]'),
      },
      {
        change: 'reads smtp_password from a file outside SECRETS_DIR',
        apply: inFile(`\${SECRETS_DIR:?}/smtp_password`, '/etc/elsewhere/smtp_password'),
      },
    ],
  },
  {
    rule: 'gives each service exactly its settings, each value but the fixed ones from the environment file',
    holds: (configuration, { value }) => {
      const mail = {
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: value('SMTP_HOST'),
        SMTP_PORT: value('SMTP_PORT'),
        SMTP_SECURE: value('SMTP_SECURE'),
        SMTP_USER: value('SMTP_USER'),
        MAIL_FROM: value('MAIL_FROM'),
        SMTP_PASSWORD_FILE: '/run/secrets/smtp_password',
      };
      const client = { PGHOST: 'db', PGUSER: ownerRole, PGDATABASE: database };
      expect(each(configuration, (found) => found.environment)).toEqual({
        db: { POSTGRES_PASSWORD_FILE: '/run/secrets/postgres_password' },
        cli: {
          APP_ENV: 'production',
          MIGRATION_DATABASE_URL: `postgres://${ownerRole}@db:5432/${database}`,
          MIGRATION_DATABASE_PASSWORD_FILE: '/run/secrets/owner_db_password',
          PUBLIC_BASE_URL: value('PUBLIC_BASE_URL'),
          ADDRESS_HASH_KEY_FILE: '/run/secrets/address_hash_key',
          ...mail,
          ...client,
          BACKUP_DIR: '/backups',
          VIDEO_DIR: videoDir,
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
          VIDEO_DIR: videoDir,
        },
        proxy: { SITE_ADDRESS: value('SITE_ADDRESS') },
        restore: {
          ...client,
          MIGRATION_DATABASE_PASSWORD_FILE: '/run/secrets/owner_db_password',
          VIDEO_DIR: videoDir,
        },
      });
    },
    breaks: [
      {
        change: 'leaves the server’s VIDEO_DIR out',
        apply: inService('server', `      VIDEO_DIR: ${videoDir}\n`, ''),
      },
      {
        change: 'gives the server a VIDEO_DIR its volume is not mounted at',
        apply: inService('server', `VIDEO_DIR: ${videoDir}`, 'VIDEO_DIR: /srv/videos'),
      },
      {
        change: 'gives the server NAPI_RS_NATIVE_LIBRARY_PATH',
        apply: addEnvironment('server', 'NAPI_RS_NATIVE_LIBRARY_PATH: /tmp/argon2.node'),
      },
      {
        change: 'gives the server MIGRATION_DATABASE_URL',
        apply: addEnvironment(
          'server',
          `MIGRATION_DATABASE_URL: postgres://${ownerRole}@db:5432/${database}`,
        ),
      },
      {
        change: 'gives the server SMTP_PASSWORD',
        apply: addEnvironment('server', 'SMTP_PASSWORD: not-a-real-one'),
      },
      {
        change: 'gives cli ADDRESS_HASH_KEY',
        apply: addEnvironment('cli', 'ADDRESS_HASH_KEY: not-a-real-one'),
      },
      {
        change: 'writes a password into the server’s DATABASE_URL',
        apply: inService('server', `${appRole}@db`, `${appRole}:not-a-real-one@db`),
      },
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
      ...['cli', 'restore'].flatMap((name) => [
        { change: `gives ${name} PGPORT`, apply: addEnvironment(name, 'PGPORT: "5432"') },
        {
          change: `gives ${name} PGPASSWORD`,
          apply: addEnvironment(name, 'PGPASSWORD: not-a-real-one'),
        },
      ]),
      {
        change: 'leaves cli’s BACKUP_DIR out',
        apply: inService('cli', '      BACKUP_DIR: /backups\n', ''),
      },
      {
        change: 'leaves the restore’s PGDATABASE out',
        apply: inService('restore', `      PGDATABASE: ${database}\n`, ''),
      },
      {
        change: 'fixes cli’s SMTP_SECURE',
        apply: inService('cli', `SMTP_SECURE: \${SMTP_SECURE:?}`, 'SMTP_SECURE: "true"'),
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
      { change: 'publishes the database’s port', apply: addTo('db', 'ports: ["5432:5432"]') },
      { change: 'publishes the server’s port', apply: addTo('server', 'ports: ["3000:3000"]') },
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
      const on = (name: string, condition: string) => ({ [name]: { condition, required: true } });
      expect(each(configuration, (found) => found.depends_on)).toEqual({
        db: undefined,
        cli: on('db', 'service_healthy'),
        server: on('cli', 'service_completed_successfully'),
        proxy: on('server', 'service_healthy'),
        restore: on('db', 'service_healthy'),
      });
    },
    breaks: [
      {
        change: 'lets the restore start without db',
        apply: inService(
          'restore',
          '        condition: service_healthy\n',
          '        condition: service_healthy\n        required: false\n',
        ),
      },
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
      { change: 'sets cli’s working_dir', apply: addTo('cli', 'working_dir: /app') },
      { change: 'sets the restore’s user', apply: addTo('restore', 'user: node') },
      { change: 'sets the proxy read_only', apply: addTo('proxy', 'read_only: true') },
    ],
  },
  {
    rule: 'mounts the backup folder at /backups, read-write for cli and read-only for the restore',
    holds: (configuration, { value }) => {
      const backups = value('BACKUP_DIR_HOST');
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
    rule: `keeps the videos in the one volume videos at ${videoDir}: read-write for the server and the restore, read-only for cli, which runs the backup, and in no other service`,
    holds: (configuration) => {
      const mount = (readOnly: boolean) => [`volume videos ${videoDir} ${readOnly}`];
      expect(
        each(configuration, (found) =>
          (found.volumes ?? [])
            .filter((mounted) => mounted.target === videoDir || mounted.source === 'videos')
            .map(mountText),
        ),
      ).toEqual({
        db: [],
        cli: mount(true),
        server: mount(false),
        proxy: [],
        restore: mount(false),
      });
    },
    breaks: [
      {
        change: 'mounts it read-write for cli',
        apply: inService('cli', `videos:${videoDir}:ro\n`, `videos:${videoDir}\n`),
      },
      {
        change: 'mounts it read-only for the server',
        apply: inService('server', `- videos:${videoDir}\n`, `- videos:${videoDir}:ro\n`),
      },
      {
        change: 'mounts it read-only for the restore',
        apply: inService('restore', `- videos:${videoDir}\n`, `- videos:${videoDir}:ro\n`),
      },
      {
        change: 'leaves the restore’s mount out',
        apply: inService('restore', `      - videos:${videoDir}\n`, ''),
      },
      {
        change: 'mounts a host folder for the server in its place',
        apply: inService('server', `- videos:${videoDir}\n`, `- /srv/videos:${videoDir}\n`),
      },
      {
        change: 'mounts it at /video for the server',
        apply: inService('server', `- videos:${videoDir}\n`, '- videos:/video\n'),
      },
      {
        change: 'mounts it for the proxy as well',
        apply: inService(
          'proxy',
          '      - caddy-config:/config\n',
          `      - caddy-config:/config\n      - videos:${videoDir}:ro\n`,
        ),
      },
    ],
  },
  {
    rule: `limits the server alone: its memory, swap included, to SERVER_MEMORY_LIMIT, its processes and threads to ${serverProcessLimit}, with an init process that reaps what a killed program started`,
    holds: (configuration, { value }) => {
      const memory = bytesOf(value('SERVER_MEMORY_LIMIT'));
      expect(
        each(configuration, ({ init, mem_limit, memswap_limit, pids_limit }) => ({
          init,
          mem_limit,
          memswap_limit,
          pids_limit,
        })),
      ).toEqual({
        db: {},
        cli: {},
        server: {
          // Node, as the first process, does not reap a process whose parent the converter killed:
          // it stays a zombie, counted against the process limit (seen running the converter's
          // tests in the image without an init process).
          init: true,
          mem_limit: memory,
          memswap_limit: memory,
          pids_limit: serverProcessLimit,
        },
        proxy: {},
        restore: {},
      });
    },
    breaks: [
      {
        change: 'leaves the server’s memory limit out',
        apply: inService('server', `    mem_limit: \${SERVER_MEMORY_LIMIT:?}\n`, ''),
      },
      {
        change: 'fixes the server’s memory limit at 2g',
        apply: inService('server', `mem_limit: \${SERVER_MEMORY_LIMIT:?}`, 'mem_limit: 2g'),
      },
      {
        change: 'lets the server swap as much again',
        apply: inService('server', `    memswap_limit: \${SERVER_MEMORY_LIMIT:?}\n`, ''),
      },
      {
        change: 'leaves the server’s process limit out',
        apply: inService('server', `    pids_limit: ${serverProcessLimit}\n`, ''),
      },
      {
        change: 'lifts the server’s process limit',
        apply: inService('server', `pids_limit: ${serverProcessLimit}`, 'pids_limit: -1'),
      },
      {
        change: 'leaves the server’s init process out',
        apply: inService('server', '    init: true\n', ''),
      },
      { change: 'limits cli’s memory as well', apply: addTo('cli', 'mem_limit: 512m') },
    ],
  },
  {
    rule: 'lets no service write a core file, which would hold its memory — an upload, a row, a secret — on disk: the core-file limit 0, soft and hard, in every service',
    holds: (configuration) => {
      // 0 for soft and hard alike: Compose leaves a zero out of what it prints (`core: 0` and
      // `{ soft: 0, hard: 0 }` print `{}`, `core: 1` prints `1`, `{ soft: 0, hard: 1 }` prints
      // `{ hard: 1 }`), and Docker is given 0 for both (`docker inspect` of a created container).
      const none = { core: {} };
      // Every service of the file, named: a service added without the limit fails here.
      expect(Object.keys(configuration.services).sort()).toEqual(
        ['cli', 'db', 'proxy', 'restore', 'server'].sort(),
      );
      expect(each(configuration, ({ ulimits }) => ulimits)).toEqual({
        db: none,
        cli: none,
        server: none,
        proxy: none,
        restore: none,
      });
    },
    breaks: [
      {
        change: 'lets the server write core files',
        apply: inService('server', coreFileLimit, '        soft: -1\n        hard: -1\n'),
      },
      {
        change: 'leaves the server’s core-file limit at 0 for the soft limit alone',
        apply: inService('server', '        hard: 0\n', '        hard: -1\n'),
      },
      ...['db', 'cli', 'server', 'proxy', 'restore'].map((name) => ({
        change: `leaves ${name}’s core-file limit out`,
        apply: inService(name, `    ulimits:\n      core:\n${coreFileLimit}`, ''),
      })),
      {
        change: 'adds a service without the limit',
        apply: inFile('\nservices:\n', '\nservices:\n  extra:\n    image: busybox:1\n'),
      },
    ],
  },
  {
    rule: 'keeps the database in the volume DB_VOLUME names, mounts the init folder and database-rights.sql read-only, and the proxy’s state in two volumes',
    holds: (configuration, { root, value }) => {
      const db = join(root, 'deploy', 'db');
      expect(configuration.volumes?.['db-data']?.name).toBe(value('DB_VOLUME'));
      expect(
        each(configuration, (found) =>
          (found.volumes ?? [])
            .filter((mount) => mount.target !== '/backups' && mount.target !== videoDir)
            .map(mountText),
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
      expect(each(configuration, (found) => found.healthcheck)).toEqual({
        db: {
          test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
          interval: '5s',
          timeout: '5s',
          retries: 5,
          start_period: '1m0s',
        },
        cli: undefined,
        server: {
          test: [
            'CMD',
            'node',
            '-e',
            expect.stringMatching(
              /^fetch\('http:\/\/127\.0\.0\.1:3000\/api\/health'\)\..*process\.exit\(response\.status === 200 \? 0 : 1\)/,
            ),
          ],
          interval: '10s',
          timeout: '5s',
          retries: 3,
          start_period: '30s',
        },
        proxy: {
          test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:2019/config/'],
          interval: '10s',
          timeout: '5s',
          retries: 3,
        },
        restore: undefined,
      });
    },
    breaks: [
      {
        change: 'checks the proxy with curl',
        apply: inService('proxy', '"wget", "-q", "-O", "/dev/null"', '"curl", "-fsS"'),
      },
      {
        change: 'leaves db’s start_period out',
        apply: inService('db', '      start_period: 60s\n', ''),
      },
      {
        change: 'checks the server on another path',
        apply: inService('server', '/api/health', '/health'),
      },
      {
        change: 'leaves the server’s start_period out',
        apply: inService('server', '      start_period: 30s\n', ''),
      },
    ],
  },
  {
    rule: 'drops every capability of cli, the server and the restore and lets them gain no privilege, gives the proxy back NET_BIND_SERVICE alone, and leaves db the image’s own',
    holds: (configuration) => {
      const none = { cap_drop: ['ALL'], security_opt: ['no-new-privileges:true'] };
      expect(
        each(configuration, ({ cap_drop, cap_add, security_opt }) => ({
          cap_drop,
          cap_add,
          security_opt,
        })),
      ).toEqual({
        db: {},
        cli: none,
        server: none,
        restore: none,
        proxy: { ...none, cap_add: ['NET_BIND_SERVICE'] },
      });
    },
    breaks: [
      ...['cli', 'server', 'restore'].flatMap((name) => [
        {
          change: `leaves ${name}’s cap_drop out`,
          apply: inService(name, '    cap_drop: [ALL]\n', ''),
        },
        {
          change: `leaves ${name}’s no-new-privileges out`,
          apply: inService(name, '    security_opt: ["no-new-privileges:true"]\n', ''),
        },
        { change: `adds ${name} a capability`, apply: addTo(name, 'cap_add: [CHOWN]') },
      ]),
      { change: 'drops db’s capabilities', apply: addTo('db', 'cap_drop: [ALL]') },
      {
        change: 'sets no-new-privileges on db',
        apply: addTo('db', 'security_opt: ["no-new-privileges:true"]'),
      },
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

const folders: string[] = [];

/** A new temporary folder, removed when the file's tests have run. */
async function folder(): Promise<string> {
  const made = await mkdtemp(join(tmpdir(), 'herstelcoach-compose-'));
  folders.push(made);
  return made;
}

afterAll(async () => {
  await Promise.all(folders.map((made) => rm(made, { recursive: true, force: true })));
});

/**
 * The configuration Compose resolves, with `environmentFile`, from copies of `files` in `root`'s
 * deploy/ folder, each changed by the function `changes` gives for its name, if any.
 */
async function configurationOfCopies(
  root: string,
  files: readonly string[],
  environmentFile: string,
  changes: Record<string, (yaml: string) => string> = {},
): Promise<Configuration> {
  await mkdir(join(root, 'deploy'), { recursive: true });
  const copies: string[] = [];
  for (const file of files) {
    const copy = join(root, 'deploy', basename(file));
    const change = changes[basename(file)] ?? ((yaml: string) => yaml);
    await writeFile(copy, change(await text(file)));
    copies.push(copy);
  }
  return composeConfig(copies, environmentFile);
}

describe('the production Compose file', () => {
  /** Each value of the environment file under test: a path for a folder, a size for the memory, else a word. */
  const value = (name: string) =>
    name === 'SERVER_MEMORY_LIMIT'
      ? '1234m'
      : ['SECRETS_DIR', 'BACKUP_DIR_HOST'].includes(name)
        ? `/changed/${name}`
        : `changed-${name}`;
  let environmentFile: string;
  let production: Configuration;
  let unchanged: { configuration: Configuration; context: Context };

  /** The configuration of a copy of compose.yaml with `apply` made to it, beside a deploy/ folder. */
  async function brokenCopy(
    apply: (yaml: string) => string,
  ): Promise<{ configuration: Configuration; context: Context }> {
    const root = await folder();
    const configuration = await configurationOfCopies(root, [composeFile], environmentFile, {
      'compose.yaml': apply,
    });
    return { configuration, context: { root, value } };
  }

  beforeAll(async () => {
    // The example's names, each with a value of its own, so a value fixed in compose.yaml shows.
    const names = [...settingsOf(await text(productionExample)).keys()];
    environmentFile = join(await folder(), 'changed.env');
    await writeFile(environmentFile, names.map((name) => `${name}=${value(name)}\n`).join(''));
    production = await composeConfig(composeFile, environmentFile);
    unchanged = await brokenCopy((yaml) => yaml);
  });

  it('is accepted by Compose with production.env.example as it is', async () => {
    await expect(composeConfig(composeFile, productionExample)).resolves.toHaveProperty('services');
  });

  it('fails, naming the Docker client, when docker is not on PATH', async () => {
    await expect(composeConfig(composeFile, productionExample, await folder())).rejects.toThrow(
      'The Docker client (docker) is not on PATH',
    );
  });

  it.each(rules)('$rule (the file, and an unchanged copy as the breaks make them)', ({ holds }) => {
    holds(production, { root: repositoryRoot, value });
    holds(unchanged.configuration, unchanged.context);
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
});

describe('compose.yaml and production.env.example as text', () => {
  it(`interpolate every value in the form \${NAME:?} and no other`, async () => {
    expect(interpolationsNotRequired(await text(composeFile))).toEqual([]);
  });

  it(`the interpolation check passes \${NAME:?} by and finds another form`, () => {
    expect(
      interpolationsNotRequired(`SITE_ADDRESS: \${SITE_ADDRESS:?}\nSMTP_HOST: \${SMTP_HOST}\n`),
    ).toEqual([`SMTP_HOST: \${SMTP_HOST}`]);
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

  it('the example gives the three fixed values and SECOND_STEP_KEY_ID 1, ends each value holding a dot in .invalid, and names no secret', async () => {
    const example = settingsOf(await text(productionExample));

    expect(
      ['SECRETS_DIR', 'BACKUP_DIR_HOST', 'DB_VOLUME', 'SECOND_STEP_KEY_ID'].map((name) =>
        example.get(name),
      ),
    ).toEqual(['/etc/herstelcoach/secrets', '/var/backups/herstelcoach', 'herstelcoach-db', '1']);
    expect(
      [...example.values()].filter((value) => value.includes('.') && !value.endsWith('.invalid')),
    ).toEqual([]);
    expect([...example.keys()].filter((name) => /(PASSWORD|_KEY)$/.test(name))).toEqual([]);
  });

  it('the example says above each setting, in a comment line, what to put there', async () => {
    const lines = (await text(productionExample)).split('\n');

    expect(
      lines.filter((line, at) => /^[A-Z]/.test(line) && !(lines[at - 1] ?? '').startsWith('# ')),
    ).toEqual([]);
  });
});

const localOverride = join(import.meta.dirname, 'compose.local.yaml');
const localEnvironment = join(import.meta.dirname, 'local.env');
const portsTakenOnTheOwnersMachine = ['3000', '3100', '5432', '5433'];

/**
 * A local configuration's context: also, for the rule that compares with it, the configuration of
 * compose.yaml alone, from the same folder and local.env.
 */
type LocalContext = Context & { base?: Configuration };

/** A rule of the local configuration; `needsBase` when it compares with compose.yaml alone. */
type LocalRule = Rule<LocalContext> & { needsBase?: true };

/** A service's published ports, as `<host address>:<published>:<target>`. */
function publishedPorts(found: Service): string[] {
  return (found.ports ?? []).map(
    ({ host_ip, published, target }) => `${host_ip ?? ''}:${published}:${target}`,
  );
}

const waitsForTheMailViewer = '    depends_on:\n      mail:\n        condition: service_healthy\n';

/**
 * The rules the local configuration keeps. Each is shown to fail on a copy of `compose.local.yaml`
 * changed in a temporary folder to break exactly that rule.
 */
const localRules: LocalRule[] = [
  {
    rule: 'binds every published port to 127.0.0.1 and publishes none of 3000, 3100, 5432 and 5433',
    holds: (configuration) => {
      const ports = Object.values(configuration.services).flatMap((found) => found.ports ?? []);
      expect(ports.length).toBeGreaterThan(0);
      expect(ports.filter(({ host_ip }) => host_ip !== '127.0.0.1')).toEqual([]);
      expect(
        ports.filter(({ published }) => portsTakenOnTheOwnersMachine.includes(published ?? '')),
      ).toEqual([]);
    },
    breaks: [
      {
        change: 'publishes the mail viewer on every address',
        apply: inService(
          'mail',
          `"127.0.0.1:\${MAIL_VIEWER_PORT:?}:8025"`,
          `"\${MAIL_VIEWER_PORT:?}:8025"`,
        ),
      },
      {
        change: 'publishes the proxy on 0.0.0.0',
        apply: inService('proxy', '"127.0.0.1:', '"0.0.0.0:'),
      },
      {
        change: 'publishes the mail viewer on 127.0.0.1:5433',
        apply: inService('mail', `\${MAIL_VIEWER_PORT:?}:8025`, '5433:8025'),
      },
      {
        change: 'publishes the proxy on 127.0.0.1:3000',
        apply: inService('proxy', `127.0.0.1:\${PROXY_PORT:?}:`, '127.0.0.1:3000:'),
      },
    ],
  },
  {
    rule: 'runs the server and cli with APP_ENV=development',
    holds: (configuration) => {
      expect(
        ['server', 'cli'].map((name) => service(configuration, name).environment?.APP_ENV),
      ).toEqual(['development', 'development']);
    },
    breaks: [
      {
        change: 'runs the server in production',
        apply: inService('server', 'APP_ENV: development', 'APP_ENV: production'),
      },
      {
        change: 'runs cli in production',
        apply: inService('cli', 'APP_ENV: development', 'APP_ENV: production'),
      },
      {
        change: 'leaves cli’s APP_ENV to compose.yaml',
        apply: inService('cli', '    environment:\n      APP_ENV: development\n', ''),
      },
    ],
  },
  {
    rule: 'publishes the proxy at 127.0.0.1:PROXY_PORT alone, in place of 80 and 443',
    holds: (configuration, { value }) => {
      const port = value('PROXY_PORT');
      expect(publishedPorts(service(configuration, 'proxy'))).toEqual([
        `127.0.0.1:${port}:${port}`,
      ]);
    },
    breaks: [
      {
        change: 'keeps 80 and 443 beside it, without !override',
        apply: inService('proxy', 'ports: !override', 'ports:'),
      },
      {
        change: 'publishes it to the proxy’s port 80',
        apply: inService('proxy', `:\${PROXY_PORT:?}"`, ':80"'),
      },
    ],
  },
  {
    rule: 'runs the mail viewer: axllent/mailpit at a fixed version, accepting any SMTP login without TLS, its web port at 127.0.0.1:MAIL_VIEWER_PORT, restarted unless stopped, with a health check, the log limits, no capability and no new privileges',
    holds: (configuration, { value }) => {
      const { image, ...rest } = service(configuration, 'mail');
      expect(image).toMatch(/^axllent\/mailpit:v\d+\.\d+\.\d+$/);
      // The Mailpit settings, ports and readyz were read from the image's own `--help` and from the
      // running local stack: our own run, no URL.
      expect(rest).toEqual({
        command: null,
        entrypoint: null,
        cap_drop: ['ALL'],
        security_opt: ['no-new-privileges:true'],
        // The core-file limit 0, soft and hard, as every service of compose.yaml has it.
        ulimits: { core: {} },
        logging: { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } },
        environment: { MP_SMTP_AUTH_ACCEPT_ANY: '1', MP_SMTP_AUTH_ALLOW_INSECURE: '1' },
        healthcheck: {
          test: ['CMD', '/mailpit', 'readyz'],
          interval: '5s',
          timeout: '5s',
          retries: 5,
        },
        networks: { default: null },
        ports: [
          {
            mode: 'ingress',
            host_ip: '127.0.0.1',
            target: 8025,
            published: value('MAIL_VIEWER_PORT'),
            protocol: 'tcp',
          },
        ],
        restart: 'unless-stopped',
      });
    },
    breaks: [
      {
        change: 'leaves the mail viewer out',
        apply: together(
          withoutService('mail'),
          inService('server', waitsForTheMailViewer, ''),
          inService('cli', waitsForTheMailViewer, ''),
        ),
      },
      {
        change: 'runs its latest version',
        apply: (yaml) => {
          const tag = /image: axllent\/mailpit:(\S+)/.exec(yaml)?.[1] ?? 'no tag';
          return inService('mail', `axllent/mailpit:${tag}`, 'axllent/mailpit:latest')(yaml);
        },
      },
      {
        change: 'leaves its health check out',
        apply: inService(
          'mail',
          '    healthcheck:\n      test: ["CMD", "/mailpit", "readyz"]\n      interval: 5s\n      timeout: 5s\n      retries: 5\n',
          '',
        ),
      },
      {
        change: 'leaves MP_SMTP_AUTH_ALLOW_INSECURE out',
        apply: inService('mail', '      MP_SMTP_AUTH_ALLOW_INSECURE: "1"\n', ''),
      },
      {
        change: 'publishes its SMTP port as well',
        apply: inService('mail', '    ports:\n', '    ports:\n      - "127.0.0.1:8426:1025"\n'),
      },
      {
        change: 'leaves its core-file limit out',
        apply: inService('mail', `    ulimits:\n      core:\n${coreFileLimit}`, ''),
      },
      {
        change: 'leaves its log limits out',
        apply: inService(
          'mail',
          '    logging:\n      driver: json-file\n      options:\n        max-size: 10m\n        max-file: "3"\n',
          '',
        ),
      },
      { change: 'adds it a capability', apply: addTo('mail', 'cap_add: [NET_RAW]') },
      {
        change: 'leaves its no-new-privileges out',
        apply: inService('mail', '    security_opt: ["no-new-privileges:true"]\n', ''),
      },
    ],
  },
  {
    rule: 'starts the server and cli once the mail viewer is healthy',
    holds: (configuration) => {
      expect(
        ['server', 'cli'].map((name) => service(configuration, name).depends_on?.mail),
      ).toEqual([
        { condition: 'service_healthy', required: true },
        { condition: 'service_healthy', required: true },
      ]);
    },
    breaks: [
      {
        change: 'starts the server without it',
        apply: inService('server', waitsForTheMailViewer, ''),
      },
      {
        change: 'starts cli once it has started',
        apply: inService('cli', 'condition: service_healthy', 'condition: service_started'),
      },
    ],
  },
  {
    rule: 'differs from compose.yaml alone, with the same local.env, in nothing else',
    needsBase: true,
    holds: (configuration, { base }) => {
      if (base === undefined) {
        throw new Error('this rule compares with compose.yaml alone, which was not resolved');
      }
      const { mail: _, ...services } = configuration.services;
      const undone = Object.fromEntries(
        Object.entries(services).map(([name, found]) => {
          const original = base.services[name];
          if (name === 'proxy') {
            return [name, { ...found, ports: original?.ports }];
          }
          if (name === 'server' || name === 'cli') {
            const { mail: __, ...dependsOn } = found.depends_on ?? {};
            const environment = { ...found.environment, APP_ENV: original?.environment?.APP_ENV };
            return [name, { ...found, environment, depends_on: dependsOn }];
          }
          return [name, found];
        }),
      );
      expect({ ...configuration, services: undone }).toEqual(base);
    },
    breaks: [
      {
        change: 'sets SMTP_SECURE for the server',
        apply: inService(
          'server',
          '      APP_ENV: development\n',
          '      APP_ENV: development\n      SMTP_SECURE: "true"\n',
        ),
      },
      {
        change: 'publishes the server on 127.0.0.1:8300',
        apply: inService(
          'server',
          '    environment:\n',
          '    ports: ["127.0.0.1:8300:3000"]\n    environment:\n',
        ),
      },
      {
        change: 'restarts db always',
        apply: inFile('\nservices:\n', '\nservices:\n  db:\n    restart: always\n'),
      },
      {
        change: 'gives cli the server’s key',
        apply: inService(
          'cli',
          '    depends_on:\n',
          '    secrets: [second_step_key]\n    depends_on:\n',
        ),
      },
      {
        change: 'adds a service of its own',
        apply: inFile('\nservices:\n', '\nservices:\n  extra:\n    image: busybox:1\n'),
      },
    ],
  },
];

describe('the local Compose configuration: compose.yaml and compose.local.yaml with local.env', () => {
  let value: (name: string) => string;
  let local: { configuration: Configuration; context: LocalContext };
  let unchanged: { configuration: Configuration; context: LocalContext };

  /**
   * The configuration of copies of the two files, compose.local.yaml changed by `apply`, with
   * compose.yaml's alone from the same folder in its context when `needsBase`.
   */
  async function brokenCopy(
    apply: (yaml: string) => string,
    needsBase = false,
  ): Promise<{ configuration: Configuration; context: LocalContext }> {
    const root = await folder();
    const base = needsBase
      ? await configurationOfCopies(root, [composeFile], localEnvironment)
      : undefined;
    const configuration = await configurationOfCopies(
      root,
      [composeFile, localOverride],
      localEnvironment,
      { 'compose.local.yaml': apply },
    );
    return { configuration, context: { root, value, base } };
  }

  beforeAll(async () => {
    const settings = settingsOf(await text(localEnvironment));
    value = (name) => settings.get(name) ?? '';
    local = {
      configuration: await composeConfig([composeFile, localOverride], localEnvironment),
      context: {
        root: repositoryRoot,
        value,
        base: await composeConfig(composeFile, localEnvironment),
      },
    };
    unchanged = await brokenCopy((yaml) => yaml, true);
  });

  it('is accepted by Compose', async () => {
    await expect(
      composeConfig([composeFile, localOverride], localEnvironment),
    ).resolves.toHaveProperty('services.mail');
  });

  it('is what Compose reads in deploy/ with no file named, local.env copied to .env naming both by COMPOSE_FILE', async () => {
    const root = await folder();
    const named = await configurationOfCopies(root, [composeFile, localOverride], localEnvironment);
    await copyFile(localEnvironment, join(root, 'deploy', '.env'));

    const read = await run('docker', ['compose', '--profile', '*', 'config', '--format', 'json'], {
      cwd: join(root, 'deploy'),
      env: { PATH: process.env.PATH ?? '' },
    });

    expect(read.code).toBe(0);
    expect(JSON.parse(read.stdout)).toEqual(named);
  });

  it('local.env sends the mail to the mail viewer’s service on its SMTP port without TLS, gives the app the proxy’s address, and keeps the secrets and backups in folders git ignores', async () => {
    const mailViewers = Object.entries(local.configuration.services)
      .filter(([, found]) => found.image?.startsWith('axllent/mailpit:'))
      .map(([name]) => name);
    const ignored = async (folderName: string) =>
      (
        await run(
          'git',
          ['check-ignore', '--quiet', '--no-index', '--', `deploy/${folderName}/a-file`],
          { cwd: repositoryRoot, env: { PATH: process.env.PATH ?? '' } },
        )
      ).code;

    expect(mailViewers).toEqual([value('SMTP_HOST')]);
    // Mailpit's SMTP port, as its `--help` gives it.
    expect(value('SMTP_PORT')).toBe('1025');
    expect(value('SMTP_SECURE')).toBe('false');
    expect(value('SITE_ADDRESS')).toBe(value('PUBLIC_BASE_URL'));
    expect(value('SITE_ADDRESS').endsWith(`:${value('PROXY_PORT')}`)).toBe(true);
    expect(await ignored(value('SECRETS_DIR'))).toBe(0);
    expect(await ignored(value('BACKUP_DIR_HOST'))).toBe(0);
  });

  it.each(localRules)(
    '$rule (the files, and an unchanged copy as the breaks make them)',
    ({ holds }) => {
      holds(local.configuration, local.context);
      holds(unchanged.configuration, unchanged.context);
    },
  );

  it.each(
    localRules.flatMap(({ rule, holds, breaks, needsBase }) =>
      breaks.map(({ change, apply }) => ({ rule, change, holds, apply, needsBase })),
    ),
  )('fails "$rule" on a copy that $change', async ({ holds, apply, needsBase }) => {
    const { configuration, context } = await brokenCopy(apply, needsBase === true);
    let failure: unknown;
    try {
      holds(configuration, context);
    } catch (error) {
      failure = error;
    }

    expect((failure as Error | undefined)?.name).toBe('AssertionError');
  });
});

describe('compose.local.yaml and local.env as text', () => {
  it(`compose.local.yaml interpolates every value in the form \${NAME:?} and no other`, async () => {
    expect(interpolationsNotRequired(await text(localOverride))).toEqual([]);
  });

  it('local.env names COMPOSE_FILE first, then exactly the variables the two files interpolate', async () => {
    const names = [...settingsOf(await text(localEnvironment)).keys()];
    const interpolated = new Set([
      ...interpolatedNames(await text(composeFile)),
      ...interpolatedNames(await text(localOverride)),
    ]);

    expect(names[0]).toBe('COMPOSE_FILE');
    expect(names.slice(1).sort()).toEqual([...interpolated].sort());
  });

  it('local.env says in the comment line above SECOND_STEP_KEY_ID that it names the second-step key', async () => {
    const lines = (await text(localEnvironment)).split('\n');
    const above = lines[lines.findIndex((line) => line.startsWith('SECOND_STEP_KEY_ID=')) - 1];

    expect(above).toMatch(/^# .*second-step key/);
  });

  it('local.env gives the server the memory production.env.example gives, so the local stack runs under it', async () => {
    const local = settingsOf(await text(localEnvironment));
    const production = settingsOf(await text(productionExample));

    expect(local.get('SERVER_MEMORY_LIMIT')).toBe(production.get('SERVER_MEMORY_LIMIT'));
  });

  /**
   * The least memory the server may be given: the container's peak while the converter tone-mapped
   * 60 seconds of 4K30 10-bit HLG HEVC — 403 MiB in the image under the server's limits, Node
   * included; 4K60 peaked lower (docs/references/ffmpeg.md) — and room besides for the server's own
   * memory, its routes, pool and connections, which was not measured: 365 MiB more.
   */
  const memoryFloorMiB = 768;

  it.each([
    { file: 'production.env.example', path: productionExample },
    { file: 'local.env', path: localEnvironment },
  ])(
    `$file gives the server a memory Compose reads as a size, at least ${memoryFloorMiB} MiB: a 60-second 4K HDR conversion’s measured peak of 403 MiB, Node included, and room for the server’s own memory, not measured`,
    async ({ path }) => {
      const memory = settingsOf(await text(path)).get('SERVER_MEMORY_LIMIT') ?? '';

      expect(Number(bytesOf(memory))).toBeGreaterThanOrEqual(memoryFloorMiB * 1024 ** 2);
    },
  );

  it('local.env names no secret', async () => {
    const names = [...settingsOf(await text(localEnvironment)).keys()];

    expect(names.filter((name) => /(PASSWORD|_KEY)$/.test(name))).toEqual([]);
  });
});

describe('the local stack’s commands', () => {
  it('pnpm stack:init runs deploy/scripts/stack-init.sh, and pnpm stack:up starts the stack in deploy/ and waits for it', () => {
    expect(rootPackage.scripts['stack:init']).toBe('deploy/scripts/stack-init.sh');
    expect(rootPackage.scripts['stack:up']).toBe(
      'cd deploy && docker compose up -d --build --wait',
    );
  });

  it.each([
    'deploy/secrets.local/postgres_password',
    'deploy/backups.local/herstelcoach-20261215T030000Z.dump',
    'deploy/secrets.host/postgres_password',
    'deploy/backups.old/herstelcoach-20261215T030000Z.dump',
    'deploy/.env',
  ])('git ignores %s', async (path) => {
    const checked = await run('git', ['check-ignore', '--quiet', '--no-index', '--', path], {
      cwd: repositoryRoot,
      env: { PATH: process.env.PATH ?? '' },
    });

    expect(checked.code).toBe(0);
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

  /** The script runs one psql on one quoted heredoc, holding exactly these lines. */
  function expectPsql(script: string, options: string): void {
    expect(script.split('\n').filter((line) => /^\s*psql /.test(line))).toEqual([
      `psql -v ON_ERROR_STOP=1 --no-psqlrc --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'`,
    ]);
    expect(heredocs(script)).toEqual([
      {
        delimiter: "'SQL'",
        lines: [
          'set log_min_error_statement = panic;',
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
  }

  it('runs one psql, stopping at the first error, on one quoted heredoc: the log setting, the passwords read by \\set from the secret files, the roles with exactly the options of roleOptions in local-databases.ts, the database owned by the owner role, and database-rights.sql with both role names', async () => {
    expectPsql(await text(initScript), await localRoleOptions());
  });

  it('fails that check when a role’s options differ from roleOptions', async () => {
    const options = await localRoleOptions();
    const changed = (await text(initScript)).replace('nobypassrls', 'bypassrls');

    expect(() => expectPsql(changed, options)).toThrow();
  });

  it('reads no password in the shell: outside the heredoc no cat and no command substitution', async () => {
    const script = await text(initScript);
    const inside = new Set(heredocs(script).flatMap(({ lines }) => lines));
    const shell = script.split('\n').filter((line) => !inside.has(line) && !line.startsWith('#'));

    expect(shell.filter((line) => /`|\$\(|\bcat\b/.test(line))).toEqual([]);
  });

  it('is a sh script that sets -eu before anything else it does', async () => {
    const lines = (await text(initScript)).split('\n').filter((line) => !line.startsWith('#'));

    expect((await text(initScript)).split('\n')[0]).toBe('#!/bin/sh');
    expect(lines.find((line) => line !== '')).toBe('set -eu');
  });

  describe('run as a copy that reads its secrets from a temporary folder, with a stand-in psql', () => {
    let folder: string;
    let secrets: string;

    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'herstelcoach-init-'));
      secrets = join(folder, 'secrets');
      await mkdir(secrets);
      await mkdir(join(folder, 'bin'));
      // No source — implementation-derived: it records only that psql was started, and what it was fed.
      await writeFile(join(folder, 'bin', 'psql'), `#!/bin/sh\ncat > "${folder}/psql.input"\n`);
      await chmod(join(folder, 'bin', 'psql'), 0o755);
      await writeFile(
        join(folder, 'init.sh'),
        (await text(initScript)).replaceAll('/run/secrets', secrets),
      );
      await writeFile(join(secrets, 'owner_db_password'), 'the-owner-password');
      await writeFile(join(secrets, 'app_db_password'), 'the-app-password');
    });

    afterEach(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    function runInit(): Promise<Run> {
      return run('sh', [join(folder, 'init.sh')], {
        cwd: folder,
        env: {
          PATH: `${join(folder, 'bin')}:${process.env.PATH ?? ''}`,
          POSTGRES_USER: 'postgres',
          POSTGRES_DB: 'postgres',
        },
      });
    }

    async function psqlStarted(): Promise<boolean> {
      return (await readdir(folder)).includes('psql.input');
    }

    it('starts psql when both password files hold a password', async () => {
      const ran = await runInit();

      expect(ran.code).toBe(0);
      expect(await psqlStarted()).toBe(true);
    });

    it.each([
      {
        what: 'the owner role’s file is missing',
        name: 'owner_db_password',
        make: (file: string) => rm(file),
      },
      {
        what: 'the owner role’s file holds only white space',
        name: 'owner_db_password',
        make: (file: string) => writeFile(file, ' \t\r\n\n'),
      },
      {
        what: 'the owner role’s file cannot be read as a file, being a folder',
        name: 'owner_db_password',
        make: async (file: string) => {
          await rm(file);
          await mkdir(file);
        },
      },
      {
        what: 'the application role’s file is empty',
        name: 'app_db_password',
        make: (file: string) => writeFile(file, ''),
      },
    ])('exits 1 naming the file, and starts no psql, when $what', async ({ name, make }) => {
      await make(join(secrets, name));

      const ran = await runInit();

      expect(ran.code).toBe(1);
      expect(ran.stderr).toContain(
        `${join(secrets, name)} is missing, cannot be read or holds only white space`,
      );
      expect(await psqlStarted()).toBe(false);
    });
  });
});

const secretsScript = join(import.meta.dirname, 'scripts', 'generate-secrets.sh');
const stackInitScript = join(import.meta.dirname, 'scripts', 'stack-init.sh');
const secretNames = [
  'address_hash_key',
  'app_db_password',
  'owner_db_password',
  'postgres_password',
  'second_step_key',
  'smtp_password',
];

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

/** Each secret file in `secrets` by its name, with what it holds. */
async function secretsIn(secrets: string): Promise<Record<string, string>> {
  const names = (await readdir(secrets)).sort();
  return Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await text(join(secrets, name))])),
  );
}

/** Each file in `at` by its name, with what it holds, its mode and its modification time. */
async function snapshot(
  at: string,
): Promise<Record<string, { content: string; mode: number; modified: number }>> {
  const names = (await readdir(at)).sort();
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        const found = await stat(join(at, name));
        return [
          name,
          {
            content: await text(join(at, name)),
            mode: found.mode & 0o777,
            modified: found.mtimeMs,
          },
        ];
      }),
    ),
  );
}

/** A new folder holding a link to each of `names`, as found on the test's PATH, and nothing else. */
async function toolsFolder(names: readonly string[]): Promise<string> {
  const made = await folder();
  for (const name of names) {
    const found = (process.env.PATH ?? '')
      .split(':')
      .map((entry) => join(entry, name))
      .find((path) => existsSync(path));
    if (found === undefined) {
      throw new Error(`${name} is not on PATH`);
    }
    await symlink(found, join(made, name));
  }
  return made;
}

/**
 * Runs `command` under a terminal that `script` (util-linux) makes, in `cwd`, and types `typed` once
 * the terminal shows `prompt`. Resolves with the exit status and all the terminal showed.
 */
function underTerminal(
  command: string,
  cwd: string,
  prompt: string,
  typed: string,
): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('script', ['-qec', command, '/dev/null'], {
      cwd,
      env: { PATH: process.env.PATH ?? '', TERM: 'dumb' },
    });
    let output = '';
    let answered = false;
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (!answered && output.includes(prompt)) {
        answered = true;
        child.stdin.end(typed);
      }
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'ENOENT'
          ? new Error(
              'This test needs script, from util-linux, on PATH: it gives the secrets script a terminal.',
            )
          : error,
      );
    });
    child.on('close', (code) => {
      resolve({ code: code ?? -1, output });
    });
  });
}

describe('generate-secrets.sh', () => {
  let root: string;
  let secrets: string;
  let tools: string;
  let record: string;

  beforeEach(async () => {
    root = await folder();
    secrets = join(root, 'secrets');
    const aside = await folder();
    tools = join(aside, 'tools');
    record = join(aside, 'record');
    await mkdir(tools);
    await mkdir(record);
  });

  function generate(args: readonly string[], input?: string, path = process.env.PATH ?? '') {
    return run(secretsScript, args, { cwd: root, env: { PATH: path }, input });
  }

  /** PATH with the stand-ins of the tools folder first. */
  function withStandIns(): string {
    return `${tools}:${process.env.PATH ?? ''}`;
  }

  /**
   * A stand-in for `name` in the tools folder (no source — implementation-derived): it runs
   * `before`, then hands on to the real `name`, the tools folder being the first on PATH.
   */
  async function standIn(name: string, before: string): Promise<void> {
    await writeFile(
      join(tools, name),
      `#!/bin/sh\n${before}\nPATH=\${PATH#*:}\nexec ${name} "$@"\n`,
    );
    await chmod(join(tools, name), 0o755);
  }

  /** The lines the stand-ins appended to `name` in the record folder; none when there are none. */
  async function recorded(name: string): Promise<string[]> {
    const path = join(record, name);
    return existsSync(path) ? (await text(path)).split('\n').filter((line) => line !== '') : [];
  }

  /** What is in the temporary folder: each folder by its name, with its mode and its entries. */
  async function left(): Promise<Record<string, { mode: number; holds: string[] }>> {
    const names = await readdir(root);
    return Object.fromEntries(
      await Promise.all(
        names.map(async (name) => [
          name,
          { mode: await modeOf(join(root, name)), holds: await readdir(join(root, name)) },
        ]),
      ),
    );
  }

  /** The six files hold what they must, with no trailing newline, each of mode 0444, in a folder of mode 0700. */
  async function expectTheSix(): Promise<Record<string, string>> {
    const written = await secretsIn(secrets);
    expect(Object.keys(written)).toEqual(secretNames);
    expect(await modeOf(secrets)).toBe(0o700);
    for (const name of secretNames) {
      expect(await modeOf(join(secrets, name)), name).toBe(0o444);
    }
    for (const name of ['app_db_password', 'owner_db_password', 'postgres_password']) {
      expect(written[name], name).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const name of ['address_hash_key', 'second_step_key']) {
      expect(written[name], name).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(written[name] ?? '', 'base64')).toHaveLength(32);
    }
    expect(new Set(Object.values(written)).size).toBe(6);
    return written;
  }

  it('with --local, makes the folder with mode 0700 and writes the six: the passwords 64 hexadecimal characters, the keys 32 bytes in base64, a random mail password, each of mode 0444 with no trailing newline', async () => {
    const result = await generate(['--local', secrets]);

    expect(result.code).toBe(0);
    const written = await expectTheSix();
    expect(written.smtp_password).toMatch(/^[0-9a-f]{64}$/);
  });

  it('prints the name of each file it wrote, and no value', async () => {
    const result = await generate(['--local', secrets]);
    const printed = result.stdout + result.stderr;

    for (const [name, value] of Object.entries(await secretsIn(secrets))) {
      expect(printed).toContain(name);
      expect(printed).not.toContain(value);
    }
  });

  it.each([
    { mode: 0o700, shown: '0700' },
    { mode: 0o755, shown: '0755' },
  ])(
    'refuses a second run into the same folder, left with mode $shown, and changes no file and not the folder’s mode',
    async ({ mode }) => {
      await generate(['--local', secrets]);
      await chmod(secrets, mode);
      const before = await snapshot(secrets);

      const second = await generate(['--local', secrets]);

      expect(second.code).toBe(1);
      expect(second.stderr).toContain('already holds secrets');
      expect(await snapshot(secrets)).toEqual(before);
      expect(await modeOf(secrets)).toBe(mode);
    },
  );

  it.each([
    { mode: 0o755, shown: '0755' },
    { mode: 0o700, shown: '0700' },
  ])(
    'takes an existing empty folder of mode $shown, and leaves it with mode 0700 and the six',
    async ({ mode }) => {
      await mkdir(secrets);
      await chmod(secrets, mode);

      const result = await generate(['--local', secrets]);

      expect(result.code).toBe(0);
      await expectTheSix();
    },
  );

  it.each([
    { given: 'an existing empty folder of mode 0755', exists: true },
    { given: 'no folder', exists: false },
  ])(
    'given $given, closes the folder to others before the first file — chmod 0700 while it is empty, or mkdir -m 0700 — and calls no other chmod or mkdir',
    async ({ exists }) => {
      if (exists) {
        await mkdir(secrets);
        await chmod(secrets, 0o755);
      }
      for (const name of ['chmod', 'mkdir']) {
        await standIn(
          name,
          `printf '%s|%s\\n' "$*" "$(ls -A -- '${secrets}' 2>/dev/null | tr '\\n' ' ')" >> '${join(record, name)}'`,
        );
      }

      const result = await generate(['--local', secrets], undefined, withStandIns());

      expect(result.code).toBe(0);
      await expectTheSix();
      expect({ chmod: await recorded('chmod'), mkdir: await recorded('mkdir') }).toEqual(
        exists
          ? { chmod: [`0700 -- ${secrets}|`], mkdir: [] }
          : { chmod: [], mkdir: [`-m 0700 -- ${secrets}|`] },
      );
    },
  );

  it('refuses a symbolic link to a folder, writes nothing through it, and leaves the folder’s mode', async () => {
    const target = join(await folder(), 'target');
    await mkdir(target);
    await chmod(target, 0o755);
    await symlink(target, secrets);

    const result = await generate(['--local', secrets]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('is not a folder');
    expect((await lstat(secrets)).isSymbolicLink()).toBe(true);
    expect(await readdir(target)).toEqual([]);
    expect(await modeOf(target)).toBe(0o755);
  });

  it('refuses a dangling symbolic link, and makes nothing where it points', async () => {
    const target = join(await folder(), 'missing');
    await symlink(target, secrets);

    const result = await generate(['--local', secrets]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('is not a folder');
    expect(existsSync(target)).toBe(false);
  });

  it('refuses a folder in which one of the six names is a symbolic link, and writes nothing through it', async () => {
    const elsewhere = join(await folder(), 'elsewhere');
    await mkdir(secrets);
    await symlink(elsewhere, join(secrets, 'smtp_password'));

    const result = await generate(['--local', secrets]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('already holds secrets');
    expect(await readdir(secrets)).toEqual(['smtp_password']);
    expect(existsSync(elsewhere)).toBe(false);
  });

  it('refuses an existing folder that the caller does not own, and leaves it as it was', async () => {
    await mkdir(secrets);
    await chmod(secrets, 0o755);
    // No source — implementation-derived: a stand-in id that gives another user's number.
    await writeFile(join(tools, 'id'), '#!/bin/sh\necho 4242\n');
    await chmod(join(tools, 'id'), 0o755);

    const result = await generate(['--local', secrets], undefined, withStandIns());

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('belongs to another user');
    expect(await left()).toEqual({ secrets: { mode: 0o755, holds: [] } });
  });

  it.each(
    [
      { failure: 'fails', does: 'exit 1' },
      { failure: 'prints nothing', does: 'exit 0' },
    ]
      // The third of the six values, and the last: no value is made after the folder.
      .flatMap((openssl) => [
        { ...openssl, at: 3 },
        { ...openssl, at: 6 },
      ])
      .flatMap((openssl) => [
        { ...openssl, given: 'no folder', exists: false },
        { ...openssl, given: 'an existing empty folder of mode 0755', exists: true },
      ]),
  )(
    'given $given and an openssl that $failure on call $at of six, fails, prints no value, and leaves no file and no folder it made',
    async ({ does, at, exists }) => {
      if (exists) {
        await mkdir(secrets);
        await chmod(secrets, 0o755);
      }
      const calls = join(record, 'calls');
      // No source — implementation-derived: it counts its calls, and records each value it hands on.
      await writeFile(
        join(tools, 'openssl'),
        `#!/bin/sh
count=$(( $(cat '${calls}' 2>/dev/null || echo 0) + 1 ))
echo "$count" > '${calls}'
if [ "$count" -eq ${at} ]; then ${does}; fi
value=$(PATH=\${PATH#*:}; openssl "$@") || exit
printf '%s\\n' "$value" >> '${join(record, 'values')}'
printf '%s\\n' "$value"
`,
      );
      await chmod(join(tools, 'openssl'), 0o755);

      const result = await generate(['--local', secrets], undefined, withStandIns());
      const values = await recorded('values');

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('openssl');
      expect(result.stdout).toBe('');
      expect(values).toHaveLength(at - 1);
      for (const value of values) {
        expect(result.stderr).not.toContain(value);
      }
      expect(await left()).toEqual(exists ? { secrets: { mode: 0o755, holds: [] } } : {});
    },
  );

  it.each([
    { given: 'no folder', exists: false },
    { given: 'an existing empty folder of mode 0755', exists: true },
  ])(
    'given $given and no openssl on PATH, refuses naming openssl and leaves no file and no folder it made; with openssl beside the same tools, it writes the six',
    async ({ exists }) => {
      if (exists) {
        await mkdir(secrets);
        await chmod(secrets, 0o755);
      }
      const others = await toolsFolder(['chmod', 'find', 'id', 'ls', 'mkdir']);
      const openssl = await toolsFolder(['openssl']);

      const result = await generate(['--local', secrets], undefined, others);

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('openssl is not on PATH');
      expect(result.stdout).toBe('');
      expect(await left()).toEqual(exists ? { secrets: { mode: 0o755, holds: [] } } : {});

      const control = await generate(['--local', secrets], undefined, `${others}:${openssl}`);

      expect(control.code).toBe(0);
      await expectTheSix();
    },
  );

  it('refuses a path that is a file, and leaves the file as it was', async () => {
    await writeFile(secrets, 'a file');

    const result = await generate(['--local', secrets]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('is not a folder');
    expect(await text(secrets)).toBe('a file');
  });

  it.each([
    { given: 'a hidden file', make: (at: string) => writeFile(join(at, '.hidden'), 'hidden') },
    { given: 'a subfolder', make: (at: string) => mkdir(join(at, 'sub')) },
  ])(
    'refuses a folder holding $given, writes nothing, and leaves the folder’s mode',
    async ({ make }) => {
      await mkdir(secrets);
      await chmod(secrets, 0o755);
      await make(secrets);
      const before = await readdir(secrets);

      const result = await generate(['--local', secrets]);

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('holds other files');
      expect(await readdir(secrets)).toEqual(before);
      expect(await modeOf(secrets)).toBe(0o755);
    },
  );

  it.each([
    { given: 'no folder', args: ['--local'] },
    { given: 'an empty folder name', args: ['--local', ''] },
    { given: 'two folders', args: ['--local', 'one', 'two'] },
  ])('given $given, prints how to call it, exits 2 and writes nothing', async ({ args }) => {
    const result = await generate(args);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('generate-secrets.sh [--local] <folder>');
    expect(await readdir(root)).toEqual([]);
  });

  it.each([
    {
      given: 'quotes, a $, a backslash and spaces inside, and a closing newline',
      input: `pass word 'one' "two" $HOME \\x\n`,
      expected: `pass word 'one' "two" $HOME \\x`,
    },
    {
      given: 'a leading dash, a % and a backslash, and no closing newline',
      input: '-n %s %d \\n-literal',
      expected: '-n %s %d \\n-literal',
    },
  ])(
    'without --local, writes the mail password given on standard input with $given exactly, with no trailing newline, and prints it nowhere',
    async ({ input, expected }) => {
      const result = await generate([secrets], input);

      expect(result.code).toBe(0);
      const written = await expectTheSix();
      expect(written.smtp_password).toBe(expected);
      expect(result.stdout + result.stderr).not.toContain(expected);
    },
  );

  it.each([
    { given: 'an empty line', input: '\n' },
    { given: 'an empty standard input, with no newline', input: '' },
    { given: 'spaces before and after it', input: '  mail-password  ' },
    { given: 'a tab before it', input: '\tmail-password\n' },
    { given: 'a space after it', input: 'mail-password \n' },
    { given: 'blanks alone', input: ' \t \n' },
  ])(
    'without --local, refuses a mail password of $given, naming the rule and not the value, and makes no folder',
    async ({ input }) => {
      const result = await generate([secrets], input);

      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        'the mail password is empty, or begins or ends with a space or a tab',
      );
      expect(result.stdout + result.stderr).not.toContain('mail-password');
      expect(await readdir(root)).toEqual([]);
    },
  );

  it('without --local, on a terminal, asks for the mail password without showing it, writes it exactly, and turns echo back on', async () => {
    const password = 'typed-mail-password';

    const shown = await underTerminal(
      `'${secretsScript}' '${secrets}' && printf 'after:' && stty -a`,
      root,
      'not shown',
      `${password}\n`,
    );

    expect(shown.code).toBe(0);
    expect(await text(join(secrets, 'smtp_password'))).toBe(password);
    expect(shown.output).toContain('not shown');
    expect(shown.output).not.toContain(password);
    expect(shown.output.split('after:')[1]).toMatch(/(?<![-\w])echo(?!\w)/);
  });
});

describe('stack-init.sh, the steps of pnpm stack:init', () => {
  let root: string;
  let deploy: string;

  beforeEach(async () => {
    root = await folder();
    deploy = join(root, 'deploy');
    await mkdir(join(deploy, 'scripts'), { recursive: true });
    for (const script of [stackInitScript, secretsScript]) {
      await copyFile(script, join(deploy, 'scripts', basename(script)));
      await chmod(join(deploy, 'scripts', basename(script)), 0o755);
    }
    await copyFile(localEnvironment, join(deploy, 'local.env'));
  });

  /** Runs the script as pnpm runs the root script: by its path, from the repository's root. */
  function stackInit(): Promise<Run> {
    return run('deploy/scripts/stack-init.sh', [], {
      cwd: root,
      env: { PATH: process.env.PATH ?? '' },
    });
  }

  it('in a new checkout, writes the six secrets into deploy/secrets.local, makes deploy/backups.local with mode 0700, and copies local.env to deploy/.env', async () => {
    const result = await stackInit();

    expect(result.code).toBe(0);
    expect(Object.keys(await secretsIn(join(deploy, 'secrets.local')))).toEqual(secretNames);
    expect(await modeOf(join(deploy, 'secrets.local'))).toBe(0o700);
    expect(await readdir(join(deploy, 'backups.local'))).toEqual([]);
    expect(await modeOf(join(deploy, 'backups.local'))).toBe(0o700);
    expect(await text(join(deploy, '.env'))).toBe(await text(localEnvironment));
  });

  it('leaves an existing deploy/backups.local as it is: its mode and the file in it', async () => {
    await mkdir(join(deploy, 'backups.local'));
    await chmod(join(deploy, 'backups.local'), 0o750);
    await writeFile(
      join(deploy, 'backups.local', 'herstelcoach-20261215T030000Z.dump'),
      'a backup',
    );

    const result = await stackInit();

    expect(result.code).toBe(0);
    expect(await modeOf(join(deploy, 'backups.local'))).toBe(0o750);
    expect(await text(join(deploy, 'backups.local', 'herstelcoach-20261215T030000Z.dump'))).toBe(
      'a backup',
    );
  });

  it('refuses a deploy/backups.local that is a file, before it makes anything', async () => {
    await writeFile(join(deploy, 'backups.local'), 'a file');

    const result = await stackInit();

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('deploy/backups.local is not a folder');
    expect(await text(join(deploy, 'backups.local'))).toBe('a file');
    expect(existsSync(join(deploy, 'secrets.local'))).toBe(false);
    expect(existsSync(join(deploy, '.env'))).toBe(false);
  });

  it('leaves an existing deploy/.env as it is', async () => {
    await writeFile(join(deploy, '.env'), 'PROXY_PORT=8481\n');

    const result = await stackInit();

    expect(result.code).toBe(0);
    expect(await text(join(deploy, '.env'))).toBe('PROXY_PORT=8481\n');
  });

  it('run a second time, says the secrets are there, changes none of them, and exits 0', async () => {
    await stackInit();
    const before = await secretsIn(join(deploy, 'secrets.local'));

    const second = await stackInit();

    expect(second.code).toBe(0);
    expect(second.stdout).toContain('already holds the six secrets');
    expect(await secretsIn(join(deploy, 'secrets.local'))).toEqual(before);
  });

  it.each(secretNames)(
    'stops, making nothing else, when deploy/secrets.local holds %s alone',
    async (name) => {
      await mkdir(join(deploy, 'secrets.local'), { mode: 0o700 });
      await writeFile(join(deploy, 'secrets.local', name), 'an-old-value');

      const result = await stackInit();

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('already holds secrets');
      expect(await secretsIn(join(deploy, 'secrets.local'))).toEqual({ [name]: 'an-old-value' });
      expect(existsSync(join(deploy, 'backups.local'))).toBe(false);
      expect(existsSync(join(deploy, '.env'))).toBe(false);
    },
  );
});

describe('the scripts in deploy/', () => {
  it.each([
    'deploy/scripts/run.sh',
    'deploy/scripts/backup.sh',
    'deploy/scripts/restore.sh',
    'deploy/db/init/10-roles-and-database.sh',
    'deploy/scripts/generate-secrets.sh',
    'deploy/scripts/stack-init.sh',
  ])('%s is executable in git', async (path) => {
    const listed = await run('git', ['ls-files', '-s', '--', path], {
      cwd: repositoryRoot,
      env: { PATH: process.env.PATH ?? '' },
    });

    expect(listed.code).toBe(0);
    expect(listed.stdout.split(' ')[0]).toBe('100755');
  });
});
