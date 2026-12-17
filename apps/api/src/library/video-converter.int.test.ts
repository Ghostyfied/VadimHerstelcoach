import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  makeSampleVideos,
  type SampleName,
  type SampleVideos,
  watchForReader,
} from '../../test-support/sample-videos.ts';
import { recordedProbes, standInConverter } from '../../test-support/stand-in-converter.ts';
import { processesNaming } from '../../test-support/test-servers.ts';
import {
  type Converter,
  conversionCommand,
  createConverter,
  probeCommands,
} from './video-converter.ts';
import { checkProbe, needsToneMapping, type Probe } from './videos.rules.ts';

// The converter on the real ffmpeg and ffprobe, whose paths FFMPEG_PATH and FFPROBE_PATH give, on
// the samples of `sample-videos.ts`. Contract source: docs/references/ffmpeg.md. These tests are
// never skipped: without the programs the samples cannot be made, and every test fails naming
// ffmpeg.

const execFileAsync = promisify(execFile);

/**
 * How much darker, in the mean brightness of a frame (0 to 255), the HLG sample converted with its
 * tones mapped must be than converted without: measured on 6.1.1 at about 113 against 125.
 */
const toneMappedDarkerBy = 5;

let samples: SampleVideos;
let converter: Converter;

beforeAll(async () => {
  samples = await makeSampleVideos();
  converter = createConverter(
    { ffmpegPath: samples.ffmpegPath, ffprobePath: samples.ffprobePath },
    { probeMs: 10_000, conversionMs: 60_000 },
  );
}, 60_000);

afterAll(() => {
  samples?.remove();
});

/** The probe of `path`, which must not have failed. */
async function probed(path: string): Promise<Probe> {
  const outcome = await converter.probe(path);
  if (outcome.kind !== 'probed') {
    throw new Error(`The probe of ${basename(path)} failed: ${outcome.reason}.`);
  }
  return outcome.probe;
}

type Stream = Record<string, unknown>;

/** The streams of a probe's first document, of the given type. */
function streamsOf(probe: Probe, type: string): Stream[] {
  const { streams } = probe.entries as { streams: Stream[] };
  return streams.filter((stream) => stream.codec_type === type);
}

/** A run of a command a test makes itself, with its status and both outputs, never thrown. */
async function runOwn(
  path: string,
  args: readonly string[],
  timeout = 10_000,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(path, args, { env: {}, timeout });
    return { status: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code?: unknown; stdout?: string; stderr?: string };
    return {
      status: typeof failed.code === 'number' ? failed.code : null,
      stdout: failed.stdout ?? '',
      stderr: failed.stderr ?? '',
    };
  }
}

/** What ffprobe reads of an output beyond what `probe` shows: profile, colours and channels. */
async function colourAndSoundOf(path: string): Promise<Stream[]> {
  const { stdout } = await execFileAsync(
    samples.ffprobePath,
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,profile,pix_fmt,color_transfer,color_primaries,color_space,channels',
      '-of',
      'json',
      path,
    ],
    { env: {} },
  );
  return (JSON.parse(stdout) as { streams: Stream[] }).streams;
}

/** The types of the boxes at the top level of an MP4 file, in order. */
function topLevelBoxes(path: string): string[] {
  const file = readFileSync(path);
  const types: string[] = [];
  let at = 0;
  while (at + 8 <= file.length) {
    const size32 = file.readUInt32BE(at);
    types.push(file.toString('latin1', at + 4, at + 8));
    const size =
      size32 === 1
        ? Number(file.readBigUInt64BE(at + 8))
        : size32 === 0
          ? file.length - at
          : size32;
    if (size < 8) {
      break;
    }
    at += size;
  }
  return types;
}

/** The mean brightness of the first frame of `path`, from ffmpeg's signalstats filter. */
async function brightnessOfFirstFrame(path: string): Promise<number> {
  const { stderr } = await execFileAsync(
    samples.ffmpegPath,
    [
      '-hide_banner',
      '-nostdin',
      '-i',
      path,
      '-frames:v',
      '1',
      '-vf',
      'signalstats,metadata=print:key=lavfi.signalstats.YAVG',
      '-f',
      'null',
      '-',
    ],
    { env: {} },
  );
  const found = /lavfi\.signalstats\.YAVG=([\d.]+)/.exec(stderr)?.[1];
  if (found === undefined) {
    throw new Error('ffmpeg printed no brightness.');
  }
  return Number(found);
}

