# YouTube and Vimeo embedded players

Checked 2026-12-16 for `exercise-library` (its `spec.md`, Research findings, holds the probe details).

- **Embedding addresses.** YouTube: `https://www.youtube-nocookie.com/embed/<id>` (privacy-enhanced mode, support.google.com/youtube/answer/171780). Vimeo: `https://player.vimeo.com/video/<id>`, with `?h=<hash>` first for an unlisted video (help.vimeo.com, article 12426470858001) and `dnt=1` to stop the player's analytics (article 12426260232977).
- **Referrer.** YouTube blocks playback with "Error 153" when the frame request carries no `Referer` (developers.google.com/youtube/terms/required-minimum-functionality). A page sent with `Referrer-Policy: no-referrer` must give the iframe `referrerpolicy="strict-origin-when-cross-origin"`; probed in Chromium, this sends the origin only and the player loads. Vimeo's domain-restricted embeds also read the referrer (article 35817429341457).
- **Content security policy.** `frame-src https://www.youtube-nocookie.com https://player.vimeo.com` is enough for both players; what loads inside the frame is under the provider's own policy.
- **Autoplay after a tap.** Needs `allow="autoplay"` on the iframe (developer.chrome.com/blog/autoplay); Safari and iOS allow muted autoplay only (Vimeo article 29677068222737), and in headless Chromium neither player started on its own. Expect the player's own play control to be tapped.
- **Link forms naming one video.** YouTube: `watch?v=`, `youtu.be/`, `shorts/`, `live/`, `embed/`, on `www.`, `m.` and `music.`; ids are 11 characters of `[A-Za-z0-9_-]` by convention. Vimeo: `vimeo.com/<id>`, `vimeo.com/<id>/<hash>`, `vimeo.com/channels/<name>/<id>`, `player.vimeo.com/video/<id>?h=<hash>`; showcases and bare channels are not one video.
