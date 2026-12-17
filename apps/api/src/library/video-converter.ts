import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, isAbsolute } from 'node:path';
import { allowedCodecs, type Probe } from './videos.rules.ts';

/** How long a program has to answer its version, by default, before it is killed. */
const versionLimitMs = 10_000;
/** How long a probe of a file and its conversion may run, by default, before they are killed. */
export const defaultLimits = { probeMs: 30_000, conversionMs: 10 * 60_000 } as const;

/**
 * The most a program may print where its output is read: far more than ffprobe prints for the 8
 * streams the rules accept. A program that prints more is killed and its output let go.
 */
const maxOutputBytes = 1024 * 1024;

/**
 * The program `probe` and `convert` start their program through, by its absolute path since the
 * environment is empty: it lowers the priority before the program starts, so that every thread
 * the program makes has the lower priority from the start.
 */
export const nicePath = '/usr/bin/nice';
const loweredBy = '10';
// What nice exits with when it could not run the program: nice itself failed, the program was
// found but could not be run, or it was not found. ffmpeg and ffprobe end with 1 or a status
// from 128 to 255.
const niceCouldNotStart: readonly number[] = [125, 126, 127];

/** The decoders both programs may open: those of the codecs the rules allow, and no other. */
export const codecWhitelist = [...allowedCodecs.video, ...allowedCodecs.sound].join(',');

/**
 * The signals a program gets when it crashes on what it reads — a bad memory access, a failed
 * check, a bad instruction or arithmetic — which a crafted or damaged file causes: the file's
 * fault, so a run they end is a refusal of the file, never a fault of the server.
 */
export const crashSignals = ['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGFPE', 'SIGILL'] as const;
export type CrashSignal = (typeof crashSignals)[number];

/** Whether `signal`, as Node names the signal that ended a program, is a crash. */
function isCrash(signal: NodeJS.Signals): signal is CrashSignal {
  return (crashSignals as readonly string[]).includes(signal);
}

/**
 * Why a run gave no answer: the program could not be started, it ran past its limit, it was
 * cancelled, a signal the converter did not send and that is not a crash ended it — as the kernel
 * ends a program that runs out of memory — or its output, where that is read, broke off with an
 * error.
 */
export type RunFailure = 'not_started' | 'timed_out' | 'cancelled' | 'killed' | 'output_failed';

/** A program to start: its absolute path and its arguments. */
export type Command = { readonly path: string; readonly args: readonly string[] };

/**
 * How a run ended: the program ended by itself — with its status, or `null` when it crashed,
 * `crashedBy` naming the signal, or printed more than may be read and was killed for it — with
 * what it printed where that is read; or it failed.
 */
type Run =
  | {
      readonly kind: 'ended';
      readonly status: number | null;
      readonly output: string;
      readonly crashedBy?: CrashSignal;
    }
  | { readonly kind: 'failed'; readonly reason: RunFailure };

type RunOptions = {
  readonly limitMs: number;
  readonly readOutput: boolean;
  readonly cwd?: string;
  readonly signal?: AbortSignal;
};

/**
 * Kills the process group `pid` leads: the program and every process it started. A group that
 * has already ended is let be.
 */
function killGroup(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group has ended already.
  }
}

/**
 * Starts a program and waits for its end; what every start of a program in the server shares: the
 * program by its absolute path, an argument array, no shell, an empty environment, its input on
 * `/dev/null`, and a process group of its own, which the processes it starts join. Its output is
 * read only when `readOutput` is set, and its error output never. Past `limitMs`, or when `signal`
 * aborts, the whole group is killed and the run ends at once as `timed_out` or `cancelled`, even
 * when a process the program started still holds its output open. A program that cannot be
 * started ends as `not_started`, output that breaks off as `output_failed`; nothing is thrown.
 */
