# Caddy 2: limits on a request's body

Read on 2026-12-11 for the `exercise-library` feature, in Caddy's own
documentation, twice: by the Research run and by the design's stack review. The
pages were read through a fetch that summarises a page, so a quoted phrase is
that fetch's extraction. Nothing here was run: no proxy configuration exists in
the repository yet. `caddy validate` and the container check are the first runs.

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
