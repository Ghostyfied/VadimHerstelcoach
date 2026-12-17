# Caddy 2: limits on a request's body

Read on 2026-12-11 for the `exercise-library` feature, in Caddy's own
documentation, twice: by the Research run and by the design's stack review. The
pages were read through a fetch that summarises a page, so a quoted phrase is
that fetch's extraction. The sections below record what was read, before any
proxy configuration existed. What the configuration in `deploy/proxy/Caddyfile`
then did when it ran is the last section, "As run on Caddy 2.11.9": measured by
Task 36 with throwaway proxies, and by Task 39's container check on the local
stack.

## The server's timeouts (global options, `servers { timeouts { … } }`)

caddyserver.com/docs/caddyfile/options

- `read_header` — the time to read a request's headers.
- `read_body` — "a hard limit on the whole upload": the time to read a whole
  body. It holds for the whole server, not per path.
- `read_body_idle <duration> [<min_rate>]` — "sets how long a read from a
  client's upload may stall before the connection is aborted". It starts again
  after each successful read, defaults to 1 minute, and takes an optional
  minimum rate. When both are set, `read_body` caps how far it can extend the
  deadline.
- `write_idle` — the same for writing an answer; it also defaults to 1 minute.
- `idle` — the time a kept-alive connection may wait for its next request.

A per-path `timeouts` directive exists and is marked experimental
(caddyserver.com/docs/caddyfile/directives/timeouts); it replaces the idle
timeout for matching requests, and the server's `read_body` still caps a body.
A whole-body limit can therefore not be set for one path only.

At `read_body 30s`, a 500-megabyte body needs about 130 megabits a second.

## The size of a body

caddyserver.com/docs/caddyfile/directives/request_body

- `request_body [<matcher>] { max_size <size> }` limits a body's size for the
  requests the matcher selects. A declared `Content-Length` over the limit "is
  rejected with HTTP status 413 right away"; a body with no declared length is
  answered 413 when it passes the limit.
- Sizes are read as go-humanize sizes: `KB` is 1,000 bytes and `KiB` is 1,024.
  The app's own limits are in units of 1,024, so the proxy's are written
  `100KiB` and `500MiB`.

## Passing a body on

caddyserver.com/docs/caddyfile/directives/reverse_proxy

- `reverse_proxy` buffers a request's body only when `request_buffers` is set;
  without it the body is passed on as it arrives. The page does not say so in
  those words; it follows from the option being off by default.

## After an early 413

RFC 9110, section 15.5.14: a server may close the connection after answering
413. A browser that is still sending then commonly reports a network error, not
the 413. The web app therefore asks before it sends (the check route) and
compares the file's size itself.

## As run on Caddy 2.11.9

The image's `caddy:2` was v2.11.9 on 2026-12-17. The Caddyfile's server
`timeouts` are `read_header 10s`, `read_body 30m`, `read_body_idle 1m 1024`,
`write_idle 1m`, `idle 2m`; two `request_body` limits, `500MiB` for a `PUT` on
the upload route's path and `100KiB` for every other request. `caddy:2` is not
pinned to a patch release, so the container check is what shows that a later
Caddy still reads these as below.

- **`caddy validate`** accepted the configuration, every option above among
  them, and printed `Valid configuration` with no warning (the proxy image's
  build, run without its cache in the container check).
- **The rate of `read_body_idle`.** With a minimum rate, the minute is not a
  plain idle limit: each read moves the deadline on by the bytes read divided
  by the rate, so a body sent below 1,024 bytes a second falls behind and is
  ended once it is a minute behind — after about 60 / (1 − rate / 1,024)
  seconds. Measured through the local stack's proxy on the upload route,
  signed in: a drip of 100 bytes a second ended at 66.5 seconds, one of 500 at
  116.8 seconds. The client was answered `HTTP/1.1 499` with no body, and the
  server saw its request aborted (`AbortError`, logged as a 500 after 66,467
  and 116,841 ms). So only a drip up to about 500 bytes a second is ended
  within two minutes; closer to 1,024 bytes a second it lasts longer, up to
  `read_body`'s 30 minutes, holding one of the server's two upload places
  meanwhile. Task 36 recorded a dripped body on `/api` ended near 66 seconds
  behind a stand-in server, and its decision gives the drip as 200 bytes a
  second; by the rule above 200 bytes a second ends at about 75 seconds, and
  66 seconds fits about 100 bytes a second, as measured here, so that rate is
  likely mistaken (Task 36's own commit records the time, not the rate).
- **A body that stops.** 100,000 bytes and then silence: the server's request
  was ended 60.0 seconds after the last byte (`AbortError`, a 500 after 60,007
  ms). The client was told nothing until it wrote again, at 90 seconds; the
  server's 500 then arrived and the connection ended.
- **An honest slow upload goes on.** A video of 814,045 bytes sent in three
  parts, 50 seconds apart — 100 seconds in all, about 8 KB a second on average
  — was answered 202 and converted. Task 36's stand-in measured uploads at
  50 KB/s, at 50 KB/s with a 55-second stall, and at 2 KB/s and 900 B/s for
  100 seconds, all completed.
- **No read timeout per route.** Caddy 2.11.9 has no read timeout inside
  `request_body`; the server-wide `read_body` and `read_body_idle` are the only
  ones, so the upload route and every other route share them (Task 36).
- **The `path` matcher ignores case.** Caddy's `path` matched a case variant of
  the upload's path, which the server, routing case-sensitively, treats as an
  ordinary request (Task 36). The Caddyfile therefore matches with
  `path_regexp`, which is case-sensitive: in the container check a `PUT` of
  101 KiB to `/api/Exercises/<id>/video-upload` or
  `/api/exercises/<id>/VIDEO-UPLOAD` was refused with 413, as a `POST` of
  101 KiB to the upload's own path, a `PUT` of 101 KiB to another `/api` path
  and a JSON body of 103,560 bytes were. None of them reached the server: its
  log has no line for them. A `PUT` of 150,000 bytes to the upload's path
  passed the proxy and was answered by the server (415, not a video).
- **Caddy's own refusals** — a 413, like the 502 when the server is down —
  carry `Server: Caddy`, an empty body, and none of the site's security
  headers.
- **A body is passed on when it starts.** A signed-out `PUT` to the upload's
  path declaring 524,288,000 bytes (500 MiB) got no answer while no byte of its
  body was sent — for 1 second in one try and 3 in the other, after which the
  client sent its first bytes; how long Caddy would hold such a request was
  not measured. After its first byte, the server's 401 arrived at once with
  `Connection: close`, and the connection ended, the rest of the body never
  sent. The server logged only the request's line (401, 0 ms) and no upload
  line. Caddy holds the request until its body begins. Inferred, not
  measured: a browser, which sends the body at once, meets no delay from
  this.
- **`write_idle 1m` and a reader.** A reader that took the first 32 KB of a
  23.4 MB video file and then read nothing: the server's open file was closed
  about 60 seconds later, and Caddy logged `aborting with incomplete response`.
  Reading again at 90 seconds, the reader got only what the sockets held,
  3.4 MB, and then the end of the connection. A reader that stopped for 50
  seconds after each 2 MB, twice, received the whole file. Both readers ran
  inside the stack's network: through Docker Desktop's published port the
  whole file was taken at once, so a stalled reader there never held the
  server's file.
- **A paused video plays on.** In Chromium a video paused for 75 seconds
  played on when started again. Chromium ended its own paused request after
  about 15 seconds, before Caddy's minute, and asked for the rest with a new
  range request (`bytes=3145728-`, answered 206) when it was started again.

