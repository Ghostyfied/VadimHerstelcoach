# Placing a YouTube or Vimeo player in a page

Read on 2026-12-11 for the `exercise-library` feature. "Probe" marks a call to
the site's public oEmbed address or a run in Chromium 153; everything else names
its page.

## YouTube

- **Address forms of one video** that YouTube's oEmbed address answered with
  200 (probe): `www.youtube.com/watch?v=<id>`, `youtu.be/<id>` (also with `si`
  and `t`), `/shorts/<id>`, `/live/<id>`, `m.youtube.com/watch?v=<id>` (also
  with `list=`), `music.youtube.com/watch?v=<id>`. No official list exists.
- **The id** is exactly 11 characters (developers.google.com/youtube/iframe_api_reference,
  error 2). The characters `A–Z a–z 0–9 _ -` are convention, not documented.
- **The player's address:** `https://www.youtube.com/embed/<id>`, or on the
  privacy-enhanced host `https://www.youtube-nocookie.com/embed/<id>`, which
  keeps a view from influencing recommendations and makes advertising
  non-personalised (support.google.com/youtube/answer/171780). The frame itself
  still loads from `www.youtube.com`, `i.ytimg.com`, `yt3.ggpht.com` and
  `www.gstatic.com` (probe); that is inside the frame, under YouTube's own
  policy, not the embedding page's.
- **The embedding page's policy** needs only `frame-src https://www.youtube-nocookie.com`
  for a plain frame.
- **The referrer.** An embedding page must send an HTTP `Referer` and not
  suppress it; `strict-origin-when-cross-origin` is recommended
  (developers.google.com/youtube/terms/required-minimum-functionality). Without
  it the player refuses with error 153.
- **A video that cannot be embedded:** the player itself shows why (errors 100,
  101, 150). The oEmbed address answered 404 for an unknown id and 400 for a
  malformed one, without a key (probe).
- **The frame's attributes** in YouTube's own oEmbed markup (probe):
  `allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"`,
  `referrerpolicy="strict-origin-when-cross-origin"`, `allowfullscreen`,
  `title`. The player must be at least 200 by 200 pixels and not be covered.

## Vimeo

- **Address forms** its oEmbed address answered with 200 (probe):
  `vimeo.com/<id>`, `vimeo.com/<id>/<hash>` (an unlisted video),
  `player.vimeo.com/video/<id>` with or without `?h=<hash>`,
  `vimeo.com/channels/<name>/<id>`. The id is a number.
- **The player's address:** `https://player.vimeo.com/video/<id>`, with
  `?h=<hash>` for an unlisted video — without it the player says the video does
  not exist (github.com/vimeo/player.js).
- **`dnt=1`** stops session data; four security cookies remain
  (help.vimeo.com/hc/en-us/articles/26080940921361).
- **Policy:** `frame-src https://player.vimeo.com`.
- **The referrer:** a video limited to certain websites refuses under
  `no-referrer` (help.vimeo.com/hc/en-us/articles/35817429341457). Vimeo's own
  markup carries `referrerpolicy="strict-origin-when-cross-origin"` (probe).

## The frame's own referrer setting, measured

In Chromium 153.0.8010.12, a page served with `Referrer-Policy: no-referrer`
and `Content-Security-Policy: default-src 'self'; frame-src <one host>; frame-ancestors 'none'`:

- a frame with `referrerpolicy="strict-origin-when-cross-origin"` sent
  `Referer: <the page's origin>/` to the other host;
- the same frame without the attribute sent no `Referer`;
- a frame from a host the policy does not name was refused, reported as a
  `frame-src` violation.

Not measured: Safari and Firefox; a real YouTube or Vimeo player.

## Privacy

A tracking cookie needs consent first under the Dutch Telecommunicatiewet
(article 11.7a). YouTube's privacy-enhanced host promises no personalisation,
not "no cookies"; Vimeo's `dnt=1` still sets four cookies; either way the
viewer's address reaches the site when the player loads. Whether these modes
remove the duty to ask consent was not established.
