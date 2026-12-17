# ffmpeg and ffprobe: converting uploaded videos

Read and measured on 2026-12-11 for the `exercise-library` feature, in a
throwaway `node:24-slim` container (Debian 12, ffmpeg 5.1.9-0+deb12u1) held to
two processor cores of an Intel Core Ultra 7 366H. **Every input was made with
ffmpeg itself (`testsrc2` and a sine tone); no file from a real phone was
tested.** A small hosted machine is likely slower than these cores; that was not
measured.

Checked again on 2026-12-17 by the converter's tests (`exercise-library`,
Task 22: `apps/api/src/library/video-converter.int.test.ts`, on the samples
`apps/api/test-support/sample-videos.ts` makes) with Ubuntu 24.04's ffmpeg
6.1.1-3ubuntu5, on a developer's machine. The command lines below are the ones
the converter runs. Where 6.1.1 behaves otherwise than 5.1.9, the section says
so; the server image keeps Debian 12's 5.1.9.

Run once more on 2026-12-17 inside the built server image (`exercise-library`,
Task 35), as "Running the converter's tests in the server image" describes:
`node:24.23.0-bookworm-slim` with Debian 12's ffmpeg `7:5.1.9-0+deb12u1`, the
image's own `FFMPEG_PATH` and `FFPROBE_PATH`, the samples made there by that
ffmpeg. Both of the converter's test files passed, all 131 tests: among them
ffprobe's refusal of the MPEG-4 Part 2 video (`mpeg4`), of the MP3 sound
(`mp3float`), of the cover art (`mjpeg`), of the second MP3 sound (`mp3float`)
and of the AVIF still (`libdav1d`), each exit 1 with its log naming the
whitelist, and those files answered `not_a_video`; ffmpeg's own refusal of the
first two, given the conversion's arguments, `convert` answering `refused` and
writing nothing; the timecode sample `ok` and converted. They pass with an
init process as the container's first process, as the Compose file starts the
server; without one, Node is the first process and never reaps a process whose
parent the converter killed, which stays a zombie: four tests that look for such
a process gone failed.

## The package

- `apt-get install --no-install-recommends ffmpeg` on Debian 12 installs 200
  packages and adds 467 MB to the image (apt reported 481 MB).
- The build has `libx264`, the native `aac` encoder, an `hevc` decoder, and the
  `zscale` and `tonemap` filters.
- The build is GPL-2+ (`--enable-gpl`). The app only starts the program.
- It puts `ffmpeg` and `ffprobe` in `/usr/bin` (`dpkg -L ffmpeg` in the built
  image), which the image's `FFMPEG_PATH` and `FFPROBE_PATH` name.

## Running the converter's tests in the server image

To run again after a change of the image's base or of the converter: from the
root of a checkout whose dependencies are installed (`pnpm install`), on a
machine with Docker. Nothing is added to the image and no tracked file changes.

1. Build the image under a tag of its own, so the Compose stack's
   `herstelcoach-server` is left as it is:

   ```
   docker build -f deploy/server.Dockerfile -t herstelcoach-server:converter-check .
   ```

2. Write a Vitest configuration outside the checkout, in a folder of its own,
   here `/tmp/converter-check/converter.vitest.config.mjs`. It holds the two
   test files alone and no global setup: the repository's `integration`
   project migrates the test databases first, which these files do not use. It
   imports nothing, since no `node_modules` lies beside it:

   ```js
   export default {
     root: process.env.CHECK_ROOT,
     cacheDir: '/tmp/vite-cache',
     test: {
       environment: 'node',
       include: [
         'apps/api/src/library/video-converter.test.ts',
         'apps/api/src/library/video-converter.int.test.ts',
       ],
       maxWorkers: 2,
     },
   };
   ```

