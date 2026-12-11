# ffmpeg and ffprobe: converting uploaded videos

Read and measured on 2026-12-11 for the `exercise-library` feature, in a
throwaway `node:24-slim` container (Debian 12, ffmpeg 5.1.9-0+deb12u1) held to
two processor cores of an Intel Core Ultra 7 366H. **Every input was made with
ffmpeg itself (`testsrc2` and a sine tone); no file from a real phone was
tested.** A small hosted machine is likely slower than these cores; that was not
measured.

## The package

- `apt-get install --no-install-recommends ffmpeg` on Debian 12 installs 200
  packages and adds 467 MB to the image (apt reported 481 MB).
- The build has `libx264`, the native `aac` encoder, an `hevc` decoder, and the
  `zscale` and `tonemap` filters.
- The build is GPL-2+ (`--enable-gpl`). The app only starts the program.

## Reading a file before converting

```
ffprobe -v error -protocol_whitelist file -format_whitelist mov,matroska -show_entries "format=format_name,duration,size,probe_score:stream=index,codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,nb_frames,duration,color_transfer:stream_disposition=attached_pic:stream_side_data=rotation" -of json IN
ffprobe -v error -protocol_whitelist file -format_whitelist mov,matroska -select_streams v:0 -count_packets -show_entries stream=nb_read_packets,nb_frames,duration -of json IN
```

The second command took 0.05 seconds on a 60-second file. Observed:

| Input | Result |
|---|---|
| A JPEG renamed to `.mp4`, without `-format_whitelist` | exit 0, format `jpeg_pipe`, one `mjpeg` "video" stream, no duration |
| A renamed JPEG, a GIF, an MP3 with cover art, an HLS playlist, with `-format_whitelist mov,matroska` | exit 1, "Format not on whitelist" |
| A text file; an MP4 cut off before its index (`moov` at the end) | exit 1, "moov atom not found" |
| An MP4 with its index first, cut to half its bytes | exit 0, and the header still reports 60 seconds; `-count_packets` reads 882 of 1800 packets |
| An MP4 with sound only | the conversion exits 1, "matches no streams" |

The `exercise-library` design accepts the MP4 and MOV family only and passes `-format_whitelist mov`; that narrower list was not run, the measurements above used `mov,matroska`.

A file is a usable video only when: the exit status is 0; `format.format_name`
starts with `mov,` or `matroska,`; there is a stream whose `codec_type` is
`video` and whose `disposition.attached_pic` is 0; `format.duration` (a string)
parses to more than 0; and `nb_read_packets` equals `nb_frames`. The duration in
the header cannot be trusted alone, as the cut file shows.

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

With `-preset medium` the same inputs took 18 to 41 seconds and gave outputs 10
to 25 percent larger than with `veryfast`. A clip without sound, one at 60
frames a second and one of 320×240 each converted (60 became 30; the small one
was not enlarged). Without `-xerror` the half-cut file converted to a
29-second output with exit 0; with it the conversion exits 1.

Not verified: that the tone-mapped picture looks right (the input only carried
HLG tags; Dolby Vision and PQ recordings were not tried); that `-xerror` accepts
every real phone file.

## Running it on files from users

ffmpeg's documentation has no guide for untrusted input. What the options and
the measurements support: both whitelists, `-nostdin`, `-t`, a time limit on the
started program, an unprivileged user, and file paths the server makes itself,
never from a name a user sent. The 5.1.9 build refused an HLS playlist naming
`file:///etc/passwd`.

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
