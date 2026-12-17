import type { VideoLink } from '@herstelcoach/shared';
import { z } from 'zod';
import type { exercises } from '../db/schema.ts';

type ExerciseTableRow = typeof exercises.$inferSelect;

export type VideoState = NonNullable<ExerciseTableRow['videoState']>;

/** The link an exercise's row holds; null for none. */
export function linkOf({
  videoSite,
  videoRef,
  videoKey,
}: Pick<ExerciseTableRow, 'videoSite' | 'videoRef' | 'videoKey'>): VideoLink | null {
  if (videoSite === null || videoRef === null) {
    return null;
  }
  if (videoSite === 'youtube') {
    return { site: 'youtube', ref: videoRef };
  }
  return videoKey === null
    ? { site: 'vimeo', ref: videoRef }
    : { site: 'vimeo', ref: videoRef, key: videoKey };
}

const preparationLimitMs = 15 * 60_000;

/**
 * The earliest upload time of a video that can still be being prepared at `now`: 15 minutes
 * before it. A video uploaded earlier has failed; the conversion's end marks only a later one.
 */
export function earliestStillPrepared(now: Date): Date {
  return new Date(now.getTime() - preparationLimitMs);
}

/**
 * The state of an uploaded video at `now`: the stored state, except that a video still being
 * prepared more than 15 minutes after its upload has failed. At exactly 15 minutes it is still
 * being prepared. An upload time that is not a date leaves no time to wait for, so such a video
 * has failed too.
 */
export function stateOf(
  exercise: { readonly videoState: VideoState; readonly videoUploadedAt: Date },
  now: Date,
): VideoState {
  if (exercise.videoState !== 'being_prepared') {
    return exercise.videoState;
  }
  const uploadedAt = exercise.videoUploadedAt.getTime();
  if (Number.isNaN(uploadedAt) || uploadedAt < earliestStillPrepared(now).getTime()) {
    return 'failed';
  }
  return 'being_prepared';
}

// The free space the video directory's file system keeps, for the database on the same disk.
const freeSpaceFloor = 5 * 1024 ** 3;

/**
 * Whether writing a file of `bytes` would leave at least 5 gigabytes of `freeBytes` free: the one
 * rule for room on the disk, for a copy and an upload alike.
 */
export function keepsFreeSpaceFloor({
  freeBytes,
  bytes,
}: {
  readonly freeBytes: number;
  readonly bytes: number;
}): boolean {
  return freeBytes - bytes >= freeSpaceFloor;
}

/**
 * What ffprobe printed for a file, each document parsed from its JSON and not yet checked:
 * `entries` from the command that shows the format and the streams, `packets` from the one that
 * counts the packets of the first video stream (`-select_streams v:0 -count_packets`).
 */
export type Probe = { readonly entries: unknown; readonly packets: unknown };

export type ProbeVerdict = 'ok' | 'not_a_video' | 'video_too_long' | 'video_too_large';

/**
 * The codecs a phone's camera records, and the only ones the converter decodes: the names are both
 * what ffprobe prints as a stream's `codec_name` and the names of ffmpeg's decoders for them, which
 * the converter hands both programs as their codec whitelist.
 */
export const allowedCodecs = { video: ['h264', 'hevc'], sound: ['aac'] } as const;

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

const formatSchema = z.object({
  format: z.object({ format_name: z.string(), duration: seconds }),
});

const streamListSchema = z.object({ streams: z.array(z.unknown()) });

const streamKind = z.object({ codec_type: z.string() });

const videoStreamSchema = z.object({
  codec_name: z.enum(allowedCodecs.video),
  disposition: z.object({ attached_pic: z.number().int() }),
  nb_frames: count,
  width: points,
  height: points,
  avg_frame_rate: rate,
});

const soundStreamSchema = z.object({ codec_name: z.enum(allowedCodecs.sound) });

const packetsSchema = z.object({
  streams: z.tuple([z.object({ nb_read_packets: count })]),
});

/**
 * The streams the conversion takes: the first stream of the entries whose type is video — the one
 * the packet count selects and `-map 0:v:0` converts, so an attached picture before a real video is
 * not looked past — and the first whose type is audio (`-map 0:a:0?`), if any. Nothing when the
 * entries have no list of streams or more than 8 streams, which is counted before any stream is
 * read.
 */
function takenStreamsOf(entries: unknown): { video: unknown; sound: unknown } | undefined {
  const list = streamListSchema.safeParse(entries);
  if (!list.success || list.data.streams.length > maxStreams) {
    return undefined;
  }
  const firstOf = (type: string): unknown =>
    list.data.streams.find((stream) => streamKind.safeParse(stream).data?.codec_type === type);
  return { video: firstOf('video'), sound: firstOf('audio') };
}

/**
 * Whether ffprobe's reading of a file is a video the app accepts: of the MP4 and MOV family, with
 * at most 8 streams, a first video stream in H.264 or HEVC that is not an attached picture and
 * whose stated frames are all counted, no sound or a first sound in AAC, a length over 0 and at most 60.5 seconds, a picture of at most 3840 by 2160
 * points either way round, at most 240 frames a second and at most 14,520 frames. Anything missing
 * or malformed is `not_a_video`.
 */
export function checkProbe(probe: Probe): ProbeVerdict {
  const entries = formatSchema.safeParse(probe.entries);
  if (!entries.success || !entries.data.format.format_name.startsWith('mov,')) {
    return 'not_a_video';
  }
  const { format } = entries.data;
  const taken = takenStreamsOf(probe.entries);
  const video = videoStreamSchema.safeParse(taken?.video);
  const soundFits = taken?.sound === undefined || soundStreamSchema.safeParse(taken.sound).success;
  const packets = packetsSchema.safeParse(probe.packets);
  if (
    !video.success ||
    !soundFits ||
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
    Math.max(width, height) <= maxLongSide && Math.min(width, height) <= maxShortSide;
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
  const transfer = transferOfVideo.safeParse(takenStreamsOf(probe.entries)?.video);
  return transfer.success && hdrTransfers.includes(transfer.data.color_transfer);
}
