import { describe, expect, it } from 'vitest';
import {
  allowedCodecs,
  checkProbe,
  keepsFreeSpaceFloor,
  linkOf,
  needsToneMapping,
  type Probe,
  stateOf,
} from './videos.rules.ts';

// Contract source: docs/references/ffmpeg.md, "Reading a file before converting" — the two ffprobe
// commands, the observed results and the conditions of a usable video. The documents below have
// the shape those two commands print (`-of json`): counts and lengths as decimal strings, the
// picture's size as numbers, the rate as a fraction.
//
// Recorded: the H.264 `.mp4`, the rotated HEVC `.mov`, the renamed JPEG (read without the
// whitelist), the `.mp4` with sound only, the sound with cover art and the HDR-tagged `.mov` are
// what ffprobe 6.1.1 (Ubuntu) printed for those two commands, on files made with ffmpeg (testsrc2
// and a sine tone) and with `-format_whitelist mov`; no phone file. So is the empty document `{}`
// ffprobe prints, with exit 1, for a file it refuses.
//
// Recorded without the codec allowlist, from the same commands on 1-second 320×240 files: the
// MPEG-4 Part 2 video, the H.264 video with MP3 sound, and the H.264 video with sound followed by
// cover art, by a second sound in MP3, or by a timecode. Under the allowlist ffprobe refuses the
// first four outright (`{}`, exit 1), so the rule's own codec check is tested on these.
//
// Hand edits of the H.264 recording: every probe built with `probeWith`, `videoOf` or
// `withStreams`, among them the MP4 cut to half its bytes (its 882 of 1800 packets are the
// reference note's numbers) and the fragmented MP4.

type Document = Record<string, unknown>;

/** The first command's output for a 3-second 640×360 H.264 `.mp4` at 30 frames a second, with sound. */
function entriesOfH264Mp4(): Document {
  return {
    programs: [],
    streams: [
      {
        index: 0,
        codec_name: 'h264',
        codec_type: 'video',
        width: 640,
        height: 360,
        pix_fmt: 'yuv420p',
        avg_frame_rate: '30/1',
        duration: '3.000000',
        nb_frames: '90',
        disposition: { attached_pic: 0 },
      },
      {
        index: 1,
        codec_name: 'aac',
        codec_type: 'audio',
        avg_frame_rate: '0/0',
        duration: '3.000000',
        nb_frames: '131',
        disposition: { attached_pic: 0 },
      },
    ],
    format: {
      format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
      duration: '3.000000',
      size: '329372',
      probe_score: 100,
    },
  };
}

/** The second command's output for the same file. */
function packetsOfH264Mp4(): Document {
  return {
    programs: [],
    streams: [{ duration: '3.000000', nb_frames: '90', nb_read_packets: '90' }],
  };
}

/** The H.264 `.mp4` above with its video stream, format and packet count changed as given. */
function probeWith({
  video = {},
  format = {},
  packets = {},
}: {
  video?: Document;
  format?: Document;
  packets?: Document;
} = {}): Probe {
  const entries = entriesOfH264Mp4();
  const [videoStream, ...others] = entries.streams as Document[];
  const [counted] = packetsOfH264Mp4().streams as Document[];
  return {
    entries: {
      ...entries,
      streams: [{ ...videoStream, ...video }, ...others],
      format: { ...(entries.format as Document), ...format },
    },
    packets: { programs: [], streams: [{ ...counted, ...packets }] },
  };
}

/** The probe with its list of streams replaced by what `change` makes of it. */
function withStreams(probe: Probe, change: (streams: Document[]) => unknown[]): Probe {
  const entries = probe.entries as Document;
  return { ...probe, entries: { ...entries, streams: change(entries.streams as Document[]) } };
}

/** A video whose stated frames, counted packets, rate and length agree. */
function videoOf({
  seconds,
  rate,
  width = 1920,
  height = 1080,
}: {
  seconds: string;
  rate: number;
  width?: number;
  height?: number;
}): Probe {
  const frames = String(Math.round(Number(seconds) * rate));
  return probeWith({
    video: { width, height, avg_frame_rate: `${rate}/1`, duration: seconds, nb_frames: frames },
    format: { duration: seconds },
    packets: { duration: seconds, nb_frames: frames, nb_read_packets: frames },
  });
}