/** A rate written as ffprobe writes it, as a number. */
function rateOf(fraction: unknown): number {
  const [numerator, denominator] = String(fraction).split('/').map(Number);
  return (numerator ?? Number.NaN) / (denominator ?? Number.NaN);
}

describe('the samples', () => {
  it('are made with ffmpeg, whose version the reference note records', () => {
    expect(samples.ffmpegVersion).toMatch(/^ffmpeg version /);
  });

  it('cannot be made without ffmpeg, and the failure names it', async () => {
    delete process.env.FFMPEG_PATH;
    try {
      await expect(makeSampleVideos()).rejects.toThrow(
        /FFMPEG_PATH is not set\. The tests start the server, which needs ffmpeg and ffprobe/,
      );
    } finally {
      process.env.FFMPEG_PATH = samples.ffmpegPath;
    }
  });
});

describe('probe and checkProbe on the samples', () => {
  it.each<[SampleName, string]>([
    ['rotatedHevcMov', 'ok'],
    ['hdrHevcMov', 'ok'],
    ['h264Mp4', 'ok'],
    ['silentMp4', 'ok'],
    ['timecodeMov', 'ok'],
    ['longMp4', 'video_too_long'],
    ['cutMp4', 'not_a_video'],
    ['renamedJpeg', 'not_a_video'],
    ['textFile', 'not_a_video'],
    ['soundOnlyMp4', 'not_a_video'],
    ['playlist', 'not_a_video'],
    // Under the allowlist ffprobe refuses the AVIF still for its AV1 decoder, so the rules see it
    // empty: what refuses it is the allowlist, not the rule on a missing length.
    ['avifStill', 'not_a_video'],
    ['mpeg4Mp4', 'not_a_video'],
    ['mp3SoundMp4', 'not_a_video'],
    ['coverArtMp4', 'not_a_video'],
    ['secondMp3SoundMp4', 'not_a_video'],
  ])('judges %s %s, the probe not failing', async (name, verdict) => {
    expect(checkProbe(await probed(samples.paths[name]))).toBe(verdict);
  });

  it.each<SampleName>([
    'renamedJpeg',
    'textFile',
    'playlist',
    'avifStill',
    'mpeg4Mp4',
    'mp3SoundMp4',
    'coverArtMp4',
    'secondMp3SoundMp4',
  ])('returns empty documents for %s, which ffprobe refuses', async (name) => {
    expect(await probed(samples.paths[name])).toEqual(recordedProbes.refused);
  });

  it('reads the long sample as about 70 seconds', async () => {
    const { format } = (await probed(samples.paths.longMp4)).entries as {
      format: { duration: string };
    };
    expect(Number(format.duration)).toBeCloseTo(70, 0);
  });

  it('counts fewer packets than the cut file states', async () => {
    const probe = await probed(samples.paths.cutMp4);
    const [video] = streamsOf(probe, 'video');
    const [counted] = (probe.packets as { streams: Stream[] }).streams;

    expect(Number(counted?.nb_read_packets)).toBeLessThan(Number(video?.nb_frames));
  });

  it('reads the rotation of the rotated sample and the HLG tag of the HDR one', async () => {
    const [rotated] = streamsOf(await probed(samples.paths.rotatedHevcMov), 'video');
    const hdr = await probed(samples.paths.hdrHevcMov);

    expect(rotated?.side_data_list).toEqual([{ rotation: 90 }]);
    expect(needsToneMapping(hdr)).toBe(true);
    expect(needsToneMapping(await probed(samples.paths.h264Mp4))).toBe(false);
  });
});

describe('ffprobe under the codec allowlist', () => {
  const offList: readonly [SampleName, string][] = [
    ['mpeg4Mp4', 'mpeg4'],
    ['mp3SoundMp4', 'mp3float'],
    ['coverArtMp4', 'mjpeg'],
    ['secondMp3SoundMp4', 'mp3float'],
    ['avifStill', 'libdav1d'],
  ];

  it.each(offList)(
    'refuses to open the decoder of %s (%s), printing no field of its streams',
    async (name, decoder) => {
      const [entries] = probeCommands(samples.ffprobePath, samples.paths[name]);
      // Started without nice and with its error output read, so the test sees ffprobe's own log.
      const result = await runOwn(samples.ffprobePath, entries.args.slice(3));

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`Codec (${decoder}) not on whitelist 'h264,hevc,aac'`);
      expect(result.stdout).not.toMatch(/codec_name|codec_type|width|pix_fmt/);
    },
  );

  it.each(offList)('reads %s in full without the codec allowlist', async (name) => {
    const [entries] = probeCommands(samples.ffprobePath, samples.paths[name]);
    const args = entries.args.slice(3);
    const at = args.indexOf('-codec_whitelist');
    const result = await runOwn(samples.ffprobePath, [...args.slice(0, at), ...args.slice(at + 2)]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('"codec_name"');
  });
});

