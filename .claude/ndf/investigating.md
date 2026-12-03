# Grounding a design-intent claim

Read this before stating **why** the project is as it is — what was decided, deferred,
deliberately removed, or already rejected, and what a guard is there for. The trigger is
the claim, not the kind of session you are in. A decision you are making now needs no prior
record; this governs claims about intent the project already holds, wherever you state
them.

**Those claims are grounded in the `.ndf/` records, not the code.** Existence and shape
are grounded in the schema and type definitions, current behaviour in the code — but a
capability can be designed in and never built, built and then deliberately removed, or
refused with the refusal recorded only as a rejected alternative, and the implementation
looks the same in all three: the symbol is absent. A code read answers all three
confidently and identically, and is wrong in all three. **Absence in code is never evidence of
intent.**

`CLAUDE.md`'s `## Docs` lists where the artifacts are. Below is which of them answer a
*why*, and what `## Docs` does not reach.

## Which records answer a *why*

Three groups are easy to miss and are usually where the answer is.

**Superseded and resolved** — `decisions-archive.md`, `open-questions-resolved.md`.
Supersession and resolution *move* the entry out of the active file, so a removed,
refused, or reversed mechanism ends up here; reading only the active pair is how you
conclude "there is no record" about the class most likely to have one. On a project
migrated from v3, add
`.ndf/project/decisions.md.legacy` and `open-questions.md.legacy` — they survive the
flattening — plus any surviving `.ndf/project/decisions-archive.md`.

**Stated at project level** — the system description: a fact on a page under
`.ndf/project/architecture/` (or on the map) with a `Decided: feature-<slug> …` line under
it names the decision behind it; read that entry in the feature's `decisions.md`. A
`Decided: history/v5-lifted-legacy.md …` line names one of the decisions in
`.ndf/project/history/v5-lifted-legacy.md` — the cross-feature decisions and resolved
questions moved there by the v5 migration, each with its `Lifted from:` line; it is the
live record of those decisions, and an entry there carrying `**Superseded by:**` is
superseded like any archived entry. `project.md` holds active cross-feature open questions,
including anything deferred across features. Separately, `conventions.md` carries project conventions,
and `testing.md`'s Framework-trust section records deliberate non-coverage — the answer to "why is nothing
guarding this?"

**Consolidated away** — a feature with `consolidation-log.md` at its root had its
`spec.md` and `design.md` (or `cross-phase.md`) rewritten, and the originals plus the whole
`amendments/` tree moved into `history/v<N>-<date>/`. Read that log first: it is the live
index of what each pass folded, dropped, or superseded.

A refusal is usually not a record of its own: look in a decision's **Alternatives
considered** field and a design's **Approach options considered** section.

Archived features are in scope. The rule against loading them is a context-budget rule
for building, where an amendment reopens the folder first; shipped behaviour is
explained in the archive.

## Three traps that produce a confident wrong answer

- **An archived or resolved entry is superseded by construction.** Follow its
  `**Superseded by:**` / `**Resolved by:**` pointer, cite the current entry, and name the
  archived one only as history.
- **An active entry may be superseded too** — the move can lag. Check its body for a
  supersession marker before treating it as current.
- **Anything under `history/` is a stale snapshot** with no marker saying so, so a search
  cannot tell it from a live artifact. Cite it only to describe what changed — except
  `.ndf/project/history/v5-lifted-legacy.md`, the live record of the decisions it holds.

## The bar

Read the entries your search lands in *whole*, including the mechanism they describe —
matching on what an entry actually scopes, never on a label or slug resembling your term.
A closing sentence quoted without the mechanism under it is not a citation.

Cite the record: the file, plus the entry's header verbatim — a decision's
`[YYYY-MM-DD]` with its `[<seq>]` letter if it carries one (migrated entries use
`[YYYY-MM-DD<suffix>]`), an open question's status header plus its title (`[OPEN]`,
`[DEFERRED]`, and on migrated projects `[RESOLVED]` / `[CLOSED]` / `[WITHDRAWN]`), or the
section heading of a spec, design, or project-level entry. **You cannot cite what you
have not read.**

**An absence claim needs the same grounding as a positive one.** "That was never
intended", "there is no reason for this", "that was an oversight" are hard claims about
the records, not safe defaults — and they are the ones that go wrong. Scale the search to
what the claim carries: a passing remark is covered by the feature's own records; an
assertion something will be built on needs the three groups above. A search that returns
nothing *is* a completed search — say what you read and put it as a hypothesis to
confirm. What is not allowed is skipping the search and calling the guess an inference.

**Sources outside `.ndf/` count when named as such.** What the human tells you this
session is citable — cite them and what they said. On a project that adopted this
framework late, pre-adoption intent may exist only in a decision record, a commit
message, or a code comment; cite it, and say it sits outside `.ndf/`.

**A delegated read counts once you have opened the entry it named.** Have the subagent
return the path and header, then re-open that entry. An unchecked summary is inference.

## When the record and the code disagree

That is a finding, not a tie to break. Report both — what was intended, what is
implemented — and say which one your conclusion depends on. If it matters beyond the
question you were asked, file it as an `[OPEN]` entry tagged
`[affects: feature-<slug>]` in the active feature's `open-questions.md`, or in `.ndf/project/`'s cross-feature open questions when no feature
is active. Never write into an archived folder.
