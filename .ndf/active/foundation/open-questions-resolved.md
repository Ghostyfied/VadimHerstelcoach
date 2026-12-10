<!-- Open questions that a decision resolved, moved here from open-questions.md. Newest first. -->

## [OPEN] Nothing keeps a value out of an error's message, which the answer carries [affects: phase-skeleton, phase-sign-in, phase-people-and-teams]

**Author:** /implement (ghosty session)
`onError` answers a thrown `AppError` with its code, its status and its own `message` (`apps/api/src/http/create-app.ts`). `.ndf/project/conventions.md` (Error handling) says the message is for logs and developers and is never shown to a user; it does not say the message is a fixed text. A later route that builds a message from a name or another value of a record would put that value into the answer, past the allow-list of Key rule 2. security-reviewer raised this on `[foundation/skeleton][task-9]` and suggested a line in the conventions — an error's message is a fixed text — and, optionally, a source rule that refuses a template literal in a `new …Error(` call under `apps/api/src`. Neither is in the plan. Every message in the code today is a fixed text. To decide when Task 12 opens, with the other open question on the source rules; Task 12's test plan points here.
**Resolved by:** [2026-12-08][l] — K2 correction: phase-skeleton design.md, spec.md, tasks.md and conventions.md — two more source rules, by the owner's ruling

## [OPEN] Nothing stops a cast to the application pool's type outside the tests [affects: phase-skeleton]

**Author:** /implement (ghosty session)
`createDatabase` takes only `AppPool`, the type `createAppPool` returns, so the owner role's pool does not type-check there (`decisions.md`, entry [2026-12-08][a]). A cast (`as AppPool`) defeats that. Today the casts are the one in `createAppPool` itself, which is what makes the type, and those in test files, which need pools of other sizes. security-reviewer suggested, on its re-check of `[foundation/skeleton][task-7]`, that the source rules also refuse `as AppPool` outside `pool.ts` and the tests; the design's source rules do not name it. To decide when Task 12 opens; Task 12's test plan points here.
**Resolved by:** [2026-12-08][l] — K2 correction: phase-skeleton design.md, spec.md, tasks.md and conventions.md — two more source rules, by the owner's ruling