describe('ffmpeg under the codec allowlist', () => {
  // ffprobe refuses these files first, so the converter never gets them; this shows ffmpeg's own
  // refusal, the guard left if a probe let such a file through.
  const offList: readonly [SampleName, string][] = [
    ['mpeg4Mp4', 'mpeg4'],
    ['mp3SoundMp4', 'mp3float'],
  ];

  it.each(offList)(
    'refuses to convert %s, whose decoder (%s) is off the list, and writes nothing of it',
    async (name) => {
      const input = samples.paths[name];
      const output = join(dirname(input), 'output-refused.mp4');

      expect(await converter.convert(input, output, { hdr: false })).toEqual({
        kind: 'failed',
        reason: 'refused',
      });
      // 6.1.1 leaves no output; 5.1.9, the image's, leaves an empty one, made before it opens the
      // decoder. The conversion job removes the upload's folder whatever the conversion ends in.
      expect(existsSync(output) ? statSync(output).size : 0).toBe(0);
    },
  );

  it.each(offList)(
    'refuses, given the conversion’s own arguments, to open the decoder of %s (%s), naming the whitelist',
    async (name, decoder) => {
      const input = samples.paths[name];
      const command = conversionCommand(
        samples.ffmpegPath,
        input,
        join(dirname(input), 'output-direct.mp4'),
        false,
      );
      // Started without nice and with its error output read, so the test sees ffmpeg's own log.
      const result = await runOwn(samples.ffmpegPath, command.args.slice(3), 30_000);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(`Codec (${decoder}) not on whitelist 'h264,hevc,aac'`);
    },
  );
});

describe("the playlist's local file", () => {
  it('is opened by ffprobe without the format whitelist, so the watch would see it read', async () => {
    const watch = watchForReader(samples.playlistSegment);
    try {
      await runOwn(samples.ffprobePath, [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-show_entries',
        'format=format_name',
        '-of',
        'json',
        samples.paths.playlist,
      ]);
      expect(watch.seen()).toBe(true);
    } finally {
      watch.stop();
    }
  });

  it('is not opened by probe, which finishes before its limit', async () => {
    const watch = watchForReader(samples.playlistSegment);
    const limited = createConverter(
      { ffmpegPath: samples.ffmpegPath, ffprobePath: samples.ffprobePath },
      { probeMs: 5000, conversionMs: 5000 },
    );
    try {
      const outcome = await limited.probe(samples.paths.playlist);

      expect(outcome).toEqual({ kind: 'probed', probe: recordedProbes.refused });
      expect(watch.seen()).toBe(false);
    } finally {
      watch.stop();
    }
  });
});

describe("the external-reference sample's target", () => {
  it('is opened by ffprobe when it follows external references, so the watch would see it read', async () => {
    const watch = watchForReader(samples.externalReferenceTarget);
    try {
      const [entries] = probeCommands(samples.ffprobePath, samples.paths.externalReferenceMov);
      const args = entries.args.slice(3);
      await runOwn(samples.ffprobePath, ['-enable_drefs', '1', ...args]);
      expect(watch.seen()).toBe(true);
    } finally {
      watch.stop();
    }
  });

  it('is opened by neither probe nor convert, which both finish', async () => {
    const watch = watchForReader(samples.externalReferenceTarget);
    const input = samples.paths.externalReferenceMov;
    try {
      const probedOutcome = await converter.probe(input);
      const converted = await converter.convert(input, join(dirname(input), 'output.mp4'), {
        hdr: false,
      });

      expect(probedOutcome.kind).toBe('probed');
      expect(converted.kind === 'converted' || converted.reason === 'refused').toBe(true);
      expect(watch.seen()).toBe(false);
    } finally {
      watch.stop();
    }
  });
});

