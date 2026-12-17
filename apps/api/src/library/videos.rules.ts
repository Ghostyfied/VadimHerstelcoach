import { z } from 'zod';
import type { exercises } from '../db/schema.ts';

export type VideoState = NonNullable<(typeof exercises.$inferSelect)['videoState']>;

const preparationLimitMs = 15 * 60_000;

/**
 * The state of an uploaded video at `now`: the stored state, except that a video still being
 * prepared more than 15 minutes after its upload has failed. At exactly 15 minutes it is still
 * being prepared.
 */
export function stateOf(
  exercise: { readonly videoState: VideoState; readonly videoUploadedAt: Date },
  now: Date,
): VideoState {
  if (
    exercise.videoState === 'being_prepared' &&
    now.getTime() - exercise.videoUploadedAt.getTime() > preparationLimitMs
  ) {
    return 'failed';
  }
  return exercise.videoState;
}

/**
 * What ffprobe printed for a file, each document parsed from its JSON and not yet checked:
 * `entries` from the command that shows the format and the streams, `packets` from the one that
 * counts the packets of the first video stream (`-select_streams v:0 -count_packets`).
 */
export type Probe = { readonly entries: unknown; readonly packets: unknown };

export type ProbeVerdict = 'ok' | 'not_a_video' | 'video_too_long' | 'video_too_large';

const maxStreams = 8;
const maxSeconds = 60.5;
const maxLongSide = 3840;
const maxShortSide = 2160;
const maxFramesPerSecond = 240;
const maxFrames = 14_520;

// ffprobe prints counts and lengths as decimal text; nothing else is read as a number.
const count = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number);
const seconds = z
  .string()
  .regex(/^\d{1,15}(\.\d{1,15})?$/)
  .transform(Number);
const points = z.number().int().positive();
// A rate is a fraction of two whole numbers, neither 0: `0/0` is what a stream without one gets.
const rate = z
  .string()
  .regex(/^[1-9]\d{0,14}\/[1-9]\d{0,14}$/)
  .transform((text) => {
    const [numerator, denominator] = text.split('/').map(Number) as [number, number];
    return numerator / denominator;
  });

const entriesSchema = z.object({
  format: z.object({ format_name: z.string(), duration: seconds }),
  streams: z.array(z.unknown()),
});

const streamKind = z.object({ codec_type: z.string() });

const videoStreamSchema = z.object({
  disposition: z.object({ attached_pic: z.number().int() }),
  nb_frames: count,
  width: points,
  height: points,
  avg_frame_rate: rate,
});

const packetsSchema = z.object({
  streams: z.tuple([z.object({ nb_read_packets: count })]),
});

/**
 * The first stream whose type is video: the one the packet count selects and the conversion
 * takes (`-map 0:v:0`), so an attached picture before a real video is not looked past.
 */
function firstVideoStream(streams: readonly unknown[]): unknown {
  return streams.find((stream) => streamKind.safeParse(stream).data?.codec_type === 'video');
}

/**
 * Whether ffprobe's reading of a file is a video the app accepts: of the MP4 and MOV family, with
 * at most 8 streams, a first video stream that is not an attached picture and whose stated frames
 * are all counted, a length over 0 and at most 60.5 seconds, a picture of at most 3840 by 2160
 * points either way round, at most 240 frames a second and at most 14,520 frames. Anything missing
 * or malformed is `not_a_video`.
 */
export function checkProbe(probe: Probe): ProbeVerdict {
  const entries = entriesSchema.safeParse(probe.entries);
  if (!entries.success) {
    return 'not_a_video';
  }
  const { format, streams } = entries.data;
  if (!format.format_name.startsWith('mov,') || streams.length > maxStreams) {
    return 'not_a_video';
  }
  const video = videoStreamSchema.safeParse(firstVideoStream(streams));
  const packets = packetsSchema.safeParse(probe.packets);
  if (
    !video.success ||
    !packets.success ||
    video.data.disposition.attached_pic !== 0 ||
    video.data.nb_frames === 0 ||
    video.data.nb_frames !== packets.data.streams[0].nb_read_packets ||
    format.duration === 0
  ) {
    return 'not_a_video';
  }
  if (format.duration > maxSeconds) {
    return 'video_too_long';
  }
  const { width, height, avg_frame_rate: framesPerSecond, nb_frames: frames } = video.data;
  const pictureFits =
    (width <= maxLongSide && height <= maxShortSide) ||
    (width <= maxShortSide && height <= maxLongSide);
  if (!pictureFits || framesPerSecond > maxFramesPerSecond || frames > maxFrames) {
    return 'video_too_large';
  }
  return 'ok';
}

const transferOfVideo = z.object({ color_transfer: z.string() });
const hdrTransfers: readonly string[] = ['arib-std-b67', 'smpte2084'];

/**
 * Whether the first video stream was recorded in HDR — its transfer characteristic is HLG
 * (`arib-std-b67`) or PQ (`smpte2084`) — so its conversion must map the tones to standard colours.
 */
export function needsToneMapping(probe: Probe): boolean {
  const streams = z.object({ streams: z.array(z.unknown()) }).safeParse(probe.entries);
  if (!streams.success) {
    return false;
  }
  const transfer = transferOfVideo.safeParse(firstVideoStream(streams.data.streams));
  return transfer.success && hdrTransfers.includes(transfer.data.color_transfer);
}
