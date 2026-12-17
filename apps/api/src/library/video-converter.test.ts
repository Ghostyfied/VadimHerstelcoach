import type * as ChildProcesses from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { getPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  answersVersion,
  type Command,
  codecWhitelist,
  conversionCommand,
  crashSignals,
  createConverter,
  nicePath,
  probeCommands,
} from './video-converter.ts';

// A stand-in for Node's spawn, imitating a read error on a program's output pipe, which a real
// pipe cannot be made to produce in a test: for a program whose path ends in `outputBreaksOff` it
// makes the output stream fail once the program runs. Every other start passes through untouched.
const { outputBreaksOff } = vi.hoisted(() => ({ outputBreaksOff: 'output-breaks-off' }));
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof ChildProcesses>();
  const spawn = (...args: Parameters<typeof actual.spawn>) => {
    const child = actual.spawn(...args);
    const programArguments = args[1];
    if (
      Array.isArray(programArguments) &&
      programArguments.some((argument: string) => argument.endsWith(outputBreaksOff))
    ) {
      setTimeout(
        () => child.stdout?.emit('error', new Error('The output pipe could not be read.')),
        100,
      );
    }
    return child;
  };
  return { ...actual, spawn };
});

// Programs the tests make to stand where ffmpeg and ffprobe are expected. They run with the empty
// environment the converter gives them, so every program they start is named by its absolute path.
const programs = mkdtempSync(join(tmpdir(), 'video-converter-programs-'));

afterAll(() => {
  rmSync(programs, { recursive: true, force: true });
});

let made = 0;

/** A shell script at a new path in the programs' folder, made executable unless `mode` says not. */
function program(body: string, mode = 0o755): string {
  made += 1;
  const path = join(programs, `program-${made}`);
  writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode });
  return path;
}

/** A new folder holding an empty file named `input`, as the video store gives an upload. */
function uploadFolder(): { folder: string; input: string; output: string } {
  made += 1;
  const folder = join(programs, `upload-${made}`);
  mkdirSync(folder);
  const input = join(folder, 'input');
  writeFileSync(input, '');
  return { folder, input, output: join(folder, 'output.mp4') };
}

// A program that writes, to `report` in the folder it was started in, how it was started: its
// priority, what its input is, the size of its environment, its folder and each argument.
const reporting = [
  '{',
  '  echo "nice=$(/usr/bin/nice)"',
  '  echo "stdin=$(/usr/bin/readlink /proc/$$/fd/0)"',
  '  echo "environment=$(/usr/bin/wc -c < /proc/$$/environ)"',
  '  echo "folder=$(pwd)"',
  '  for argument in "$@"; do echo "argument=$argument"; done',
  '  echo "end"',
  '} >> report',
].join('\n');

/** The report lines a reporting program wrote, one run after another. */
function reportsIn(folder: string): string[][] {
  const text = readFileSync(join(folder, 'report'), 'utf8');
  return text
    .split('end\n')
    .filter((part) => part !== '')
    .map((part) => part.trimEnd().split('\n'));
}

const shortLimits = { probeMs: 2000, conversionMs: 2000 };

describe('answersVersion', () => {
  it('answers false within its limit when a process the program started still holds its output open', async () => {
    // Without exec, the shell starts sleep as a process of its own, which keeps the shell's output
    // open after the shell is killed.
    const path = program('/usr/bin/sleep 5\nexit 0');
    const limitMs = 200;

    const startedAt = performance.now();
    const answered = await answersVersion(path, 'ffmpeg', limitMs);
    const tookMs = performance.now() - startedAt;

    expect(answered).toBe(false);
    expect(tookMs).toBeGreaterThanOrEqual(limitMs - 20);
    expect(tookMs).toBeLessThan(limitMs + 1000);
  });

  it('answers true for a program that answers its version, and false for a missing one', async () => {
    const path = program('echo "ffprobe version 6.1.1-3ubuntu5 Copyright (c) 2007-2023"');

    expect(await answersVersion(path, 'ffprobe')).toBe(true);
    expect(await answersVersion(join(programs, 'missing'), 'ffprobe')).toBe(false);
  });
});