describe('the conversion of each video sample', () => {
  it.each<[SampleName, { width: number; height: number; rate: number; sound: boolean }]>([
    // Stored at 1280×800 with a rotation of 90 degrees: upright, its shorter side made 720.
    ['rotatedHevcMov', { width: 720, height: 1152, rate: 30, sound: true }],
    ['hdrHevcMov', { width: 640, height: 360, rate: 30, sound: true }],
    // 60 frames a second, halved.
    ['h264Mp4', { width: 640, height: 360, rate: 30, sound: true }],
    ['silentMp4', { width: 320, height: 240, rate: 30, sound: false }],
    ['longMp4', { width: 64, height: 48, rate: 5, sound: false }],
    ['timecodeMov', { width: 320, height: 240, rate: 30, sound: true }],
  ])(
    'converts %s to H.264 High in 8-bit colour, upright, not enlarged, its index first',
    async (name, expected) => {
      const input = samples.paths[name];
      const output = join(dirname(input), 'output.mp4');
      const hdr = needsToneMapping(await probed(input));

      expect(await converter.convert(input, output, { hdr })).toEqual({ kind: 'converted' });

      const probe = await probed(output);
      expect(checkProbe(probe)).toBe(name === 'longMp4' ? 'video_too_long' : 'ok');
      const [video, ...otherVideos] = streamsOf(probe, 'video');
      expect(otherVideos).toEqual([]);
      expect(video).toMatchObject({
        codec_name: 'h264',
        pix_fmt: 'yuv420p',
        width: expected.width,
        height: expected.height,
      });
      expect(video?.side_data_list).toBeUndefined();
      expect(rateOf(video?.avg_frame_rate)).toBe(expected.rate);
      const sounds = streamsOf(probe, 'audio');
      expect(sounds.map((sound) => sound.codec_name)).toEqual(expected.sound ? ['aac'] : []);

      const facts = await colourAndSoundOf(output);
      expect(facts.find((stream) => stream.codec_type === 'video')?.profile).toBe('High');
      if (expected.sound) {
        expect(facts.find((stream) => stream.codec_type === 'audio')).toMatchObject({
          profile: 'LC',
          channels: 2,
        });
      }
      const boxes = topLevelBoxes(output);
      expect(boxes).toContain('mdat');
      expect(boxes.indexOf('moov')).toBeGreaterThanOrEqual(0);
      expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
    },
    30_000,
  );

  it('converts no more than 61 seconds of the 70-second sample', async () => {
    const input = samples.paths.longMp4;
    const output = join(dirname(input), 'output-length.mp4');
    expect(await converter.convert(input, output, { hdr: false })).toEqual({ kind: 'converted' });

    const { format } = (await probed(output)).entries as { format: { duration: string } };
    expect(Number(format.duration)).toBeCloseTo(61, 1);
  }, 30_000);

  it('maps the HDR sample to standard colours, read back in 8-bit bt709', {
    timeout: 30_000,
  }, async () => {
    const input = samples.paths.hdrHevcMov;
    const output = join(dirname(input), 'output-tags.mp4');
    await converter.convert(input, output, { hdr: needsToneMapping(await probed(input)) });

    const video = (await colourAndSoundOf(output)).find((stream) => stream.codec_type === 'video');
    expect(video).toMatchObject({
      pix_fmt: 'yuv420p',
      color_transfer: 'bt709',
      color_primaries: 'bt709',
      color_space: 'bt709',
    });
  });

  it('makes the HDR sample darker with the hdr needsToneMapping gives it than with it flipped', {
    timeout: 30_000,
  }, async () => {
    // The tags are bt709 either way, so only the picture tells a wrong or inverted choice.
    const input = samples.paths.hdrHevcMov;
    const hdr = needsToneMapping(await probed(input));
    const chosen = join(dirname(input), 'output-chosen.mp4');
    const flipped = join(dirname(input), 'output-flipped.mp4');

    expect(await converter.convert(input, chosen, { hdr })).toEqual({ kind: 'converted' });
    expect(await converter.convert(input, flipped, { hdr: !hdr })).toEqual({ kind: 'converted' });

    const chosenBrightness = await brightnessOfFirstFrame(chosen);
    const flippedBrightness = await brightnessOfFirstFrame(flipped);
    expect(flippedBrightness - chosenBrightness).toBeGreaterThanOrEqual(toneMappedDarkerBy);
  });

  it('refuses the cut file, which -xerror stops at its first damaged packet', async () => {
    const input = samples.paths.cutMp4;

    expect(
      await converter.convert(input, join(dirname(input), 'output.mp4'), { hdr: false }),
    ).toEqual({ kind: 'failed', reason: 'refused' });
  });

  /**
   * Whether `output` is a whole MP4: with `+faststart` ffmpeg writes the index at the very end of
   * a conversion and moves it before the data, so a conversion killed part-way leaves none.
   */
  function complete(output: string): boolean {
    return existsSync(output) && topLevelBoxes(output).includes('moov');
  }

  it('converts the rotated sample to a whole MP4 when nothing stops it', async () => {
    // The two tests below rely on this: left alone, the same conversion ends with an index.
    const input = samples.paths.rotatedHevcMov;
    const output = join(dirname(input), 'output-unstopped.mp4');

    expect(await converter.convert(input, output, { hdr: false })).toEqual({ kind: 'converted' });
    expect(complete(output)).toBe(true);
  });

  it('kills a conversion that runs past a limit shorter than it takes, leaving no program running and no whole output', async () => {
    // The rotated sample takes about 0.2 seconds to convert; ffmpeg alone takes longer than
    // 0.03 seconds to start.
    const input = samples.paths.rotatedHevcMov;
    const output = join(dirname(input), 'output-limited.mp4');
    const limited = createConverter(
      { ffmpegPath: samples.ffmpegPath, ffprobePath: samples.ffprobePath },
      { probeMs: 10_000, conversionMs: 30 },
    );

    expect(await limited.convert(input, output, { hdr: false })).toEqual({
      kind: 'failed',
      reason: 'timed_out',
    });
    await expect.poll(() => processesNaming(output), { timeout: 2000 }).toEqual([]);
    expect(complete(output)).toBe(false);
  });

  it('kills a conversion whose signal aborts mid-run, leaving no program running and no whole output', async () => {
    const input = samples.paths.rotatedHevcMov;
    const output = join(dirname(input), 'output-cancelled.mp4');
    const controller = new AbortController();

    const pending = converter.convert(input, output, { hdr: false, signal: controller.signal });
    await expect.poll(() => processesNaming(output).length, { interval: 2 }).toBeGreaterThan(0);
    const abortedAt = performance.now();
    controller.abort();

    expect(await pending).toEqual({ kind: 'failed', reason: 'cancelled' });
    expect(performance.now() - abortedAt).toBeLessThan(2000);
    await expect.poll(() => processesNaming(output), { timeout: 2000 }).toEqual([]);
    expect(complete(output)).toBe(false);
  });
});