describe('checkProbe', () => {
  describe('files read as recorded', () => {
    it('takes the H.264 `.mp4` with sound', () => {
      expect(checkProbe({ entries: entriesOfH264Mp4(), packets: packetsOfH264Mp4() })).toBe('ok');
    });

    it('takes a rotated HEVC `.mov` with sound, its rotation in side data', () => {
      const entries = {
        programs: [],
        streams: [
          {
            index: 0,
            codec_name: 'hevc',
            codec_type: 'video',
            width: 640,
            height: 360,
            pix_fmt: 'yuv420p',
            avg_frame_rate: '30/1',
            duration: '3.000000',
            nb_frames: '90',
            disposition: { attached_pic: 0 },
            side_data_list: [{ rotation: 90 }],
          },
          {
            index: 1,
            codec_name: 'aac',
            codec_type: 'audio',
            avg_frame_rate: '0/0',
            duration: '3.000000',
            nb_frames: '131',
            disposition: { attached_pic: 0 },
          },
        ],
        format: {
          format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
          duration: '3.000000',
          size: '230502',
          probe_score: 100,
        },
      };
      const packets = {
        programs: [],
        streams: [
          { duration: '3.000000', nb_frames: '90', nb_read_packets: '90', side_data_list: [{}] },
        ],
      };
      expect(checkProbe({ entries, packets })).toBe('ok');
    });

    it('refuses a renamed JPEG as ffprobe reads it without the format whitelist: `jpeg_pipe`, one `mjpeg` stream, no length', () => {
      const entries = {
        programs: [],
        streams: [
          {
            index: 0,
            codec_name: 'mjpeg',
            codec_type: 'video',
            width: 640,
            height: 360,
            pix_fmt: 'yuvj420p',
            avg_frame_rate: '0/0',
            disposition: { attached_pic: 0 },
          },
        ],
        format: { format_name: 'jpeg_pipe', probe_score: 51 },
      };
      const packets = { programs: [], streams: [{ nb_read_packets: '1' }] };
      expect(checkProbe({ entries, packets })).toBe('not_a_video');
    });

    it('refuses what ffprobe prints for a file it rejects (not on the whitelist, a text file, an index at the end): an empty document', () => {
      expect(checkProbe({ entries: {}, packets: {} })).toBe('not_a_video');
    });

    it('refuses an MP4 with its index first, cut to half its bytes: the header still states the frames, the packets counted fall short', () => {
      // The reference note's 60-second file counted 882 of 1800 packets.
      const probe = probeWith({
        video: { duration: '60.000000', nb_frames: '1800' },
        format: { duration: '60.000000' },
        packets: { duration: '60.000000', nb_frames: '1800', nb_read_packets: '882' },
      });
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('refuses an MP4 with sound only: no video stream, and nothing for `-select_streams v:0` to count', () => {
      const entries = {
        programs: [],
        streams: [
          {
            index: 0,
            codec_name: 'aac',
            codec_type: 'audio',
            avg_frame_rate: '0/0',
            duration: '3.000000',
            nb_frames: '131',
            disposition: { attached_pic: 0 },
          },
        ],
        format: {
          format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
          duration: '3.000000',
          size: '27653',
          probe_score: 100,
        },
      };
      expect(checkProbe({ entries, packets: { programs: [], streams: [] } })).toBe('not_a_video');
    });

    it('refuses sound with cover art in the MP4 family: its only video stream is an attached picture', () => {
      const entries = {
        programs: [],
        streams: [
          {
            index: 0,
            codec_name: 'aac',
            codec_type: 'audio',
            avg_frame_rate: '0/0',
            duration: '3.000000',
            nb_frames: '131',
            disposition: { attached_pic: 0 },
          },
          {
            index: 1,
            codec_name: 'png',
            codec_type: 'video',
            width: 320,
            height: 240,
            pix_fmt: 'rgb24',
            avg_frame_rate: '0/0',
            duration: '3.000000',
            disposition: { attached_pic: 1 },
          },
        ],
        format: {
          format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
          duration: '3.000000',
          size: '36485',
          probe_score: 100,
        },
      };
      const packets = { programs: [], streams: [{ duration: '3.000000', nb_read_packets: '1' }] };
      expect(checkProbe({ entries, packets })).toBe('not_a_video');
    });

    it('refuses a fragmented MP4, which states no frame count', () => {
      const probe = withStreams(probeWith(), ([video, ...others]) => {
        const { nb_frames: _stated, ...withoutCount } = video as Document;
        return [withoutCount, ...others];
      });
      expect(checkProbe(probe)).toBe('not_a_video');
    });
  });

  describe('the family', () => {
    it('refuses the matroska family, which the reference note measured and the design leaves out', () => {
      expect(checkProbe(probeWith({ format: { format_name: 'matroska,webm' } }))).toBe(
        'not_a_video',
      );
    });

    it('refuses a family whose name only contains `mov`', () => {
      expect(checkProbe(probeWith({ format: { format_name: 'quicktime-mov,mp4' } }))).toBe(
        'not_a_video',
      );
    });
  });

  describe('the codecs of the streams the conversion takes', () => {
    /** A 1-second 320×240 H.264 or MPEG-4 stream at 30 frames a second, as recorded. */
    function videoStream(index: number, codec: string): Document {
      return {
        index,
        codec_name: codec,
        codec_type: 'video',
        width: 320,
        height: 240,
        pix_fmt: 'yuv420p',
        avg_frame_rate: '30/1',
        duration: '1.000000',
        nb_frames: '30',
        disposition: { attached_pic: 0 },
      };
    }

    /** A 1-second sound stream, as recorded: AAC counts 45 frames, MP3 40. */
    function soundStream(index: number, codec: 'aac' | 'mp3'): Document {
      return {
        index,
        codec_name: codec,
        codec_type: 'audio',
        avg_frame_rate: '0/0',
        duration: '1.000000',
        nb_frames: codec === 'aac' ? '45' : '40',
        disposition: { attached_pic: 0 },
      };
    }

    /** The two documents recorded for a 1-second file with these streams. */
    function recorded(size: string, ...streams: Document[]): Probe {
      return {
        entries: {
          programs: [],
          streams,
          format: {
            format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
            duration: '1.000000',
            size,
            probe_score: 100,
          },
        },
        packets: {
          programs: [],
          streams: [{ duration: '1.000000', nb_frames: '30', nb_read_packets: '30' }],
        },
      };
    }

    const coverArt: Document = {
      index: 2,
      codec_name: 'mjpeg',
      codec_type: 'video',
      width: 320,
      height: 240,
      pix_fmt: 'yuvj420p',
      avg_frame_rate: '0/0',
      duration: '1.000000',
      disposition: { attached_pic: 1 },
    };
    // A timecode track: ffprobe names no codec for it, since no decoder reads it.
    const timecode: Document = {
      index: 2,
      codec_type: 'data',
      avg_frame_rate: '15360/512',
      duration: '1.000000',
      nb_frames: '1',
      disposition: { attached_pic: 0 },
    };

    it('lists H.264 and HEVC for the video and AAC for the sound, nothing else', () => {
      expect(allowedCodecs).toEqual({ video: ['h264', 'hevc'], sound: ['aac'] });
    });

    it('refuses an MPEG-4 Part 2 video', () => {
      expect(checkProbe(recorded('82814', videoStream(0, 'mpeg4')))).toBe('not_a_video');
    });

    it('refuses an H.264 video whose sound is MP3', () => {
      const probe = recorded('111632', videoStream(0, 'h264'), soundStream(1, 'mp3'));
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('takes an H.264 video without sound', () => {
      expect(checkProbe(recorded('102168', videoStream(0, 'h264')))).toBe('ok');
    });

    it('does not judge cover art after the video', () => {
      const probe = recorded('121939', videoStream(0, 'h264'), soundStream(1, 'aac'), coverArt);
      expect(checkProbe(probe)).toBe('ok');
    });

    it('does not judge a second sound', () => {
      const probe = recorded(
        '121392',
        videoStream(0, 'h264'),
        soundStream(1, 'aac'),
        soundStream(2, 'mp3'),
      );
      expect(checkProbe(probe)).toBe('ok');
    });

    it('does not judge a data track, which has no codec name', () => {
      const probe = recorded('113126', videoStream(0, 'h264'), soundStream(1, 'aac'), timecode);
      expect(checkProbe(probe)).toBe('ok');
    });

    it('judges the first sound, even when an AAC sound follows it', () => {
      const probe = withStreams(probeWith(), ([video, audio]) => [
        video,
        { ...audio, codec_name: 'mp3' },
        audio,
      ]);
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('judges the first sound when it stands before the video', () => {
      const probe = withStreams(probeWith(), ([video, audio]) => [
        { ...audio, codec_name: 'mp3' },
        video,
      ]);
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it.each<[string, unknown]>([
      ['missing', undefined],
      ['N/A', 'N/A'],
      ['empty', ''],
      ['not a text', ['aac']],
      ['in capitals', 'AAC'],
    ])('refuses a first sound whose codec is %s', (_label, codec) => {
      const probe = withStreams(probeWith(), ([video, audio]) => [
        video,
        { ...audio, codec_name: codec },
      ]);
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it.each<[string, unknown]>([
      ['missing', undefined],
      ['HEVC in capitals', 'HEVC'],
      ['AAC, a sound codec', 'aac'],
      ['AV1', 'av1'],
    ])('refuses a first video stream whose codec is %s', (_label, codec) => {
      expect(checkProbe(probeWith({ video: { codec_name: codec } }))).toBe('not_a_video');
    });

    it('takes HEVC for the video', () => {
      expect(checkProbe(probeWith({ video: { codec_name: 'hevc' } }))).toBe('ok');
    });

    it('refuses an off-list codec as not a video before a length too long', () => {
      const probe = videoOf({ seconds: '61.000000', rate: 30 });
      const offList = withStreams(probe, ([video, ...others]) => [
        { ...video, codec_name: 'mpeg4' },
        ...others,
      ]);
      expect(checkProbe(offList)).toBe('not_a_video');
    });
  });

  describe('the video stream', () => {
    it('refuses an attached picture first among video streams, the one the count and the conversion take, even with a real video after it', () => {
      const probe = withStreams(probeWith(), ([video, audio]) => {
        const cover = { ...video, codec_name: 'png', disposition: { attached_pic: 1 } };
        return [cover, video, audio];
      });
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('takes a video stream that is not the first stream', () => {
      const probe = withStreams(probeWith(), ([video, audio]) => [audio, video]);
      expect(checkProbe(probe)).toBe('ok');
    });

    it('refuses a stated frame count that differs from the counted packets, one more as one fewer', () => {
      expect(checkProbe(probeWith({ packets: { nb_read_packets: '89' } }))).toBe('not_a_video');
      expect(checkProbe(probeWith({ packets: { nb_read_packets: '91' } }))).toBe('not_a_video');
    });

    it('refuses a stream that states no frames', () => {
      expect(
        checkProbe(
          probeWith({
            video: { nb_frames: '0' },
            packets: { nb_frames: '0', nb_read_packets: '0' },
          }),
        ),
      ).toBe('not_a_video');
    });

    it('refuses a packet count of more than one stream', () => {
      const probe = probeWith();
      const [counted] = (probe.packets as Document).streams as Document[];
      expect(checkProbe({ entries: probe.entries, packets: { streams: [counted, counted] } })).toBe(
        'not_a_video',
      );
    });
  });

  describe('the number of streams', () => {
    function streamsOf(count: number): Probe {
      return withStreams(probeWith(), ([video, audio]) => [
        video,
        ...Array.from({ length: count - 1 }, () => audio),
      ]);
    }

    it('takes 8 streams and refuses 9', () => {
      expect(checkProbe(streamsOf(8))).toBe('ok');
      expect(checkProbe(streamsOf(9))).toBe('not_a_video');
    });

    it('refuses 10,000 streams without reading any of them', () => {
      let reads = 0;
      const stream = Object.defineProperty({}, 'codec_type', {
        enumerable: true,
        get() {
          reads += 1;
          return 'video';
        },
      });
      const probe = withStreams(probeWith(), () => Array.from({ length: 10_000 }, () => stream));
      expect(checkProbe(probe)).toBe('not_a_video');
      expect(needsToneMapping(probe)).toBe(false);
      expect(reads).toBe(0);
    });
  });

  describe('the order of the checks, which decides the reason a user is told', () => {
    const tooLong = { seconds: '61.000000', rate: 30 };

    it('refuses 61 seconds with packets missing as not a video, not too long', () => {
      const probe = probeWith({
        video: { duration: '61.000000', nb_frames: '1830' },
        format: { duration: '61.000000' },
        packets: { duration: '61.000000', nb_frames: '1830', nb_read_packets: '900' },
      });
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('refuses 61 seconds in 9 streams as not a video, not too long', () => {
      const probe = withStreams(videoOf(tooLong), ([video, audio]) => [
        video,
        ...Array.from({ length: 8 }, () => audio),
      ]);
      expect(checkProbe(probe)).toBe('not_a_video');
    });

    it('refuses 61 seconds at 3841 by 2160 as too long, not too large', () => {
      expect(checkProbe(videoOf({ ...tooLong, width: 3841, height: 2160 }))).toBe('video_too_long');
    });

    it('refuses 61 seconds at 241 frames a second as too long, not too large', () => {
      expect(checkProbe(videoOf({ ...tooLong, rate: 241 }))).toBe('video_too_long');
    });

    it('refuses a 4096 by 2160 file whose first video stream is an attached picture as not a video, not too large', () => {
      const probe = withStreams(
        videoOf({ seconds: '10.000000', rate: 30, width: 4096, height: 2160 }),
        ([video, audio]) => [{ ...video, disposition: { attached_pic: 1 } }, video, audio],
      );
      expect(checkProbe(probe)).toBe('not_a_video');
    });
  });

  describe('the length', () => {
    it('takes 60.5 seconds and refuses anything longer as too long', () => {
      expect(checkProbe(videoOf({ seconds: '60.500000', rate: 30 }))).toBe('ok');
      expect(
        checkProbe(probeWith({ video: { nb_frames: '90' }, format: { duration: '60.500001' } })),
      ).toBe('video_too_long');
      expect(checkProbe(videoOf({ seconds: '61.000000', rate: 30 }))).toBe('video_too_long');
    });

    it('judges the length the format states, not the stream', () => {
      expect(
        checkProbe(probeWith({ video: { duration: '3.000000' }, format: { duration: '61.0' } })),
      ).toBe('video_too_long');
    });

    it('refuses a length of 0 and a missing one as not a video', () => {
      expect(checkProbe(probeWith({ format: { duration: '0.000000' } }))).toBe('not_a_video');
      expect(checkProbe(probeWith({ format: { duration: undefined } }))).toBe('not_a_video');
    });

    it('takes a length just over 0', () => {
      expect(checkProbe(probeWith({ format: { duration: '0.000001' } }))).toBe('ok');
    });
  });

  describe('the picture', () => {
    it.each([
      [3840, 2160],
      [2160, 3840],
    ])('takes %i by %i', (width, height) => {
      expect(checkProbe(videoOf({ seconds: '10.000000', rate: 30, width, height }))).toBe('ok');
    });

    it.each([
      [3841, 2160],
      [3840, 2161],
      [2161, 3840],
      [2160, 3841],
      [3000, 3000],
    ])('refuses %i by %i as too large', (width, height) => {
      expect(checkProbe(videoOf({ seconds: '10.000000', rate: 30, width, height }))).toBe(
        'video_too_large',
      );
    });
  });

  describe('the rate', () => {
    it('takes 240 frames a second and refuses more as too large', () => {
      expect(checkProbe(videoOf({ seconds: '10.000000', rate: 240 }))).toBe('ok');
      expect(checkProbe(probeWith({ video: { avg_frame_rate: '240001/1000' } }))).toBe(
        'video_too_large',
      );
      expect(checkProbe(videoOf({ seconds: '10.000000', rate: 241 }))).toBe('video_too_large');
    });

    it('reads a rate written as a fraction', () => {
      expect(checkProbe(probeWith({ video: { avg_frame_rate: '30000/1001' } }))).toBe('ok');
    });
  });

  describe('the frames', () => {
    function framesOf(count: number): Probe {
      return probeWith({
        video: { nb_frames: String(count) },
        packets: { nb_frames: String(count), nb_read_packets: String(count) },
      });
    }

    it('takes 14,520 frames and refuses 14,521 as too large', () => {
      expect(checkProbe(framesOf(14_520))).toBe('ok');
      expect(checkProbe(framesOf(14_521))).toBe('video_too_large');
    });
  });

  describe('malformed input', () => {
    it.each<[string, unknown]>([
      ['nothing', undefined],
      ['null', null],
      ['a number', 3],
      ['a text', '{"format":{}}'],
      ['an array', []],
    ])('refuses %s in place of the entries', (_label, entries) => {
      expect(checkProbe({ entries, packets: packetsOfH264Mp4() })).toBe('not_a_video');
    });

    it.each<[string, unknown]>([
      ['nothing', undefined],
      ['null', null],
      ['streams that are not a list', { streams: { 0: { nb_read_packets: '90' } } }],
    ])('refuses %s in place of the packets', (_label, packets) => {
      expect(checkProbe({ entries: entriesOfH264Mp4(), packets })).toBe('not_a_video');
    });

    it.each<[string, { video?: Document; format?: Document; packets?: Document }]>([
      ['a frame count as a number', { video: { nb_frames: 90 }, packets: { nb_read_packets: 90 } }],
      ['a frame count that is not a number', { video: { nb_frames: 'ninety' } }],
      [
        'a negative frame count',
        { video: { nb_frames: '-90' }, packets: { nb_read_packets: '-90' } },
      ],
      [
        'a fractional frame count',
        { video: { nb_frames: '90.0' }, packets: { nb_read_packets: '90.0' } },
      ],
      ['a packet count that is missing', { packets: { nb_read_packets: undefined } }],
      ['a packet count that is not a number', { packets: { nb_read_packets: 'N/A' } }],
      ['a length that is not a number', { format: { duration: 'N/A' } }],
      ['a length as a number', { format: { duration: 3 } }],
      ['a negative length', { format: { duration: '-3.000000' } }],
      ['a length written as an exponent', { format: { duration: '3e1' } }],
      ['a length with nothing before its point', { format: { duration: '.5' } }],
      ['a length with nothing after its point', { format: { duration: '3.' } }],
      ['a width that is missing', { video: { width: undefined } }],
      ['a width as a text', { video: { width: '640' } }],
      ['a width of 0', { video: { width: 0 } }],
      ['a negative width', { video: { width: -640 } }],
      ['a negative height', { video: { height: -360 } }],
      ['a fractional height', { video: { height: 360.5 } }],
      ['a rate of 0/0', { video: { avg_frame_rate: '0/0' } }],
      ['a rate of 0', { video: { avg_frame_rate: '0/1' } }],
      ['a rate divided by 0', { video: { avg_frame_rate: '30/0' } }],
      ['a rate that is not a fraction', { video: { avg_frame_rate: '30' } }],
      ['a rate that is missing', { video: { avg_frame_rate: undefined } }],
      ['a disposition that is missing', { video: { disposition: undefined } }],
      [
        'an attached-picture mark that is not a number',
        { video: { disposition: { attached_pic: '0' } } },
      ],
      ['a family name that is not a text', { format: { format_name: ['mov', 'mp4'] } }],
      ['a codec type that is not a text', { video: { codec_type: ['video'] } }],
    ])('refuses %s', (_label, changes) => {
      expect(checkProbe(probeWith(changes))).toBe('not_a_video');
    });

    describe('numbers of 16 digits, refused where 15 are read', () => {
      const digits = (count: number) => `1${'0'.repeat(count - 1)}`;

      it('reads a frame count of 15 digits, too large, and refuses one of 16', () => {
        const framesOf = (frames: string) =>
          probeWith({ video: { nb_frames: frames }, packets: { nb_read_packets: frames } });
        expect(checkProbe(framesOf(digits(15)))).toBe('video_too_large');
        expect(checkProbe(framesOf(digits(16)))).toBe('not_a_video');
      });

      it('reads a length of 15 digits, too long, and refuses one of 16', () => {
        expect(checkProbe(probeWith({ format: { duration: digits(15) } }))).toBe('video_too_long');
        expect(checkProbe(probeWith({ format: { duration: digits(16) } }))).toBe('not_a_video');
      });

      it('reads a rate whose parts have 15 digits, and refuses a part of 16', () => {
        expect(
          checkProbe(probeWith({ video: { avg_frame_rate: `${digits(15)}/${digits(14)}` } })),
        ).toBe('ok');
        expect(
          checkProbe(probeWith({ video: { avg_frame_rate: `${digits(16)}/${digits(15)}` } })),
        ).toBe('not_a_video');
        expect(
          checkProbe(probeWith({ video: { avg_frame_rate: `${digits(15)}/${digits(16)}` } })),
        ).toBe('not_a_video');
      });
    });

    it('accepts a count written with a leading zero, read as the number it writes', () => {
      expect(checkProbe(probeWith({ video: { nb_frames: '090' } }))).toBe('ok');
    });

    it('refuses streams that are not a list', () => {
      const entries = entriesOfH264Mp4();
      expect(
        checkProbe({
          entries: { ...entries, streams: { 0: entries.streams } },
          packets: packetsOfH264Mp4(),
        }),
      ).toBe('not_a_video');
    });

    it('never throws on a stream that is not an object', () => {
      const entries = entriesOfH264Mp4();
      const streams = [null, 7, 'video', ...(entries.streams as Document[])];
      expect(checkProbe({ entries: { ...entries, streams }, packets: packetsOfH264Mp4() })).toBe(
        'ok',
      );
    });
  });

  describe('`__proto__` and `constructor` keys, as JSON.parse reads them from ffprobe', () => {
    const recording = JSON.stringify(entriesOfH264Mp4());

    /** The recording's text with `keys` written in front of `anchor`, parsed. */
    function parsedWith(text: string, anchor: string, keys: string): unknown {
      expect(text).toContain(anchor);
      return JSON.parse(text.replace(anchor, `${keys},${anchor}`));
    }

    it('takes the recording with both keys in its video stream and its format, holding values that would refuse it', () => {
      const withVideoKeys = JSON.stringify(
        parsedWith(
          recording,
          '"index":0',
          '"__proto__":{"disposition":{"attached_pic":1},"width":99999},"constructor":{"nb_frames":"1"}',
        ),
      );
      const entries = parsedWith(
        withVideoKeys,
        '"format_name"',
        '"__proto__":{"duration":"999.000000"},"constructor":{"duration":"0"}',
      );
      expect(checkProbe({ entries, packets: packetsOfH264Mp4() })).toBe('ok');
    });

    it('does not read a family name that stands only under `__proto__`', () => {
      const text = recording.replace('"format_name":"mov,mp4,m4a,3gp,3g2,mj2",', '');
      const entries = parsedWith(
        text,
        '"duration":"3.000000","size"',
        '"__proto__":{"format_name":"mov,mp4"}',
      );
      expect(checkProbe({ entries, packets: packetsOfH264Mp4() })).toBe('not_a_video');
    });

    it('does not read a stream as video when its type stands only under `__proto__` or `constructor`', () => {
      const text = recording.replace('"codec_type":"video",', '');
      for (const key of ['__proto__', 'constructor']) {
        const entries = parsedWith(text, '"index":0', `"${key}":{"codec_type":"video"}`);
        expect(checkProbe({ entries, packets: packetsOfH264Mp4() })).toBe('not_a_video');
      }
    });
  });
});

describe('needsToneMapping', () => {
  function withTransfer(transfer: unknown): Probe {
    return probeWith({ video: { color_transfer: transfer } });
  }

  it.each(['arib-std-b67', 'smpte2084'])('is true for %s', (transfer) => {
    expect(needsToneMapping(withTransfer(transfer))).toBe(true);
  });

  it.each(['bt709', 'smpte170m', 'ARIB-STD-B67', 'smpte2084 ', ''])(
    'is false for %j',
    (transfer) => {
      expect(needsToneMapping(withTransfer(transfer))).toBe(false);
    },
  );

  it('is false for a stream without the field, as ffprobe prints an untagged recording', () => {
    expect(needsToneMapping(probeWith())).toBe(false);
  });

  it('reads the HDR-tagged `.mov` as ffprobe printed it', () => {
    const entries = {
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
          duration: '3.000000',
          nb_frames: '90',
          disposition: { attached_pic: 0 },
        },
      ],
      format: {
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
        duration: '3.000000',
        size: '201123',
        probe_score: 100,
      },
    };
    expect(needsToneMapping({ entries, packets: packetsOfH264Mp4() })).toBe(true);
  });

  it('reads the transfer of the first video stream, the one the conversion takes', () => {
    const probe = withStreams(withTransfer('bt709'), ([video, audio]) => {
      const second = { ...video, index: 2, color_transfer: 'smpte2084' };
      return [audio, video, second];
    });
    expect(needsToneMapping(probe)).toBe(false);
  });

  it('does not read a transfer that stands only under `__proto__`, as JSON.parse reads it', () => {
    const text = JSON.stringify(entriesOfH264Mp4()).replace(
      '"index":0',
      '"__proto__":{"color_transfer":"smpte2084"},"index":0',
    );
    expect(needsToneMapping({ entries: JSON.parse(text), packets: packetsOfH264Mp4() })).toBe(
      false,
    );
  });

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['an empty document', {}],
    ['streams that are not a list', { streams: 'arib-std-b67' }],
    [
      'a transfer that is not a text',
      { streams: [{ codec_type: 'video', color_transfer: ['smpte2084'] }] },
    ],
  ])('is false, never an exception, for %s', (_label, entries) => {
    expect(needsToneMapping({ entries, packets: undefined })).toBe(false);
  });
});

describe('stateOf', () => {
  const uploadedAt = new Date('2026-12-17T10:00:00.000Z');
  const at = (iso: string) => new Date(iso);

  it('keeps a video being prepared up to and at exactly 15 minutes after its upload', () => {
    const exercise = { videoState: 'being_prepared', videoUploadedAt: uploadedAt } as const;
    expect(stateOf(exercise, at('2026-12-17T10:00:00.000Z'))).toBe('being_prepared');
    expect(stateOf(exercise, at('2026-12-17T10:14:59.999Z'))).toBe('being_prepared');
    expect(stateOf(exercise, at('2026-12-17T10:15:00.000Z'))).toBe('being_prepared');
  });

  it('reads a video being prepared as failed past 15 minutes', () => {
    const exercise = { videoState: 'being_prepared', videoUploadedAt: uploadedAt } as const;
    expect(stateOf(exercise, at('2026-12-17T10:15:00.001Z'))).toBe('failed');
    expect(stateOf(exercise, at('2026-12-18T10:00:00.000Z'))).toBe('failed');
  });

  it('keeps a video being prepared whose upload time lies ahead of now, as after the clock is set back', () => {
    const exercise = { videoState: 'being_prepared', videoUploadedAt: uploadedAt } as const;
    expect(stateOf(exercise, at('2026-12-17T09:00:00.000Z'))).toBe('being_prepared');
  });

  it('reads a video being prepared whose upload time is not a date as failed, and leaves the other states', () => {
    const notADate = new Date('not a date');
    const now = at('2026-12-17T10:00:00.000Z');
    expect(stateOf({ videoState: 'being_prepared', videoUploadedAt: notADate }, now)).toBe(
      'failed',
    );
    expect(stateOf({ videoState: 'ready', videoUploadedAt: notADate }, now)).toBe('ready');
  });

  it('keeps a ready video ready and a failed one failed, however long ago it was uploaded', () => {
    const later = at('2026-12-18T10:00:00.000Z');
    expect(stateOf({ videoState: 'ready', videoUploadedAt: uploadedAt }, later)).toBe('ready');
    expect(stateOf({ videoState: 'failed', videoUploadedAt: uploadedAt }, later)).toBe('failed');
    expect(stateOf({ videoState: 'failed', videoUploadedAt: uploadedAt }, uploadedAt)).toBe(
      'failed',
    );
  });
});

describe('linkOf', () => {
  it('gives a YouTube link its site and video, and no key', () => {
    expect(linkOf({ videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ', videoKey: null })).toEqual({
      site: 'youtube',
      ref: 'dQw4w9WgXcQ',
    });
  });

  it('gives a YouTube link no key, even one stored beside it', () => {
    expect(linkOf({ videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ', videoKey: 'abc123' })).toEqual({
      site: 'youtube',
      ref: 'dQw4w9WgXcQ',
    });
  });

  it('gives a Vimeo link its key only when the row holds one', () => {
    expect(linkOf({ videoSite: 'vimeo', videoRef: '76979871', videoKey: null })).toEqual({
      site: 'vimeo',
      ref: '76979871',
    });
    expect(linkOf({ videoSite: 'vimeo', videoRef: '76979871', videoKey: 'abc123' })).toEqual({
      site: 'vimeo',
      ref: '76979871',
      key: 'abc123',
    });
  });

  it('gives null for a row with no link, or with a site but no video', () => {
    expect(linkOf({ videoSite: null, videoRef: null, videoKey: null })).toBeNull();
    expect(linkOf({ videoSite: 'youtube', videoRef: null, videoKey: null })).toBeNull();
    expect(linkOf({ videoSite: null, videoRef: 'dQw4w9WgXcQ', videoKey: null })).toBeNull();
  });
});

describe('keepsFreeSpaceFloor', () => {
  const floor = 5 * 1024 ** 3;

  it('takes a file that leaves exactly 5 gigabytes (5,368,709,120 bytes) free, or more', () => {
    expect(floor).toBe(5_368_709_120);
    expect(keepsFreeSpaceFloor({ freeBytes: floor + 24_000_000, bytes: 24_000_000 })).toBe(true);
    expect(keepsFreeSpaceFloor({ freeBytes: floor + 24_000_001, bytes: 24_000_000 })).toBe(true);
    expect(keepsFreeSpaceFloor({ freeBytes: floor, bytes: 0 })).toBe(true);
  });

  it('refuses a file that would leave one byte less than 5 gigabytes free, or less', () => {
    expect(keepsFreeSpaceFloor({ freeBytes: floor + 23_999_999, bytes: 24_000_000 })).toBe(false);
    expect(keepsFreeSpaceFloor({ freeBytes: floor - 1, bytes: 0 })).toBe(false);
    expect(keepsFreeSpaceFloor({ freeBytes: 0, bytes: 24_000_000 })).toBe(false);
  });
});