describe('the command lines', () => {
  const input = '/videos/incoming/0b6f0a4e-6c38-4c4b-9e57-2f1f0c1f7d3a/input';
  const output = '/videos/incoming/0b6f0a4e-6c38-4c4b-9e57-2f1f0c1f7d3a/output.mp4';

  /** The arguments the program itself is given, after nice's. */
  function programArguments(command: Command, programPath: string): readonly string[] {
    expect(command.path).toBe('/usr/bin/nice');
    expect(command.args.slice(0, 3)).toEqual(['-n', '10', programPath]);
    return command.args.slice(3);
  }

  /** The value given after `option`, which must appear once. */
  function optionValue(args: readonly string[], option: string): string | undefined {
    expect(args.filter((argument) => argument === option)).toHaveLength(1);
    return args[args.indexOf(option) + 1];
  }

  it('starts nice by its absolute path', () => {
    expect(nicePath).toBe('/usr/bin/nice');
  });

  it('builds the codec whitelist from the codecs the rules allow', () => {
    expect(codecWhitelist).toBe('h264,hevc,aac');
  });

  describe.each([0, 1])('the probe command %i', (which) => {
    const command = probeCommands('/opt/ffprobe', input)[which];

    it('starts ffprobe through nice', () => {
      expect(command).toBeDefined();
      programArguments(command as Command, '/opt/ffprobe');
    });

    it('gives the three whitelists before the input, which comes last', () => {
      const args = programArguments(command as Command, '/opt/ffprobe');
      expect(optionValue(args, '-protocol_whitelist')).toBe('file');
      expect(optionValue(args, '-format_whitelist')).toBe('mov');
      expect(optionValue(args, '-codec_whitelist')).toBe('h264,hevc,aac');
      expect(args.indexOf(input)).toBe(args.length - 1);
      for (const whitelist of ['-protocol_whitelist', '-format_whitelist', '-codec_whitelist']) {
        expect(args.indexOf(whitelist), whitelist).toBeLessThan(args.indexOf(input) - 1);
      }
    });

    it('leaves external data references unfollowed, at their default', () => {
      const args = programArguments(command as Command, '/opt/ffprobe');
      expect(args).not.toContain('-enable_drefs');
      expect(args).not.toContain('-use_absolute_path');
    });

    it('prints JSON and gives no -nostdin, which ffprobe does not know', () => {
      const args = programArguments(command as Command, '/opt/ffprobe');
      expect(optionValue(args, '-of')).toBe('json');
      expect(args).not.toContain('-nostdin');
    });
  });

  it('counts the packets of the first video stream in the second probe command', () => {
    const args = probeCommands('/opt/ffprobe', input)[1].args;

    expect(optionValue(args, '-select_streams')).toBe('v:0');
    expect(args).toContain('-count_packets');
  });

  describe.each([false, true])('the conversion with hdr %s', (hdr) => {
    const args = programArguments(
      conversionCommand('/opt/ffmpeg', input, output, hdr),
      '/opt/ffmpeg',
    );
    const inputAt = args.indexOf('-i');

    it('gives -nostdin and the three whitelists before the input', () => {
      expect(args[0]).toBe('-nostdin');
      expect(optionValue(args, '-protocol_whitelist')).toBe('file');
      expect(optionValue(args, '-format_whitelist')).toBe('mov');
      expect(optionValue(args, '-codec_whitelist')).toBe('h264,hevc,aac');
      for (const whitelist of ['-protocol_whitelist', '-format_whitelist', '-codec_whitelist']) {
        expect(args.indexOf(whitelist), whitelist).toBeLessThan(inputAt);
      }
      expect(args.filter((argument) => argument === '-i')).toHaveLength(1);
      expect(args[inputAt + 1]).toBe(input);
      expect(args.at(-1)).toBe(output);
    });

    it('writes at most 61 seconds, and no metadata, subtitles or data streams', () => {
      expect(optionValue(args, '-t')).toBe('61');
      expect(args.indexOf('-t')).toBeGreaterThan(inputAt);
      // A phone's file carries its location in its metadata.
      expect(optionValue(args, '-map_metadata')).toBe('-1');
      expect(optionValue(args, '-map_chapters')).toBe('-1');
      expect(args).toContain('-sn');
      expect(args).toContain('-dn');
    });

    it('leaves external data references unfollowed, at their default', () => {
      expect(args).not.toContain('-enable_drefs');
      expect(args).not.toContain('-use_absolute_path');
    });

    it('decodes, filters and encodes with 2 threads', () => {
      const threadsAt = args.flatMap((argument, index) => (argument === '-threads' ? [index] : []));
      expect(threadsAt).toHaveLength(2);
      const [decoding = -1, encoding = -1] = threadsAt;
      expect(decoding).toBeLessThan(inputAt);
      expect(encoding).toBeGreaterThan(inputAt);
      expect(args[decoding + 1]).toBe('2');
      expect(args[encoding + 1]).toBe('2');
      expect(optionValue(args, '-filter_threads')).toBe('2');
    });

    it('takes the first video stream and the first sound, if any', () => {
      expect(args.filter((_argument, index) => args[index - 1] === '-map')).toEqual([
        '0:v:0',
        '0:a:0?',
      ]);
    });

    it(hdr ? 'maps the tones to standard colours' : 'does not map the tones', () => {
      const filters = optionValue(args, '-vf') ?? '';
      expect(filters.includes('tonemap=tonemap=hable')).toBe(hdr);
      expect(filters.endsWith(',format=yuv420p')).toBe(true);
    });
  });
});