describe('the stand-in converter', () => {
  it('answers from its table and records each call', async () => {
    const standIn = standInConverter({
      probe: { kind: 'probed', probe: recordedProbes.hdrHevcMov },
      convert: { kind: 'failed', reason: 'refused' },
    });

    expect(await standIn.probe('/videos/incoming/a/input')).toEqual({
      kind: 'probed',
      probe: recordedProbes.hdrHevcMov,
    });
    expect(
      await standIn.convert('/videos/incoming/a/input', '/videos/incoming/a/output.mp4', {
        hdr: true,
      }),
    ).toEqual({ kind: 'failed', reason: 'refused' });
    expect(standIn.calls).toEqual([
      { kind: 'probe', path: '/videos/incoming/a/input' },
      {
        kind: 'convert',
        inputPath: '/videos/incoming/a/input',
        outputPath: '/videos/incoming/a/output.mp4',
        hdr: true,
      },
    ]);
  });

  it('starts no program', () => {
    const source = readFileSync(
      join(import.meta.dirname, '..', '..', 'test-support', 'stand-in-converter.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/child_process|\bspawn\b|\bexec(File)?\b/);
  });

  /** The keys of a document at every depth, as paths; arrays by their elements' keys. */
  function shapeOf(value: unknown, at = ''): string[] {
    if (Array.isArray(value)) {
      return [...new Set(value.flatMap((element) => shapeOf(element, `${at}[]`)))];
    }
    if (typeof value === 'object' && value !== null) {
      return Object.entries(value).flatMap(([key, inner]) => [
        `${at}.${key}`,
        ...shapeOf(inner, `${at}.${key}`),
      ]);
    }
    return [];
  }

  it.each<['h264Mp4' | 'hdrHevcMov']>([['h264Mp4'], ['hdrHevcMov']])(
    'holds the probe of %s in the shape ffprobe prints, judged alike',
    async (name) => {
      const real = await probed(samples.paths[name]);
      const recorded = recordedProbes[name];

      expect(shapeOf(recorded).sort()).toEqual(shapeOf(real).sort());
      expect(checkProbe(recorded)).toBe(checkProbe(real));
      expect(needsToneMapping(recorded)).toBe(needsToneMapping(real));
    },
  );
});
