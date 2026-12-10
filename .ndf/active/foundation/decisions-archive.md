<!-- Decisions that a later decision superseded, moved here from decisions.md. Newest first. -->

## [2026-12-10][r] — The owner rules: a task's implementer may replace `.env.example`, without reading it [affects: phase-sign-in, phase-people-and-teams, phase-hosting]

**Author:** ghosty
**Decision.** Where a task's file list names `.env.example`, its implementer replaces the file: it deletes it and writes it anew from the local values in `apps/api/test-support/local-settings.ts` and the settings the task adds, and never reads or displays it. This holds for `.env.example` only. `.env`, which holds a machine's own settings, stays out of every agent's reach, for reading and for writing.
**Rationale.** The project's settings refuse an agent's read of any `.env` file, and /implement had kept from writing them too. Task 2 of `sign-in` adds settings to `.env.example`, so the question had to be put. The file holds made-up local values and no secret, and `apps/api/src/env-example.test.ts` compares what it holds with the code, so a wrong write fails the task. The owner chose this over pasting the lines in by hand.
**Alternatives considered.** The owner pastes the lines the implementer names, and the task is checked and committed after that — which pauses every task that adds a setting.
**Impact.** Tasks whose file list names `.env.example` (Task 2 of `sign-in`; any later one). After such a task a developer's own `.env` lacks the new settings until they copy the example again or add the lines; /implement tells the owner which lines when that happens.
**Open questions created.** none
**Superseded by:** [2026-12-11][a] — The owner writes `.env.example`: the project's permission rule refuses an agent's write to it
