<!-- Append new entries at top. Newest first. -->

## Parked findings (planning-quality)

- [2026-12-17] MEDIUM — A third "needs attention" signal (a running trajectory past its end date) goes beyond project.md's and the roadmap's "two signals"; record it as owner-approved and say so where the signals are listed (feature.md, What this feature is; decisions.md [2026-12-17][a] (3), (5); .ndf/project/project.md, Scope; .ndf/project/roadmap.md, client-overview)
- [2026-12-17] MEDIUM — The handled mark's item time: what a mark with no item shown carries; whether a future time or one older than the current handled time is accepted; millisecond browser time against microsecond stored times; whether an undone mark counts as "a newer mark" for undoing the one before (spec.md, Requirements 2–4, Success criteria, Brownfield notes)
- [2026-12-17] MEDIUM — Signals and open items for a client who is invited, withdrawn or deactivated with a running trajectory are not specified; "nothing logged" would fire for ever (spec.md, Requirements 5, 17; apps/api/src/access/membership.data.ts#clientsOf)
- [2026-12-17] MEDIUM — The honest-record list in `apps/api/test-support/source-rules.ts` that the spec extends does not exist on main; it is planned by `schema-and-training` — mark it as planned or make it a task here (spec.md, Requirement 22, Success criteria, Impact analysis)
- [2026-12-17] MEDIUM — Premises from the `schema-and-training` plan (kind E, its requirement 25's kind A training route, `edited_at`, pain per line) are unbuilt; re-check at the pre-Tasks checkpoint (spec.md, Requirements 1, 5, 16, 19, 20, Assumptions, Brownfield notes; .ndf/project/testing.md, Access matrix)
- [2026-12-17] MEDIUM — Requirement 11's "at most one trajectory not ended" is narrower than decision (5)'s "at most one running": it stops a team lining up the next trajectory; record it or widen it (spec.md, Requirement 11; decisions.md [2026-12-17][a] (5))
- [2026-12-17] LOW — `/settings` is the person's own settings page; the practice settings page needs its own address, and the Impact analysis should name the existing page (spec.md, Requirement 7, Impact analysis; apps/web/src/router.tsx)
- [2026-12-17] LOW — Requirement 6 cites Key rule 2 for the injected clock; that convention is testing.md's Test data conventions (spec.md, Requirement 6)
- [2026-12-17] LOW — No integration criterion covers the feed's paging (page size, order across pages) (spec.md, Requirement 19, Success criteria)
- [2026-12-17] LOW — Research findings cite the schema-and-training plan as "its design"/"its requirement 25" without the file paths; name `.ndf/active/schema-and-training/spec.md` and `design.md` once (spec.md, Research findings)
- [2026-12-17] LOW — Three Research findings end in a design conclusion (no SQL clock, the practice setting's own address, the feed's paging would be the first) (spec.md, Research findings)
- [2026-12-17] LOW — The error-code finding omits `unexpected`; the `Intl` probe used an instant where the Amsterdam and UTC days agree, so it shows no day boundary (spec.md, Research findings, Success criteria)
