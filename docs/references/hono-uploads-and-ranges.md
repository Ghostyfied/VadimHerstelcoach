# Large request bodies and partial file answers on Hono with @hono/node-server

Read in the installed source and measured on 2026-12-11 for the
`exercise-library` feature: hono 4.13.23, @hono/node-server 2.1.11, Node.js
24.23.0, Playwright 1.63.0 with Chromium 153.0.8010.12.

## Receiving

- `c.req.raw.body` is a web stream that pulls one chunk at a time from the
  socket (`newRequestFromIncoming`): nothing is buffered. Writing a 200 MB body
  to disk through `Readable.fromWeb(…)` and `pipeline` raised the process's
  memory from 72 to 140 MB; `arrayBuffer()` on the same body raised it by
  397 MB.
- `c.req.parseBody()` reads the whole body into memory before it parses a
  multipart form: a 200 MB file raised memory by 1,016 MB. Only a request whose
  body is the file itself can be written to disk as it arrives.
- Middleware added with `app.use` runs before any route's own middleware, in
  the order it was added; a larger `bodyLimit` on one route still got the
  global 413. `except(condition, middleware)` from `hono/combine`, with a path
  or a function of the context as the condition, let the one route through
  while the others stayed limited.
- `bodyLimit` compares a declared `Content-Length` with its limit and buffers a
  body sent without one; it never counts a stream as it is written. A handler
  that writes to disk counts the bytes itself.
- A browser sends a file given as `body` with `Content-Type` set to the file's
  type and a `Content-Length`; a file of unknown type has no `Content-Type`.
- `fetch` reports no upload progress; `XMLHttpRequest`'s `upload.onprogress`
  fired.
- An upload broken off at 5 of 50 MB: `c.req.raw.signal` fired `abort` and the
  write failed with `ECONNRESET` within 2 milliseconds; the 5 MB written stayed
  on disk until the handler removed it.
- A 413 sent before the body was read reached the page as 413, with `fetch`
  and with `XMLHttpRequest` (on the same machine only).
- A body the handler leaves unread is drained up to 64 MB or 500 milliseconds,
  then the connection is closed (`drainIncoming`).
- Node's `requestTimeout`, 300 seconds by default, covers the whole request,
  body included; with 2 seconds the client got 408 and the handler saw an
  abort. `serve()` in `apps/api/src/server.ts` passes no `serverOptions`.

## Answering with part of a file

- hono itself has no code for `Range`. @hono/node-server's `serveStatic`
  answers a single range with 206, `Content-Range`, `Content-Length` and
  `Accept-Ranges`, and 416 with `bytes */<size>` for one outside the file. It
  sends no `Accept-Ranges` on an answer without a range, has no `ETag` or
  `If-Range`, and answers a request for several ranges with the whole file
  as 206.
- A handler can answer a range itself:
  `c.body(Readable.toWeb(createReadStream(path, { start, end })), 206)`; the
  listener waits for the socket to drain and cancels the read when the client
  goes away.

## Playwright 1.63.0, Chromium 153

- `page.on('request')` fires for a request that `page.route()` answers with
  `route.fulfill()`, a frame's document included: `request`, `response 200`,
  `requestfinished`.
- `canPlayType` answered "probably" for H.264 with AAC in MP4, for VP9 with
  Opus, VP8 with Vorbis and AV1, and "" for HEVC, in the default headless shell
  and with `channel: 'chromium'` alike.
