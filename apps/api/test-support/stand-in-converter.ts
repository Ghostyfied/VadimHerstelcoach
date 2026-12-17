import { writeFile } from 'node:fs/promises';
import type { ConversionOutcome, Converter, ProbeOutcome } from '../src/library/video-converter.ts';
import type { Probe } from '../src/library/videos.rules.ts';

// A stand-in for the converter, for the tests of routes and services: it answers from the table a
// test gives it and starts no program. Its probes have the shape docs/references/ffmpeg.md records
// ("Reading a file before converting"); the converter's own tests compare them with what ffprobe
// prints for the samples they were recorded from. A conversion it answers as converted leaves its
// output file, as ffmpeg does.

/**
 * An answer of the stand-in: the outcome, or a function of the call and the signal it was given
 * that answers it, for a test that holds a run open, acts while it runs or makes it reject.
 */
type Answer<Call, Outcome> =
  | Outcome
  | ((call: Call, signal: AbortSignal | undefined) => Promise<Outcome>);

type ProbeCall = Extract<StandInCall, { kind: 'probe' }>;
type ConvertCall = Extract<StandInCall, { kind: 'convert' }>;

/** What the stand-in answers to each call. */
export type StandInTable = {
  readonly probe: Answer<ProbeCall, ProbeOutcome>;
  readonly convert: Answer<ConvertCall, ConversionOutcome>;
};

/** What the stand-in writes as the output of a conversion it answers as converted. */
export const convertedContent = 'converted by the stand-in';

/** A call the stand-in was given, in the order given. */
export type StandInCall =
  | { readonly kind: 'probe'; readonly path: string }
  | {
      readonly kind: 'convert';
      readonly inputPath: string;
      readonly outputPath: string;
      readonly hdr: boolean;
    };

export type StandInConverter = Converter & { readonly calls: readonly StandInCall[] };

/** A converter that answers from `table` and records each call. */
export function standInConverter(table: StandInTable): StandInConverter {
  const calls: StandInCall[] = [];
  return {
    calls,
    async probe(path, { signal } = {}) {
      const call = { kind: 'probe', path } as const;
      calls.push(call);
      return typeof table.probe === 'function' ? table.probe(call, signal) : table.probe;
    },
    async convert(inputPath, outputPath, { hdr, signal }) {
      const call = { kind: 'convert', inputPath, outputPath, hdr } as const;
      calls.push(call);
      const outcome =
        typeof table.convert === 'function' ? await table.convert(call, signal) : table.convert;
      if (outcome.kind === 'converted') {
        await writeFile(outputPath, convertedContent);
      }
      return outcome;
    },
  };
}

/**
 * Probes recorded from ffprobe 6.1.1 under the converter's command lines, on the samples of
 * `sample-videos.ts` they are named after, and the empty documents of a file ffprobe refuses.
 */
export const recordedProbes = {
  /** A 1-second 640×360 H.264 `.mp4` at 60 frames a second, with AAC sound. */
  h264Mp4: {
    entries: {
      programs: [],
      streams: [
        {
          index: 0,
          codec_name: 'h264',
          codec_type: 'video',
          width: 640,
          height: 360,
          pix_fmt: 'yuv420p',
          avg_frame_rate: '60/1',
          duration: '1.000000',
          nb_frames: '60',
          disposition: { attached_pic: 0 },
        },
        {
          index: 1,
          codec_name: 'aac',
          codec_type: 'audio',
          avg_frame_rate: '0/0',
          duration: '1.000000',
          nb_frames: '45',
          disposition: { attached_pic: 0 },
        },
      ],
      format: {
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
        duration: '1.000000',
        size: '437791',
        probe_score: 100,
      },
    },
    packets: {
      programs: [],
      streams: [{ duration: '1.000000', nb_frames: '60', nb_read_packets: '60' }],
    },
  },
  /** A 1-second 640×360 10-bit HEVC `.mov` tagged as HLG, with AAC sound. */
  hdrHevcMov: {
    entries: {
      programs: [],
      streams: [
        {
          index: 0,
          codec_name: 'hevc',
          codec_type: 'video',
          width: 640,
          height: 360,
          pix_fmt: 'yuv420p10le',
          color_transfer: 'arib-std-b67',
          avg_frame_rate: '30/1',
          duration: '1.000000',
          nb_frames: '30',
          disposition: { attached_pic: 0 },
        },
        {
          index: 1,
          codec_name: 'aac',
          codec_type: 'audio',
          avg_frame_rate: '0/0',
          duration: '1.000000',
          nb_frames: '45',
          disposition: { attached_pic: 0 },
        },
      ],
      format: {
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
        duration: '1.000000',
        size: '76496',
        probe_score: 100,
      },
    },
    packets: {
      programs: [],
      streams: [{ duration: '1.000000', nb_frames: '30', nb_read_packets: '30' }],
    },
  },
  /** What `probe` returns for a file ffprobe refuses: it printed `{}` and ended with 1. */
  refused: { entries: {}, packets: {} },
} as const satisfies Record<string, Probe>;
