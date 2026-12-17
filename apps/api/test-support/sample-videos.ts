import { execFile } from 'node:child_process';
import {
  closeSync,
  constants,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { localVideoSettings } from './local-settings.ts';

const run = promisify(execFile);

// Sample files in the forms of docs/references/ffmpeg.md, made with ffmpeg itself from its test
// picture (testsrc2) and a sine tone: no file from a phone. Each sample lies in a folder of its
// own, as an upload does, so a conversion writes beside it and the playlist's segment lies beside
// the playlist. The recipes run on ffmpeg 6.1.1 and on Debian 12's 5.1.9, but where a recipe
// names the version it needs.

/** The samples, by what they are. */
export type SampleName =
  | 'rotatedHevcMov'
  | 'hdrHevcMov'
  | 'h264Mp4'
  | 'silentMp4'
  | 'longMp4'
  | 'cutMp4'
  | 'renamedJpeg'
  | 'textFile'
  | 'soundOnlyMp4'
  | 'playlist'
  | 'avifStill'
  | 'mpeg4Mp4'
  | 'mp3SoundMp4'
  | 'coverArtMp4'
  | 'secondMp3SoundMp4'
  | 'timecodeMov';

export type SampleVideos = {
  /** The paths of ffmpeg and ffprobe the samples were made with. */
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
  /** The first line ffmpeg answers to `-version`. */
  readonly ffmpegVersion: string;
  /** Each sample's path. */
  readonly paths: Readonly<Record<SampleName, string>>;
  /** The named pipe the playlist names as its one segment. */
  readonly playlistSegment: string;
  /** Removes every sample and what was written beside them. */
  readonly remove: () => void;
};

/**
 * Makes every sample in a new temporary folder, with ffmpeg at `FFMPEG_PATH`. Throws, naming
 * ffmpeg and the setting, when `FFMPEG_PATH` or `FFPROBE_PATH` is not set.
 */
export async function makeSampleVideos(): Promise<SampleVideos> {
  const root = mkdtempSync(join(tmpdir(), 'sample-videos-'));
  const remove = () => rmSync(root, { recursive: true, force: true });
  try {
    const settings = localVideoSettings(root, process.env);
    const ffmpeg = (...args: string[]) =>
      run(settings.FFMPEG_PATH, ['-nostdin', '-hide_banner', '-v', 'error', '-y', ...args], {
        env: {},
      });
    const { stdout } = await run(settings.FFMPEG_PATH, ['-version'], { env: {} });
    const ffmpegVersion = stdout.split('\n')[0] ?? '';
    const major = Number(/^ffmpeg version n?(\d+)\./.exec(ffmpegVersion)?.[1] ?? Number.NaN);

    const at = (name: SampleName, file: string): string => {
      const folder = join(root, name);
      mkdirSync(folder);
      return join(folder, file);
    };
    const paths: Record<SampleName, string> = {
      rotatedHevcMov: at('rotatedHevcMov', 'rotated-hevc.mov'),
      hdrHevcMov: at('hdrHevcMov', 'hdr-hevc.mov'),
      h264Mp4: at('h264Mp4', 'h264.mp4'),
      silentMp4: at('silentMp4', 'silent.mp4'),
      longMp4: at('longMp4', 'long.mp4'),
      cutMp4: at('cutMp4', 'cut.mp4'),
      renamedJpeg: at('renamedJpeg', 'photo.mp4'),
      textFile: at('textFile', 'notes.mp4'),
      soundOnlyMp4: at('soundOnlyMp4', 'sound.mp4'),
      playlist: at('playlist', 'playlist.m3u8'),
      avifStill: at('avifStill', 'still.avif'),
      mpeg4Mp4: at('mpeg4Mp4', 'mpeg4.mp4'),
      mp3SoundMp4: at('mp3SoundMp4', 'mp3-sound.mp4'),
      coverArtMp4: at('coverArtMp4', 'cover-art.mp4'),
      secondMp3SoundMp4: at('secondMp3SoundMp4', 'second-sound.mp4'),
      timecodeMov: at('timecodeMov', 'timecode.mov'),
    };
    const work = join(root, 'work');
    mkdirSync(work);
    const picture = (size: string, rate: number, seconds: number) => [
      '-f',
      'lavfi',
      '-i',
      `testsrc2=s=${size}:r=${rate}:d=${seconds}`,
    ];
    const tone = (seconds: number, frequency = 440) => [
      '-f',
      'lavfi',
      '-i',
      `sine=f=${frequency}:d=${seconds}`,
    ];
    const hevc = ['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error'];
    const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast'];
    const aac = ['-c:a', 'aac'];

    // The base the files with a further stream are made from: a 1-second H.264 video with sound.
    const base = join(work, 'base.mp4');
    const jpeg = join(work, 'photo.jpg');
    const unrotated = join(work, 'unrotated.mov');
    const uncut = join(work, 'uncut.mp4');
    await Promise.all([
      ffmpeg(...picture('320x240', 30, 1), ...tone(1), ...h264, ...aac, '-shortest', base),
      ffmpeg(...picture('320x240', 1, 1), '-frames:v', '1', jpeg),
      // Stored at 1280×800 with a rotation of 90 degrees, as a phone stores a portrait video.
      ffmpeg(
        ...picture('1280x800', 30, 1),
        ...tone(1),
        ...hevc,
        '-tag:v',
        'hvc1',
        ...aac,
        '-shortest',
        unrotated,
      ),
      // 10-bit HEVC tagged as an HLG recording.
      ffmpeg(
        ...picture('640x360', 30, 1),
        ...tone(1),
        ...hevc,
        '-pix_fmt',
        'yuv420p10le',
        '-color_primaries',
        'bt2020',
        '-color_trc',
        'arib-std-b67',
        '-colorspace',
        'bt2020nc',
        '-tag:v',
        'hvc1',
        ...aac,
        '-shortest',
        paths.hdrHevcMov,
      ),
      // 60 frames a second, which the conversion halves.
      ffmpeg(...picture('640x360', 60, 1), ...tone(1), ...h264, ...aac, '-shortest', paths.h264Mp4),
      ffmpeg(...picture('320x240', 30, 1), ...h264, paths.silentMp4),
      ffmpeg(...picture('160x120', 10, 61), ...h264, paths.longMp4),
      ffmpeg(...picture('320x240', 30, 2), ...h264, '-movflags', '+faststart', uncut),
      ffmpeg(...tone(1), ...aac, paths.soundOnlyMp4),
      ffmpeg(...picture('320x240', 30, 1), '-c:v', 'mpeg4', paths.mpeg4Mp4),
      ffmpeg(
        ...picture('320x240', 30, 1),
        ...tone(1),
        ...h264,
        '-c:a',
        'libmp3lame',
        '-shortest',
        paths.mp3SoundMp4,
      ),
      avifStill(ffmpeg, major, paths.avifStill),
    ]);

    await Promise.all([
      // ffmpeg 6.0 took `rotate` metadata away and added -display_rotation.
      major >= 6 || Number.isNaN(major)
        ? ffmpeg('-display_rotation', '90', '-i', unrotated, '-c', 'copy', paths.rotatedHevcMov)
        : ffmpeg('-i', unrotated, '-c', 'copy', '-metadata:s:v', 'rotate=90', paths.rotatedHevcMov),
      ffmpeg(
        '-i',
        base,
        '-i',
        jpeg,
        '-map',
        '0',
        '-map',
        '1',
        '-c',
        'copy',
        '-disposition:v:1',
        'attached_pic',
        paths.coverArtMp4,
      ),
      ffmpeg(
        '-i',
        base,
        ...tone(1, 600),
        '-map',
        '0',
        '-map',
        '1',
        '-c',
        'copy',
        '-c:a:1',
        'libmp3lame',
        paths.secondMp3SoundMp4,
      ),
      ffmpeg('-i', base, '-map', '0', '-c', 'copy', '-timecode', '00:00:00:00', paths.timecodeMov),
    ]);

    // An MP4 with its index first, cut off at half its bytes.
    copyFileSync(uncut, paths.cutMp4);
    truncateSync(paths.cutMp4, Math.floor(statSync(uncut).size / 2));
    copyFileSync(jpeg, paths.renamedJpeg);
    writeFileSync(paths.textFile, 'Squats: three sets of ten.\n');

    // A playlist naming a segment beside it, which is a named pipe: a program that opens it to
    // read it blocks until something writes to it.
    const playlistSegment = join(root, 'playlist', 'segment.ts');
    await run('/usr/bin/mkfifo', [playlistSegment]);
    writeFileSync(
      paths.playlist,
      '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:1.0,\nsegment.ts\n#EXT-X-ENDLIST\n',
    );

    return {
      ffmpegPath: settings.FFMPEG_PATH,
      ffprobePath: settings.FFPROBE_PATH,
      ffmpegVersion,
      paths,
      playlistSegment,
      remove,
    };
  } catch (error) {
    remove();
    throw error;
  }
}

/** An AVIF still, which ffmpeg writes from 6.0 on; 5.1.9 reads one but has no writer for it. */
async function avifStill(
  ffmpeg: (...args: string[]) => Promise<unknown>,
  major: number,
  path: string,
): Promise<void> {
  if (major < 6) {
    throw new Error(
      `An AVIF still needs ffmpeg 6.0 or later, which writes one; this is ffmpeg ${major}.`,
    );
  }
  await ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=320x240',
    '-frames:v',
    '1',
    '-c:v',
    'libaom-av1',
    '-still-picture',
    '1',
    '-f',
    'avif',
    path,
  );
}

/**
 * Watches the named pipe at `path` for a reader: every few milliseconds it tries to open the pipe
 * for writing without waiting, which succeeds only while a process has it open to read. When one
 * does, the writing end is closed at once, so the reader reads the end of the file and goes on.
 */
export function watchForReader(path: string): {
  readonly seen: () => boolean;
  readonly stop: () => void;
} {
  let seen = false;
  const timer = setInterval(() => {
    try {
      closeSync(openSync(path, constants.O_WRONLY | constants.O_NONBLOCK));
      seen = true;
    } catch {
      // No reader yet: opening a pipe to write without waiting fails with ENXIO.
    }
  }, 5);
  return { seen: () => seen, stop: () => clearInterval(timer) };
}
