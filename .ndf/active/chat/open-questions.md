<!-- Append new entries at top. Newest first. -->

## Parked findings (planning-quality)

- [2026-12-18] MEDIUM — The order of messages and "after"/"newer than the newest it holds" are undefined: name the ordering key and the tie rule (two messages at one time; a message stamped earlier but committed later) for the poll, open items and "reminded" (spec.md, Requirements 6, 7, 11, Success criteria, Assumptions)
- [2026-12-18] MEDIUM — The Chat tab's mark is under-specified: what "last had the conversation open" means for a message the open screen already showed, which route reads the mark on the client's other screens, and the callers of kind E, which `.ndf/project/testing.md` does not yet define (spec.md, Requirements 13, 17, Success criteria, Assumptions; .ndf/project/testing.md, Access matrix)
- [2026-12-18] MEDIUM — "Online now" boundary undefined (is 10:00 inside 09:00–10:00; may a time end at 24:00); the criterion tests only 09:30 and 10:30, not both sides of the boundary; say the server, not the web app, works out "online now" (spec.md, Requirements 14, 15, Success criteria; .ndf/project/testing.md, Quality evaluation criteria)
- [2026-12-18] MEDIUM — Quick replies still in scope in `docs/01-product-definition.md` section 4 and in the `chat` line of `.ndf/project/roadmap.md`; update the roadmap line and say whether the product document is noted or the decision is its record (docs/01-product-definition.md; .ndf/project/roadmap.md; decisions.md [2026-12-18][a] (1))
- [2026-12-18] MEDIUM — A module cycle waits for design: the reminder needs `overview`'s "nothing logged" signal while `overview` reads chat's messages; say where the signal rule or the reminder route lives so no provider imports `overview` (spec.md, Requirements 7, 9–12, Impact analysis, Brownfield notes; apps/api/test-support/source-rules.ts, `directions`)
- [2026-12-18] LOW — Domain words "conversation", "online hours", "reminder", "reminded" are not in conventions.md's Naming list, and the thread and the tab should share one word (spec.md; .ndf/project/conventions.md, Naming)
- [2026-12-18] LOW — "decision 17" and "decision 18" read like `decisions.md` entries; name the product definition (spec.md, Requirements 4, 14)
- [2026-12-18] LOW — No criterion for "saving replaces the whole week", the team's view of the hours, the sender's own message appearing at once, or critical path 4's "and back" and second-practitioner "handled"; 20 s around a 15 s poll is a tight margin (spec.md, Requirements 6, 15, 16, Success criteria)
- [2026-12-18] LOW — The unit of "characters" (2000 limit, 100-character preview) is not stated; it matters for emoji and a cut preview (spec.md, Requirements 2, 8)
- [2026-12-18] LOW — The invited-client open-item criterion needs a state only factories can reach (spec.md, Success criteria)
- [2026-12-18] LOW — "The client's screens gain a tab bar" does not say which screens (spec.md, Requirement 13)
- [2026-12-18] LOW — feature.md lists `exercise-library` as a dependency the chat does not use (feature.md, Depends on)
- [2026-12-18] LOW — Whether the team sees which past messages were reminders is not said (spec.md, Requirement 18)
- [2026-12-18] MEDIUM — Requirement 5's "looked up before any other check" reads as ahead of the access check; say "after the access check of requirement 17, before the checks of requirements 2, 4 and 12" (spec.md, Requirements 5, 17, Success criteria)
- [2026-12-18] MEDIUM — The scope of a send's id is unsaid: an id already used by a message of another client or organisation should be `conflict` with nothing stored and without revealing the other message (spec.md, Requirements 5, 19, Success criteria)