describe('probe and convert on programs that report how they were started', () => {
  it.each(['probe', 'convert'] as const)(
    '%s starts its program through nice, in the input folder, with an empty environment and its input on /dev/null',
    async (which) => {
      const path = program(`${reporting}\necho '{}'`);
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

      if (which === 'probe') {
        await converter.probe(upload.input);
      } else {
        await converter.convert(upload.input, upload.output, { hdr: false });
      }

      const [first] = reportsIn(upload.folder);
      expect(first?.slice(0, 4)).toEqual([
        `nice=${Math.min(getPriority() + 10, 19)}`,
        'stdin=/dev/null',
        'environment=0',
        `folder=${upload.folder}`,
      ]);
      expect(first).toContain(`argument=${upload.input}`);
    },
  );

  it('runs both probe commands and returns the documents they printed', async () => {
    const path = program(`${reporting}\necho '{"streams":[{"nb_read_packets":"30"}]}'`);
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    const outcome = await converter.probe(upload.input);

    expect(outcome).toEqual({
      kind: 'probed',
      probe: {
        entries: { streams: [{ nb_read_packets: '30' }] },
        packets: { streams: [{ nb_read_packets: '30' }] },
      },
    });
    expect(reportsIn(upload.folder)).toHaveLength(2);
  });

  it('returns empty documents, not a failure, when ffprobe refuses the file, and does not run the second command', async () => {
    // A refusing program that prints a document all the same: the document is not taken.
    const path = program(`${reporting}\necho '{"format":{"format_name":"mov,mp4"}}'\nexit 1`);
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.probe(upload.input)).toEqual({
      kind: 'probed',
      probe: { entries: {}, packets: {} },
    });
    expect(reportsIn(upload.folder)).toHaveLength(1);
  });

  it('returns empty documents for output that is not JSON', async () => {
    const path = program('echo "not a document"');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.probe(upload.input)).toEqual({
      kind: 'probed',
      probe: { entries: {}, packets: {} },
    });
  });

  it('kills a program that prints more than a megabyte and returns empty documents', async () => {
    const path = program('/usr/bin/head -c 2000000 /dev/zero\nexit 0');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.probe(upload.input)).toEqual({
      kind: 'probed',
      probe: { entries: {}, packets: {} },
    });
  });

  it('reports a conversion that ends with a status other than 0 as refused', async () => {
    const path = program('exit 1');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.convert(upload.input, upload.output, { hdr: true })).toEqual({
      kind: 'failed',
      reason: 'refused',
    });
  });

  it('reports a conversion that ends with status 0 as converted', async () => {
    const path = program('exit 0');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.convert(upload.input, upload.output, { hdr: true })).toEqual({
      kind: 'converted',
    });
  });
});

