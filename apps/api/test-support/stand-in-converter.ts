import type { ConversionOutcome, Converter, ProbeOutcome } from '../src/library/video-converter.ts';
import type { Probe } from '../src/library/videos.rules.ts';

// A stand-in for the converter, for the tests of routes and services: it answers from the table a
// test gives it and starts no program. Its probes have the shape docs/references/ffmpeg.md records
// ("Reading a file before converting"); the converter's own tests compare them with what ffprobe
// prints for the samples they were recorded from.

/** What the stand-in answers to each call. */
export type StandInTable = {
  readonly probe: ProbeOutcome;
  readonly convert: ConversionOutcome;
};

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
    probe(path) {
      calls.push({ kind: 'probe', path });
      return Promise.resolve(table.probe);
    },
    convert(inputPath, outputPath, { hdr }) {
      calls.push({ kind: 'convert', inputPath, outputPath, hdr });
      return Promise.resolve(table.convert);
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