3. Run the tests in a throwaway container of the image:

   ```
   docker run --rm --init --name converter-check \
     -v "$PWD:$PWD:ro" -v /tmp/converter-check:/check \
     -e CHECK_ROOT="$PWD" -w "$PWD" \
     herstelcoach-server:converter-check \
     node node_modules/vitest/vitest.mjs run --config /check/converter.vitest.config.mjs
   ```

The checkout is mounted read-only at its own path, so pnpm's links in
`node_modules` resolve and the image's Node runs the checkout's Vitest, whose
native parts are those of an x64 Linux with glibc, as the image is. The
configuration's folder is mounted writable, where Vite may write a bundled copy
of the configuration while it loads it; Vitest's cache goes to the container's
`/tmp`. The tests run as the image's user, `node` (uid 1000), who must be able
to read the checkout, and take ffmpeg and ffprobe from the image's `FFMPEG_PATH`
and `FFPROBE_PATH`; the samples are made in the container's `/tmp`. `--init` is
needed (the run without it is described above). No memory or process limit was
given to this run: the test runner's workers would count against them. The
measurement under the server's limits, below, used `--memory 1g --memory-swap 1g
--pids-limit 256 --ulimit core=0 --cap-drop ALL --security-opt
no-new-privileges:true` with `--init`.

## Reading a file before converting

```
ffprobe -v error -protocol_whitelist file -format_whitelist mov -codec_whitelist h264,hevc,aac -show_entries "format=format_name,duration,size,probe_score:stream=index,codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,nb_frames,duration,color_transfer:stream_disposition=attached_pic:stream_side_data=rotation" -of json IN
ffprobe -v error -protocol_whitelist file -format_whitelist mov -codec_whitelist h264,hevc,aac -select_streams v:0 -count_packets -show_entries stream=nb_read_packets,nb_frames,duration -of json IN
```

The converter starts each through `/usr/bin/nice -n 10`, in the input's folder,
with an empty environment, its input on `/dev/null` and its error output
ignored. ffprobe has no `-nostdin`: 6.1.1 refuses it ("Failed to set value '-v'
for option 'nostdin': Option not found", exit 1), so only ffmpeg is given it.

Measured on 5.1.9, with `-format_whitelist mov,matroska` and no codec
whitelist. The second command took 0.05 seconds on a 60-second file. Observed:

| Input | Result |
|---|---|
| A JPEG renamed to `.mp4`, without `-format_whitelist` | exit 0, format `jpeg_pipe`, one `mjpeg` "video" stream, no duration |
| A renamed JPEG, a GIF, an MP3 with cover art, an HLS playlist, with `-format_whitelist mov,matroska` | exit 1, "Format not on whitelist" |
| A text file; an MP4 cut off before its index (`moov` at the end) | exit 1, "moov atom not found" |
| An MP4 with its index first, cut to half its bytes | exit 0, and the header still reports 60 seconds; `-count_packets` reads 882 of 1800 packets |
| An MP4 with sound only | the conversion exits 1, "matches no streams" |

Measured on 6.1.1 with the commands as written above — `-format_whitelist mov`
with nothing else beside it, and the codec whitelist:

| Input | Result |
|---|---|
| A rotated HEVC `.mov`, a 10-bit HLG-tagged HEVC `.mov`, an H.264 `.mp4`, one without sound, one with a timecode track | exit 0; both documents in the shapes `apps/api/src/library/videos.rules.test.ts` holds (the rotation as `side_data_list: [{ "rotation": 90 }]`, the packet document with `side_data_list: [{}]`; a timecode track has `codec_type` `data` and no `codec_name`) |
| A renamed JPEG; a playlist named `.m3u8` | exit 1, "Format not on whitelist 'mov'"; prints `{}` |
| A text file | exit 1, "Invalid data found when processing input" (5.1.9 with `mov,matroska`: "moov atom not found"); prints `{}` |
| A playlist under another name (an upload's input is named `input`) | exit 1, "Not detecting m3u8/hls with non standard extension"; 6.1.1 reads a file as a playlist only when its name ends in `.m3u8`. Without `-format_whitelist`, a `.m3u8` playlist naming a `.ts` beside it opens that file; with it, it does not (a named pipe in its place shows it) |
| An MP4 with its index first, cut to half its bytes | exit 0; 29 of 60 packets counted |
| An MP4 with sound only | exit 0; no video stream, nothing for `-select_streams v:0` to count |
| An AVIF still (ffmpeg 6.0 and later write one; 5.1.9 does not, so the samples carry a 422-byte one 6.1.1 made) | read as the MOV family with one `av1` stream and no length when the codec whitelist is left out; under it, exit 1, "Codec (libdav1d) not on whitelist": the allowlist refuses it, not the rule on a missing length. No HEIC was tried: 6.1.1 has no writer for one |
| A `.mov` whose video track's data reference is a Macintosh alias record naming a file beside it (made by rewriting the `dref` box of a file ffmpeg wrote) | exit 0, "Skipped opening external track … Set enable_drefs to allow this": the MOV reader leaves an external reference unfollowed by default (`-enable_drefs` 0, `-use_absolute_path` 0), which the converter never changes; with `-enable_drefs 1` it opens the named file (a named pipe in its place shows it) |
| An MPEG-4 Part 2 video; an H.264 video with MP3 sound; an H.264 video with sound followed by cover art in MJPEG, or by a second sound in MP3 | exit 1, "Codec (mpeg4) not on whitelist 'h264,hevc,aac'" (`mjpeg`, `mp3float`), printing `{` or `{}` and no field of a stream. Without the codec whitelist each reads in full, exit 0 |

**The codec whitelist.** `-codec_whitelist` names decoders, given before the
input. For the three codecs the app takes the decoder's name is the codec's name
ffprobe prints (`h264`, `hevc`, `aac`); it is not so for every codec — MP3's
decoder is `mp3float`, AV1's `libdav1d` — so the list is written as decoder
names. ffprobe opens a decoder for every stream of a file, not only the one
`-select_streams` names, and stops with exit 1 when one is not on the list: a
file any of whose streams has a decoder off the list is refused whole. A stream
no decoder reads — a data track such as a timecode, or the metadata tracks an
iPhone writes — is skipped and does not stop it. ffmpeg, given the same list,
refuses only a decoder it must open for a stream it converts: it converts the
files with cover art and with a second MP3 sound (the converter never gets them,
since ffprobe refused them first). Given the conversion's own arguments, 5.1.9
in the server image and 6.1.1 both refuse an MPEG-4 Part 2 video and an H.264
video with MP3 sound, "Codec (mpeg4) not on whitelist 'h264,hevc,aac'" (and
`mp3float`), 5.1.9 with exit 1, and `convert` answers `refused`; 6.1.1 leaves no
output file, 5.1.9 an empty one, made before it opens the decoder, which the
conversion job removes with the upload's folder. An HEVC video converts. A newer
ffmpeg may decode a track that 5.1.9 and 6.1.1 skip: 7.1 decodes APAC, the
spatial sound an iPhone 16 records beside its AAC sound, and would then refuse
such files until the list names it — read in its release notes, not measured; an
upgrade of ffmpeg re-runs these tests.

The converter takes a status other than 0, from ffprobe ending by itself, as the
file refused: it hands the rules an empty document, and they answer
`not_a_video`. So it takes a crash — ffprobe or ffmpeg ended by `SIGSEGV`,
`SIGABRT`, `SIGBUS`, `SIGFPE` or `SIGILL`, what a decoder gives on a crafted or
damaged file — and names the signal in its answer, so that the caller can log a
likely attack apart from an ordinary refusal: the probe's documents are empty,
the conversion is refused. A program that could not be started, one killed at
its limit or cancelled, one any other signal ended (`SIGKILL` from the kernel
when memory runs out, `SIGTERM`), or one whose output broke off, is a failure
of the converter, not a verdict on the file.

A file is a usable video only when: the exit status is 0; `format.format_name`
starts with `mov,`; the first video stream — the one `-select_streams v:0`
counts and `-map 0:v:0` converts — is not an attached picture
(`disposition.attached_pic` 0) and is H.264 or HEVC; the first sound, if there
is one, is AAC; `format.duration` (a string) parses to more than 0; and
`nb_read_packets` equals `nb_frames`. The duration in the header cannot be
trusted alone, as the cut file shows.

## The conversion

Ran exactly so (with `-loglevel info -benchmark` added to measure):

```
ffmpeg -nostdin -hide_banner -loglevel error -xerror -y -protocol_whitelist file -format_whitelist mov,matroska -i IN -t 61 \
 -map 0:v:0 -map '0:a:0?' -sn -dn -map_metadata -1 -map_chapters -1 \
 -vf "scale=w='if(lt(iw,ih),2*trunc(min(720,iw)/2),-2)':h='if(lt(iw,ih),-2,2*trunc(min(720,ih)/2))',format=yuv420p" -fpsmax 30 \
 -c:v libx264 -preset veryfast -crf 23 -maxrate 3M -bufsize 6M -profile:v high -pix_fmt yuv420p \
 -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
 -c:a aac -b:a 128k -ac 2 -movflags +faststart -f mp4 OUT
```

The converter runs it through `/usr/bin/nice -n 10`, in the input's folder,
with `-format_whitelist mov -codec_whitelist h264,hevc,aac` in place of
`-format_whitelist mov,matroska`, and with 2 threads: `-threads 2` before `-i`
for decoding, `-filter_threads 2`, and `-threads 2` after it for encoding. 6.1.1
accepts all three.

Rotation is applied by ffmpeg's default. When ffprobe reports `color_transfer`
as `arib-std-b67` or `smpte2084` (an HDR recording), `,format=yuv420p` in `-vf`
is replaced by:

```
,zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p
```

Every output read back as H.264 High, `yuv420p`, 30 frames a second, 60.00
seconds, AAC-LC stereo, the index (`moov`) before the data, no rotation left.

| Input, 60 seconds | Time | Output |
|---|---|---|
| 1080p30 HEVC 8-bit, 8.2 Mbit/s, `.mov`, rotated, 61.6 MB | 12 to 14 s | 9.4 MB, 720×1280 |
| 4K30 HEVC 10-bit with HLG tags, 23.4 Mbit/s, 175.3 MB, tone-mapped | 33 to 35 s | 6.0 MB, 1280×720; 541 MB of memory at the peak |
| 1080p30 H.264, 17.2 Mbit/s, `.mp4`, 128.8 MB | 12 s | 10.1 MB, 1280×720; 208 MB of memory at the peak |
| 1080p30 H.264 with heavy noise, 130.4 MB | 17 s | 19.9 MB |

In the server image, under the server's limits (`--memory 1g --memory-swap 1g
--pids-limit 256 --init`, with `--ulimit core=0 --cap-drop ALL`), the converter
itself, started by Node in the container, probed and converted a 60-second 4K30
10-bit HEVC with HLG tags, 99 MB, made there by the image's ffmpeg, tone-mapped.
Twice, 25.5 and 25.7 seconds; the container's `memory.peak`, Node included, was
422,596,608 and 415,506,432 bytes (at most 403 MiB, 423 MB), its processes and
threads at 17, with no out-of-memory event; the output was 5.8 MB. The same at
60 frames a second, 91 MB, took 44.1 seconds and peaked lower, at 418,041,856
bytes and 17 tasks: between these two rates the rate added time, not memory (the
rules accept up to 240, which was not tried). The Node there was a script that
loads the converter, not the whole server, whose own routes and connections take
memory besides, not measured; the Compose test's floor for the server's memory,
512 MiB, is the 4K30 peak and a quarter more, rounded up. A 10-second sample of
the same kind peaked at 418 MB and 18 tasks; a probe of it, alone, ran 4 or
fewer, on 16 processors. The 541 MB above was ffmpeg's process alone, run
without the converter's `-threads 2`.

With `-preset medium` the same inputs took 18 to 41 seconds and gave outputs 10
to 25 percent larger than with `veryfast`. A clip without sound, one at 60
frames a second and one of 320×240 each converted (60 became 30; the small one
was not enlarged). Without `-xerror` the half-cut file converted to a
29-second output with exit 0; with it the conversion exits 1.

On 6.1.1 (2026-12-17, 1-second samples): each conversion took under 0.6
seconds, the probes and the read-back of its output included; the rotated
1280×800 HEVC came out 720×1152 with no rotation left; 60
frames a second came out at 30; 640×360 and 320×240 were not enlarged; the
70-second input came out at 61 seconds. `-metadata:s:v rotate=` no longer writes
a rotation from 6.0 on; the samples use `-display_rotation 90` there and the
metadata on 5.1.9.

The command tags every output `bt709` and ends its filters in 8-bit, whichever
way the tones are mapped: the HLG sample converted without the tone mapping
reads back exactly as with it (`yuv420p`, `bt709` transfer, primaries and colour
space). Only the picture tells them apart: the mean brightness of the first
frame was about 113 with the tone mapping and 125 without.

Exit statuses that differ from 5.1.9's 1: a file with sound only, "Stream map
'0:v:0' matches no streams", exits 234; the half-cut file, under `-xerror`,
exits 183. Any status but 0 is a refusal, as before.

Not verified: that the tone-mapped picture looks right (the input only carried
HLG tags; Dolby Vision and PQ recordings were not tried); that `-xerror` accepts
every real phone file.

## Running it on files from users

ffmpeg's documentation has no guide for untrusted input. What the options and
the measurements support: the protocol, format and codec whitelists, `-nostdin`
for ffmpeg, `-t`, a time limit on the started program — the converter starts
each program as the leader of a process group of its own and kills the whole
group, so a process the program started dies with it — a lowered priority, the
external data references left unfollowed, an unprivileged user, and file paths
the server makes itself, never from a name a user sent. The server's container
adds limits on its memory, with no swap beyond it, and on its number of
processes and threads, a core-file limit of 0, so a program that crashes leaves
no copy of its memory on disk, and an init process that reaps what a killed
program started (`deploy/compose.yaml`). The 5.1.9 build refused an HLS
playlist naming `file:///etc/passwd`.

## What phones record (from documentation, no device tested)

- iPhone: `.mov`, HEVC by default, 30 frames a second, stored landscape with a
  rotation, HDR on supported models. Per minute, by the phone's own settings
  text as secondary sources quote it: HEVC 1080p30 about 60 MB, 4K30 about
  170 MB, 4K60 about 400 MB; H.264 1080p30 about 130 MB, 4K30 about 350 MB.
- Samsung: HEVC by default on the S23; HEVC HDR at 12 Mbit/s for 1080p30
  (about 90 MB a minute) and 35 Mbit/s for 4K30 (about 263 MB a minute).
- In a browser, a file's type is sent as the request's content type when the
  file is the whole body: `.mp4` gives `video/mp4`, `.mov` `video/quicktime`,
  `.3gp` `video/3gpp`, an unknown extension none (measured in Chromium 153).
- What iOS Safari hands a page from the photo library or its own camera option
  was read in WebKit's source and bug reports, not on a device: the library
  pick is in a "compatible" form and the page's camera option records at medium
  quality.

Sources: support.apple.com/en-us/116944; support.apple.com/en-us/125089;
developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices;
developer.android.com/media/platform/supported-formats;
developer.samsung.com/mobile/apv.html; caniuse.com/mpeg4;
developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs;
support.mozilla.org/en-US/kb/audio-and-video-firefox;
ffmpeg.org/ffmpeg-formats.html; ffmpeg.org/ffmpeg-protocols.html;
ffmpeg.org/security.html.
