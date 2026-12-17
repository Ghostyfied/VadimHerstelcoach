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

/** Why a run gave no answer: the program could not be started, or it ran past its limit. */
export type RunFailure = 'not_started' | 'timed_out';

/** A program to start: its absolute path and its arguments. */
export type Command = { readonly path: string; readonly args: readonly string[] };

/**
 * How a run ended: the program ended by itself — with its status, or `null` when a signal ended
 * it or it printed more than may be read — with what it printed where that is read; or it failed.
 */
type Run =
  | { readonly kind: 'ended'; readonly status: number | null; readonly output: string }
  | { readonly kind: 'failed'; readonly reason: RunFailure };

type RunOptions = {
  readonly limitMs: number;
  readonly readOutput: boolean;
  readonly cwd?: string;
};

/**
 * Starts a program and waits for its end; what every start of a program in the server shares: the
 * program by its absolute path, an argument array, no shell, an empty environment, and its input
 * on `/dev/null`. Its output is read only when `readOutput` is set, and its error output never.
 * Past `limitMs` the program is killed and the run ends as `timed_out` at once, even when a
 * process the program started still holds its output open. A program that cannot be started ends
 * as `not_started`; nothing is thrown.
 */
function run(command: Command, { limitMs, readOutput, cwd }: RunOptions): Promise<Run> {
  return new Promise((resolve) => {
    let child: ChildProcess | undefined;
    let ended = false;
    const end = (result: Run): void => {
      if (!ended) {
        ended = true;
        clearTimeout(limit);
        resolve(result);
      }
    };
    const stop = (): void => {
      child?.kill('SIGKILL');
      child?.stdout?.destroy();
    };
    const limit = setTimeout(() => {
      stop();
      end({ kind: 'failed', reason: 'timed_out' });
    }, limitMs);

    try {
      child = spawn(command.path, command.args, {
        cwd,
        env: {},
        shell: false,
        stdio: ['ignore', readOutput ? 'pipe' : 'ignore', 'ignore'],
      });
    } catch {
      end({ kind: 'failed', reason: 'not_started' });
      return;
    }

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
    child.on('error', () => {
      stop();
      end({ kind: 'failed', reason: 'not_started' });
    });
    child.on('close', (status) => {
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
 * the file, ending by itself with a status other than 0, or printed no JSON — or a failure.
 */
export type ProbeOutcome =
  | { readonly kind: 'probed'; readonly probe: Probe }
  | { readonly kind: 'failed'; readonly reason: RunFailure };

/**
 * What a conversion gave: its output written, or a failure — `refused` when ffmpeg ended by
 * itself with a status other than 0.
 */
export type ConversionOutcome =
  | { readonly kind: 'converted' }
  | { readonly kind: 'failed'; readonly reason: RunFailure | 'refused' };

/** What reads and converts an uploaded video. */
export type Converter = {
  probe(path: string): Promise<ProbeOutcome>;
  convert(
    inputPath: string,
    outputPath: string,
    options: { readonly hdr: boolean },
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
    async probe(path) {
      const cwd = folderOf(path);
      const startedAt = performance.now();
      const documents: unknown[] = [];
      for (const command of probeCommands(programs.ffprobePath, path)) {
        const limitMs = limits.probeMs - (performance.now() - startedAt);
        const result = await runLowered(command, { limitMs, readOutput: true, cwd });
        if (result.kind === 'failed') {
          return result;
        }
        documents.push(documentOf(result.status, result.output));
        if (result.status !== 0) {
          break;
        }
      }
      const [entries, packets = {}] = documents;
      return { kind: 'probed', probe: { entries, packets } };
    },

    async convert(inputPath, outputPath, { hdr }) {
      const cwd = folderOf(inputPath);
      if (folderOf(outputPath) !== cwd) {
        throw new TypeError("The converter writes only into its input's folder.");
      }
      const command = conversionCommand(programs.ffmpegPath, inputPath, outputPath, hdr);
      const result = await runLowered(command, {
        limitMs: limits.conversionMs,
        readOutput: false,
        cwd,
      });
      if (result.kind === 'failed') {
        return result;
      }
      return result.status === 0 ? { kind: 'converted' } : { kind: 'failed', reason: 'refused' };
    },
  };
}