describe('a program that cannot be started', () => {
  it.each([
    ['missing', () => join(programs, 'missing-program')],
    ['not executable', () => program('exit 0', 0o644)],
  ])(
    'is a failure of probe and convert when it is %s, never an exception',
    async (_how, pathOf) => {
      const path = pathOf();
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

      expect(await converter.probe(upload.input)).toEqual({
        kind: 'failed',
        reason: 'not_started',
      });
      expect(await converter.convert(upload.input, upload.output, { hdr: false })).toEqual({
        kind: 'failed',
        reason: 'not_started',
      });
    },
  );

  it('is a failure when the input folder is gone', async () => {
    const path = program('exit 0');
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    expect(await converter.probe(join(programs, 'gone', 'input'))).toEqual({
      kind: 'failed',
      reason: 'not_started',
    });
  });
});

/** Whether a process with this id still runs, or is still to be reaped. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The process id a program wrote to `file` in `folder`, once it has. */
async function pidIn(folder: string, file: string): Promise<number> {
  const path = join(folder, file);
  await expect.poll(() => existsSync(path) && readFileSync(path, 'utf8').endsWith('\n')).toBe(true);
  return Number(readFileSync(path, 'utf8'));
}

describe('a run past its limit', () => {
  it.each(['probe', 'convert'] as const)(
    '%s kills the program at its limit and reports it as a failure',
    async (which) => {
      // The program becomes sleep itself, so its id is the one killed.
      const path = program('echo $$ > pid\nexec /usr/bin/sleep 5');
      const upload = uploadFolder();
      const limitMs = 300;
      const converter = createConverter(
        { ffmpegPath: path, ffprobePath: path },
        { probeMs: limitMs, conversionMs: limitMs },
      );

      const startedAt = performance.now();
      const outcome =
        which === 'probe'
          ? await converter.probe(upload.input)
          : await converter.convert(upload.input, upload.output, { hdr: false });
      const tookMs = performance.now() - startedAt;

      expect(outcome).toEqual({ kind: 'failed', reason: 'timed_out' });
      expect(tookMs).toBeGreaterThanOrEqual(limitMs - 20);
      expect(tookMs).toBeLessThan(limitMs + 1000);
      const pid = Number(readFileSync(join(upload.folder, 'pid'), 'utf8'));
      await expect.poll(() => running(pid), { timeout: 1000 }).toBe(false);
    },
  );

  it('ends at its limit when a process the program started still holds its output open', async () => {
    const path = program('/usr/bin/sleep 5\necho "{}"');
    const upload = uploadFolder();
    const converter = createConverter(
      { ffmpegPath: path, ffprobePath: path },
      { probeMs: 200, conversionMs: 200 },
    );

    const startedAt = performance.now();
    expect(await converter.probe(upload.input)).toEqual({ kind: 'failed', reason: 'timed_out' });
    expect(performance.now() - startedAt).toBeLessThan(1200);
  });

  it('gives both probe commands one limit together', async () => {
    // Each command takes 0.6 seconds: the first ends well within the second, the two together
    // well past it.
    const path = program(`${reporting}\n/usr/bin/sleep 0.6\necho '{}'`);
    const upload = uploadFolder();
    const converter = createConverter(
      { ffmpegPath: path, ffprobePath: path },
      { probeMs: 1000, conversionMs: 1000 },
    );

    expect(await converter.probe(upload.input)).toEqual({ kind: 'failed', reason: 'timed_out' });
    expect(reportsIn(upload.folder)).toHaveLength(2);
  });

  it.each(['probe', 'convert'] as const)(
    '%s kills a process the program started too, which leaves no process behind',
    async (which) => {
      const path = program(
        [
          '/usr/bin/sleep 30 &',
          'echo $! > started',
          'echo $$ > pid',
          'exec /usr/bin/sleep 30',
        ].join('\n'),
      );
      const upload = uploadFolder();
      const converter = createConverter(
        { ffmpegPath: path, ffprobePath: path },
        { probeMs: 500, conversionMs: 500 },
      );

      const outcome =
        which === 'probe'
          ? await converter.probe(upload.input)
          : await converter.convert(upload.input, upload.output, { hdr: false });

      expect(outcome).toEqual({ kind: 'failed', reason: 'timed_out' });
      const started = await pidIn(upload.folder, 'started');
      const pid = await pidIn(upload.folder, 'pid');
      await expect
        .poll(() => [running(pid), running(started)], { timeout: 1000 })
        .toEqual([false, false]);
    },
  );

  it('starts the program, through nice, as the leader of a process group of its own', async () => {
    // The fifth field of /proc/<pid>/stat is the process group.
    const path = program('echo "$$ $(/usr/bin/cut -d " " -f 5 /proc/$$/stat)" > group\necho "{}"');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    await converter.probe(upload.input);

    const [pid, group] = readFileSync(join(upload.folder, 'group'), 'utf8').trim().split(' ');
    expect(group).toBe(pid);
    expect(Number(group)).not.toBe(process.pid);
  });
});