function run(command: Command, { limitMs, readOutput, cwd, signal }: RunOptions): Promise<Run> {
  return new Promise((resolve) => {
    let child: ChildProcess | undefined;
    let ended = false;
    const stop = (): void => {
      killGroup(child?.pid);
      child?.stdout?.destroy();
    };
    const cancel = (): void => {
      stop();
      end({ kind: 'failed', reason: 'cancelled' });
    };
    // The program leads a group of its own, which would outlive the server: when the server's
    // process ends while the program runs, the group is killed with it. Synchronous, as an exit
    // listener must be.
    const killOnExit = (): void => killGroup(child?.pid);
    const end = (result: Run): void => {
      if (!ended) {
        ended = true;
        clearTimeout(limit);
        signal?.removeEventListener('abort', cancel);
        process.removeListener('exit', killOnExit);
        resolve(result);
      }
    };
    const limit = setTimeout(() => {
      stop();
      end({ kind: 'failed', reason: 'timed_out' });
    }, limitMs);
    if (signal?.aborted) {
      end({ kind: 'failed', reason: 'cancelled' });
      return;
    }
    signal?.addEventListener('abort', cancel, { once: true });

    try {
      child = spawn(command.path, command.args, {
        cwd,
        env: {},
        shell: false,
        // The program leads a process group of its own, so that killing the group reaches every
        // process it started; nice replaces itself with the program and keeps its id.
        detached: true,
        stdio: ['ignore', readOutput ? 'pipe' : 'ignore', 'ignore'],
      });
    } catch {
      end({ kind: 'failed', reason: 'not_started' });
      return;
    }
    process.on('exit', killOnExit);

    const chunks: Buffer[] = [];
    let readBytes = 0;
    child.stdout?.on('data', (chunk: Buffer) => {
      readBytes += chunk.length;
      if (readBytes > maxOutputBytes) {
        stop();
        end({ kind: 'ended', status: null, output: '' });
        return;
      }
      chunks.push(chunk);
    });
    child.stdout?.on('error', () => {
      stop();
      end({ kind: 'failed', reason: 'output_failed' });
    });
    child.on('error', () => {
      stop();
      end({ kind: 'failed', reason: 'not_started' });
    });
    child.on('close', (status, endedBy) => {
      // The converter's own kills end the run before this. A crash is the file's doing; any other
      // signal is not.
      if (status === null && endedBy !== null) {
        end(
          isCrash(endedBy)
            ? { kind: 'ended', status: null, output: '', crashedBy: endedBy }
            : { kind: 'failed', reason: 'killed' },
        );
        return;
      }
      end({ kind: 'ended', status, output: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

/** The program at `path` with `args`, started through nice at a lowered priority. */
function lowered(path: string, args: readonly string[]): Command {
  return { path: nicePath, args: ['-n', loweredBy, path, ...args] };
}

/** A run of a command through nice, nice's failure to start its program read as `not_started`. */
async function runLowered(command: Command, options: RunOptions): Promise<Run> {
  const result = await run(command, options);
  if (result.kind === 'ended' && result.status !== null) {
    if (niceCouldNotStart.includes(result.status)) {
      return { kind: 'failed', reason: 'not_started' };
    }
  }
  return result;
}

/**
 * Whether the program at `path` answers `-version` as `name` does: it ends with status 0 and its
 * answer begins with `<name> version `. Past `limitMs` the answer is false and the program is
 * killed.
 */
export async function answersVersion(
  path: string,
  name: 'ffmpeg' | 'ffprobe',
  limitMs: number = versionLimitMs,
): Promise<boolean> {
  const result = await run({ path, args: ['-version'] }, { limitMs, readOutput: true });
  return (
    result.kind === 'ended' && result.status === 0 && result.output.startsWith(`${name} version `)
  );
}

/** The options both programs read a file with, before it: the three whitelists. */
const whitelists = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov',
  '-codec_whitelist',
  codecWhitelist,
];

const entriesShown = [
  'format=format_name,duration,size,probe_score',
  'stream=index,codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,nb_frames,duration,color_transfer',
  'stream_disposition=attached_pic',
  'stream_side_data=rotation',
].join(':');

/**
 * The reference note's two ffprobe commands for the file at `input`: the format and the streams,
 * then the packets of the first video stream counted. ffprobe has no `-nostdin`; its input is
 * `/dev/null`.
 */
export function probeCommands(ffprobePath: string, input: string): readonly [Command, Command] {
  const common = ['-v', 'error', ...whitelists];
  return [
    lowered(ffprobePath, [...common, '-show_entries', entriesShown, '-of', 'json', input]),
    lowered(ffprobePath, [
      ...common,
      '-select_streams',
      'v:0',
      '-count_packets',
      '-show_entries',
      'stream=nb_read_packets,nb_frames,duration',
      '-of',
      'json',
      input,
    ]),
  ];
}

const scaled =
  "scale=w='if(lt(iw,ih),2*trunc(min(720,iw)/2),-2)':h='if(lt(iw,ih),-2,2*trunc(min(720,ih)/2))'";
const toStandardColours = ',format=yuv420p';
const toneMappedToStandardColours =
  ',zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0' +
  ',zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
const threads = '2';

/**
 * The reference note's conversion of the file at `input` to an MP4 at `output`, its tones mapped
 * to standard colours when `hdr` is set, with 2 threads for decoding, for the filters and for
 * encoding.
 */
export function conversionCommand(
  ffmpegPath: string,
  input: string,
  output: string,
  hdr: boolean,
): Command {
  const filters = scaled + (hdr ? toneMappedToStandardColours : toStandardColours);
  return lowered(ffmpegPath, [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-xerror',
    '-y',
    ...whitelists,
    '-threads',
    threads,
    '-i',
    input,
    '-t',
    '61',
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-vf',
    filters,
    '-fpsmax',
    '30',
    '-filter_threads',
    threads,
    '-c:v',
    'libx264',
    '-threads',
    threads,
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-maxrate',
    '3M',
    '-bufsize',
    '6M',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    output,
  ]);
}

/**
 * What a probe gave: the two documents ffprobe printed — each empty (`{}`) where ffprobe refused
 * the file, ending by itself with a status other than 0 or crashing, or printed no JSON — or a
 * failure. `crashedBy` names the signal ffprobe crashed with, for the caller's log.
 */
export type ProbeOutcome =
  | { readonly kind: 'probed'; readonly probe: Probe; readonly crashedBy?: CrashSignal }
  | { readonly kind: 'failed'; readonly reason: RunFailure };

/**
 * What a conversion gave: its output written, or a failure — `refused` when ffmpeg ended by
 * itself with a status other than 0 or crashed, `crashedBy` then naming the signal.
 */
export type ConversionOutcome =
  | { readonly kind: 'converted' }
  | { readonly kind: 'failed'; readonly reason: 'refused'; readonly crashedBy?: CrashSignal }
  | { readonly kind: 'failed'; readonly reason: RunFailure };

/**
 * What reads and converts an uploaded video. A `signal` that aborts kills the running program and
 * ends the call as `cancelled`.
 */
export type Converter = {
  probe(path: string, options?: { readonly signal?: AbortSignal }): Promise<ProbeOutcome>;
  convert(
    inputPath: string,
    outputPath: string,
    options: { readonly hdr: boolean; readonly signal?: AbortSignal },
  ): Promise<ConversionOutcome>;
};

/** The JSON document a run printed when it ended with status 0; otherwise an empty one. */
function documentOf(status: number | null, output: string): unknown {
  if (status !== 0) {
    return {};
  }
  try {
    return JSON.parse(output);
  } catch {
    return {};
  }
}

/** The folder of the file at `path`, which must be absolute. */
function folderOf(path: string): string {
  if (!isAbsolute(path)) {
    throw new TypeError('The converter takes absolute paths only.');
  }
  return dirname(path);
}

/**
 * The converter on the programs at `ffmpegPath` and `ffprobePath`. Each run starts in its input's
 * folder, at a lowered priority, its output ignored but for ffprobe's documents, and is killed at
 * its limit: `limits.probeMs` for a probe's two commands together, `limits.conversionMs` for a
 * conversion. `convert` writes only into its input's folder.
 */
export function createConverter(
  programs: { readonly ffmpegPath: string; readonly ffprobePath: string },
  limits: { readonly probeMs: number; readonly conversionMs: number } = defaultLimits,
): Converter {
  return {
    async probe(path, { signal } = {}) {
      const cwd = folderOf(path);
      const startedAt = performance.now();
      const documents: unknown[] = [];
      let crashedBy: CrashSignal | undefined;
      for (const command of probeCommands(programs.ffprobePath, path)) {
        const limitMs = limits.probeMs - (performance.now() - startedAt);
        const result = await runLowered(command, { limitMs, readOutput: true, cwd, signal });
        if (result.kind === 'failed') {
          return result;
        }
        documents.push(documentOf(result.status, result.output));
        if (result.status !== 0) {
          crashedBy = result.crashedBy;
          break;
        }
      }
      const [entries, packets = {}] = documents;
      const probe = { entries, packets };
      return crashedBy === undefined
        ? { kind: 'probed', probe }
        : { kind: 'probed', probe, crashedBy };
    },

    async convert(inputPath, outputPath, { hdr, signal }) {
      const cwd = folderOf(inputPath);
      if (folderOf(outputPath) !== cwd) {
        throw new TypeError("The converter writes only into its input's folder.");
      }
      const command = conversionCommand(programs.ffmpegPath, inputPath, outputPath, hdr);
      const result = await runLowered(command, {
        limitMs: limits.conversionMs,
        readOutput: false,
        cwd,
        signal,
      });
      if (result.kind === 'failed') {
        return result;
      }
      if (result.status === 0) {
        return { kind: 'converted' };
      }
      return result.crashedBy === undefined
        ? { kind: 'failed', reason: 'refused' }
        : { kind: 'failed', reason: 'refused', crashedBy: result.crashedBy };
    },
  };
}
