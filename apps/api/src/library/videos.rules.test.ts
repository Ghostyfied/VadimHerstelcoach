import { describe, expect, it } from 'vitest';
import { checkProbe, needsToneMapping, type Probe, stateOf } from './videos.rules.ts';

// Contract source: docs/references/ffmpeg.md, "Reading a file before converting" — the two ffprobe
// commands, the observed results and the conditions of a usable video. The documents below have
// the shape those two commands print (`-of json`): counts and lengths as decimal strings, the
// picture's size as numbers, the rate as a fraction. Each was printed by ffprobe 6.1.1 on files
// made with ffmpeg (testsrc2 and a sine tone), with `-format_whitelist mov`; no phone file.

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
      const probe = probeWith({ packets: { nb_frames: undefined } });
      const entries = probe.entries as Document;
      const [video, ...others] = entries.streams as Document[];
      const { nb_frames: _stated, ...withoutCount } = video as Document;
      expect(
        checkProbe({
          entries: { ...entries, streams: [withoutCount, ...others] },
          packets: probe.packets,
        }),
      ).toBe('not_a_video');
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

  describe('the video stream', () => {
    it('refuses an attached picture first among video streams, the one the count and the conversion take, even with a real video after it', () => {
      const probe = probeWith();
      const entries = probe.entries as Document;
      const [video, audio] = entries.streams as Document[];
      const cover = { ...video, codec_name: 'png', disposition: { attached_pic: 1 } };
      expect(
        checkProbe({
          entries: { ...entries, streams: [cover, video, audio] },
          packets: probe.packets,
        }),
      ).toBe('not_a_video');
    });

    it('takes a video stream that is not the first stream', () => {
      const probe = probeWith();
      const entries = probe.entries as Document;
      const [video, audio] = entries.streams as Document[];
      expect(
        checkProbe({ entries: { ...entries, streams: [audio, video] }, packets: probe.packets }),
      ).toBe('ok');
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
    function withStreams(count: number): Probe {
      const probe = probeWith();
      const entries = probe.entries as Document;
      const [video, audio] = entries.streams as Document[];
      const streams = [video, ...Array.from({ length: count - 1 }, () => audio)];
      return { entries: { ...entries, streams }, packets: probe.packets };
    }

    it('takes 8 streams and refuses 9', () => {
      expect(checkProbe(withStreams(8))).toBe('ok');
      expect(checkProbe(withStreams(9))).toBe('not_a_video');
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
      ['a width that is missing', { video: { width: undefined } }],
      ['a width as a text', { video: { width: '640' } }],
      ['a width of 0', { video: { width: 0 } }],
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
    const probe = probeWith({ video: { color_transfer: 'bt709' } });
    const entries = probe.entries as Document;
    const [video, audio] = entries.streams as Document[];
    const second = { ...video, index: 2, color_transfer: 'smpte2084' };
    expect(
      needsToneMapping({
        entries: { ...entries, streams: [audio, video, second] },
        packets: probe.packets,
      }),
    ).toBe(false);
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

  it('keeps a ready video ready and a failed one failed, however long ago it was uploaded', () => {
    const later = at('2026-12-18T10:00:00.000Z');
    expect(stateOf({ videoState: 'ready', videoUploadedAt: uploadedAt }, later)).toBe('ready');
    expect(stateOf({ videoState: 'failed', videoUploadedAt: uploadedAt }, later)).toBe('failed');
    expect(stateOf({ videoState: 'failed', videoUploadedAt: uploadedAt }, uploadedAt)).toBe(
      'failed',
    );
  });
});