describe('a run that is cancelled', () => {
  it.each(['probe', 'convert'] as const)(
    '%s kills the program when its signal aborts and reports it as cancelled',
    async (which) => {
      const path = program(
        '/usr/bin/sleep 30 &\necho $! > started\necho $$ > pid\nexec /usr/bin/sleep 30',
      );
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);
      const controller = new AbortController();

      const pending =
        which === 'probe'
          ? converter.probe(upload.input, { signal: controller.signal })
          : converter.convert(upload.input, upload.output, {
              hdr: false,
              signal: controller.signal,
            });
      const pid = await pidIn(upload.folder, 'pid');
      const started = await pidIn(upload.folder, 'started');
      const abortedAt = performance.now();
      controller.abort();
      const outcome = await pending;

      expect(outcome).toEqual({ kind: 'failed', reason: 'cancelled' });
      expect(performance.now() - abortedAt).toBeLessThan(2000);
      await expect
        .poll(() => [running(pid), running(started)], { timeout: 1000 })
        .toEqual([false, false]);
    },
  );

  it.each(['probe', 'convert'] as const)(
    '%s starts nothing when its signal has already aborted',
    async (which) => {
      const path = program(reporting);
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);
      const signal = AbortSignal.abort();

      const outcome =
        which === 'probe'
          ? await converter.probe(upload.input, { signal })
          : await converter.convert(upload.input, upload.output, { hdr: false, signal });

      expect(outcome).toEqual({ kind: 'failed', reason: 'cancelled' });
      expect(existsSync(join(upload.folder, 'report'))).toBe(false);
    },
  );
});

describe("a run's exit listener", () => {
  // While a program runs, the run listens for the server's process to end, to kill the program's
  // group with it; the listener goes when the run ends, so runs in one process do not pile them up.
  it('is added while the program runs and removed when the run ends by itself', async () => {
    const path = program('echo $$ > pid\nwhile [ ! -e go ]; do /usr/bin/sleep 0.01; done');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);
    const before = process.listenerCount('exit');

    const pending = converter.convert(upload.input, upload.output, { hdr: false });
    await pidIn(upload.folder, 'pid');
    const during = process.listenerCount('exit');
    writeFileSync(join(upload.folder, 'go'), '');
    const outcome = await pending;

    expect(outcome).toEqual({ kind: 'converted' });
    expect(during).toBe(before + 1);
    expect(process.listenerCount('exit')).toBe(before);
  });

  it('is removed when the run is cancelled', async () => {
    const path = program('echo $$ > pid\nexec /usr/bin/sleep 30');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);
    const controller = new AbortController();
    const before = process.listenerCount('exit');

    const pending = converter.convert(upload.input, upload.output, {
      hdr: false,
      signal: controller.signal,
    });
    await pidIn(upload.folder, 'pid');
    const during = process.listenerCount('exit');
    controller.abort();
    const outcome = await pending;

    expect(outcome).toEqual({ kind: 'failed', reason: 'cancelled' });
    expect(during).toBe(before + 1);
    expect(process.listenerCount('exit')).toBe(before);
  });
});

describe('a program ended by a signal the converter did not send', () => {
  // As the kernel ends a program that runs out of memory: a fault of the server, never a verdict
  // on the file. Neither SIGKILL nor SIGTERM is a crash.
  it.each(['probe', 'convert'] as const)(
    'is a failure of %s, not a refused file',
    async (which) => {
      const path = program('kill -KILL $$');
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

      const outcome =
        which === 'probe'
          ? await converter.probe(upload.input)
          : await converter.convert(upload.input, upload.output, { hdr: false });

      expect(outcome).toEqual({ kind: 'failed', reason: 'killed' });
    },
  );

  it('is a failure when the signal comes while the program runs', async () => {
    const path = program('echo $$ > pid\nexec /usr/bin/sleep 30');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    const pending = converter.convert(upload.input, upload.output, { hdr: false });
    process.kill(await pidIn(upload.folder, 'pid'), 'SIGTERM');

    expect(await pending).toEqual({ kind: 'failed', reason: 'killed' });
  });
});

describe('a program that crashes', () => {
  // A crash is what a decoder gives on a crafted or damaged file: the file's fault, refused as
  // such, with the signal named for the caller's log.
  it('names the crash signals', () => {
    expect(crashSignals).toEqual(['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGFPE', 'SIGILL']);
  });

  it.each(['SEGV', 'ABRT', 'BUS', 'FPE', 'ILL'])(
    'is a refusal of the file by probe when it ends by SIG%s, its documents empty',
    async (name) => {
      const path = program(`${reporting}\nkill -${name} $$`);
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

      expect(await converter.probe(upload.input)).toEqual({
        kind: 'probed',
        probe: { entries: {}, packets: {} },
        crashedBy: `SIG${name}`,
      });
      expect(reportsIn(upload.folder)).toHaveLength(1);
    },
  );

  it.each(['SEGV', 'ABRT', 'BUS', 'FPE', 'ILL'])(
    'is a refused conversion when it ends by SIG%s',
    async (name) => {
      const path = program(`kill -${name} $$`);
      const upload = uploadFolder();
      const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

      expect(await converter.convert(upload.input, upload.output, { hdr: false })).toEqual({
        kind: 'failed',
        reason: 'refused',
        crashedBy: `SIG${name}`,
      });
    },
  );

  it('is a refusal when the crash comes while the program runs', async () => {
    const path = program('echo $$ > pid\nexec /usr/bin/sleep 30');
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: path, ffprobePath: path }, shortLimits);

    const pending = converter.probe(upload.input);
    process.kill(await pidIn(upload.folder, 'pid'), 'SIGSEGV');

    expect(await pending).toEqual({
      kind: 'probed',
      probe: { entries: {}, packets: {} },
      crashedBy: 'SIGSEGV',
    });
  });
});

describe('output that breaks off', () => {
  it('stops the run and reports a failure, never an uncaught error', async () => {
    // The stand-in for spawn at the top of this file makes the program's output fail.
    const path = program(`echo $$ > pid\nexec /usr/bin/sleep 30`);
    const breaking = `${path}-${outputBreaksOff}`;
    writeFileSync(breaking, readFileSync(path), { mode: 0o755 });
    const upload = uploadFolder();
    const converter = createConverter({ ffmpegPath: breaking, ffprobePath: breaking }, shortLimits);

    const startedAt = performance.now();
    const outcome = await converter.probe(upload.input);

    expect(outcome).toEqual({ kind: 'failed', reason: 'output_failed' });
    expect(performance.now() - startedAt).toBeLessThan(1500);
    const pid = await pidIn(upload.folder, 'pid');
    await expect.poll(() => running(pid), { timeout: 1000 }).toBe(false);
  });
});

describe('the paths the converter takes', () => {
  const path = '/opt/never-started';
  const converter = createConverter({ ffmpegPath: path, ffprobePath: path });

  it('refuses a relative input path', async () => {
    await expect(converter.probe('incoming/input')).rejects.toThrow(TypeError);
    await expect(
      converter.convert('incoming/input', '/videos/output.mp4', { hdr: false }),
    ).rejects.toThrow(TypeError);
  });

  it("refuses an output outside the input's folder", async () => {
    await expect(
      converter.convert('/videos/incoming/a/input', '/videos/incoming/b/output.mp4', {
        hdr: false,
      }),
    ).rejects.toThrow("The converter writes only into its input's folder.");
  });
});
