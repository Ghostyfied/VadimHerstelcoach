---
name: implement
description: >
  MUST BE USED for all source and test code changes — no exceptions except
  the hotfix protocol and /fast-lane. Runs implementation with automatic review gates at
  each step. Requires an approved task list in `.ndf/active/<slug>/tasks.md`
  or `.ndf/active/<slug>/amendments/a<NN>-<slug>/tasks.md`.
---

This command is the only sanctioned path for writing source or test code. The
exceptions are the hotfix protocol (see "Hotfix protocol" section at the end
of this file) for production emergencies, and `/fast-lane`, which the developer
types to change a value. There is no ad-hoc implementation path. If the user
asks for code changes without invoking /implement or /fast-lane, do not
comply — tell the user to run /planning, or /implement on a plan that exists;
for a change of a value alone they can type /fast-lane instead.

Before starting, confirm a plan exists for this task: derive the active feature
folder from the current branch (see "Branch derivation" below) and confirm the
corresponding `tasks.md` exists. For a flat feature, that's
`.ndf/active/<slug>/tasks.md`. For a per-phase branch of a phased
feature, that's the per-phase folder's `tasks.md` at
`.ndf/active/<slug>/phase-<phase-slug>/tasks.md` (legacy:
`.ndf/active/<slug>/phase-M-<phase-slug>/tasks.md` for features whose phases
were created under v4.0–v4.5.0) — phased features have NO feature-level
`tasks.md`; each phase owns its own. For an amendment, that's
`.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/tasks.md`. For a
hotfix, that's `.ndf/active/hotfix-<slug>/tasks.md`. On a per-phase
branch, if the per-phase folder's `tasks.md` is missing, stop and run /planning
first (the phase needs its per-phase /planning sub-invocation before
implementation — see METHODOLOGY's phased-features cadence).

**Slug and phase-slug identifiers — both shapes are recognised at runtime.**

- Feature shapes: bare slug (`feature/<slug>`, `.ndf/active/<slug>/`) OR legacy `<NNN>-<slug>` (`feature/<NNN>-<slug>`, `.ndf/active/<NNN>-<slug>/`). Throughout this file, `<slug>` refers to the canonical identifier — either form, read as the second segment of the branch verbatim. Path lookups using `$FEAT` (the branch's second segment) resolve correctly under both shapes.
- Per-phase shapes: slug-only (`phase-<phase-slug>/`, `feature/<slug>/phase-<phase-slug>`, `[<slug>/<phase-slug>][task-N]`, `feature-<slug>-phase-<phase-slug>-complete`) OR legacy M-prefixed (`phase-M-<phase-slug>/`, `feature/<slug>/phase-M-<phase-slug>`, `[<slug>/phase-M][task-N]`, `feature-<slug>-phase-M-complete`). Phase shape follows feature shape: within a feature, all phases use the same shape — fixed at first-phase materialization time. Throughout this file, `<phase-slug>` is the kebab-case phase slug from `meta.yml`'s `phases:` array entry; on a per-phase branch the third path segment is either `phase-<phase-slug>` or `phase-M-<phase-slug>`, and the `meta.yml` `branch:` field stores whichever shape was used.

**Methodology awareness.** Per CLAUDE.md, if you notice implementation-stage friction (a step that doesn't fit, a review that feels mismatched, a rule that doesn't apply) that clears its bar — a framework change could have prevented or eased it, and it would hit other projects too — run `/field-note` and post the ▸ Notify — file it then, not when the moment passes. Implementation-stage friction that fails the bar, or unsure → one ▸ Notify line (once per observation per session), no note.

**Correcting the plan mid-`/implement`.** Auto Mode is the recommended posture for `/implement`, and every write `/implement` makes proceeds under whatever permission mode the session is in — the framework does not gate planning-artifact writes on permission mode. `/implement` freely writes its own bookkeeping and close-out artifacts (`decisions.md`, `decisions-archive.md`, `open-questions.md`, `open-questions-resolved.md`, `current-state.md`, and `meta.yml` at the feature level under `.ndf/active/<slug>/`; `Edit` on the active `tasks.md`; a cross-feature open question in `.ndf/project/project.md`; the system map and its pages at a close (Step 12) or in a docs-only description feature's task, the lifted sections that feature's map task moves to the end of `.ndf/project/history/v5-lifted-legacy.md`, and that feature's pointer task's lines in `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`, `.ndf/project/project.md` and `README.md`; and, at a close, a convention a decision of this feature fixed, stated in `.ndf/project/conventions.md` with its `Decided:` line (Step 12 f-bis). Separately, if you find yourself wanting to write or edit a **planning-output** artifact (feature-level `spec.md` / `design.md` / `cross-phase.md` / `feature.md` under `.ndf/active/<slug>/`, per-phase `spec.md` / `design.md` under `.ndf/active/<slug>/phase-<phase-slug>/` — legacy `phase-M-<phase-slug>/`, foundation files — `.ndf/project/testing.md` other than a description feature's pointer task, and `.ndf/project/conventions.md` other than the close's write or that pointer task — or a new-file Write of `tasks.md`), that is a signal to **classify the correction**, not a verdict that you are out of scope — correcting an in-flight plan IS within `/implement`'s scope (see *If the plan turns out to be wrong*, below). Run the K0–K3 classification and take the response it names; the artifact write then proceeds on the path that classification licenses (a K1 in place; a contract-shaped K2 after its Ask; a K3 handed to `/planning` Mode 4, `scope-correction`). If you're inside a `task-implementer` subagent context, you cannot re-plan from within a single-task dispatch: emit a `TASK_REPORT` with `halt_reason: planning-artifact-write-attempted` rather than surfacing directly; the parent `/implement` agent classifies and surfaces to the human.

**Planning-quality gate.** /planning's gate rule — including its severity
ladder, which is binding here too — applies during /implement, and inside a
task (Steps 1–10) the dispatch points are named by this file rather than by a
write trigger. A task can invoke the
agent at Step 8.1 (its reviewer-set row, when the diff touches `.ndf/`); at
Step 10's close-out, where the tier table decides whether it fires at all and
the tier-3 bound permits up to three invocations; on a K1 correction's delta;
and on a K2 correction's delta — in one fan-out with simplicity-challenger and
plan-guardian when the K2 is design-shaped (/planning's *One fan-out per
correction*). A verification-move (Step 9.5) is reviewed at its tier-3
close-out, not on its own delta. No other write inside a task dispatches it: a
record the task writes elsewhere in Steps 1–10 — a decision or open question at
Step 1 or Step 9.5, a record-text fix on Step 9's prose path — counts among the
close-out's writes when Step 10 judges its tier. Step 12's close and the hotfix
protocol dispatch it after their writes, per /planning's gate rule. Tier 1 is a stated exception to
/planning's write trigger: a close-out of purely mechanical
bookkeeping dispatches nothing.
Step 10 often updates `decisions.md`, `open-questions.md`, and
`current-state.md` at the feature level under `.ndf/active/<slug>/` in quick
succession; finish all doc
updates before dispatching, so the agent reads one settled set rather than a
half-written one. Whether it is dispatched at all, and how many times, is the
tier table's call, not this paragraph's. The plan-guardian checks
your implementation against the plan. The planning-quality agent checks
whether your plan updates broke consistency *within the plan itself*.

## One implementer dispatch = one task; main agent chains automatically

Each `task-implementer` dispatch handles exactly ONE task in fresh context. The main agent's loop chains through the feature's task queue automatically — invoking `/implement` once starts the loop; it continues until the queue is exhausted or a framework checkpoint fires. You do NOT invoke `/implement` per task. The dispatched `task-implementer` subagent's context dies when its work returns, satisfying the "one task per implementer dispatch" rule at the implementer layer.

**One task per implementer dispatch.** The main
agent that dispatches `task-implementer` is the orchestrator — its context
accumulates per-task reports and reviewer outputs across the feature loop, but
it does not write code itself. Each `task-implementer` subagent runs in
fresh context per task; that's where the rule is enforced. Context monitoring
for the main agent is a human-side concern: the agent itself cannot
self-introspect context usage, so the human watches the statusline and
`/clear`s when needed.

**A docs-only description feature's tasks are yours.** A feature that builds
or redraws the description (/planning, *Building or redrawing the
description*) writes the system map (`.ndf/project/architecture.md`), its
pages (`.ndf/project/architecture/`), in the map task the legacy file
`.ndf/project/history/v5-lifted-legacy.md` and, when foundation documents or
`README.md` point at content the migration moved or at sections or pages the
redraw removed or renamed, the pointer lines in `CLAUDE.project.md`,
`.ndf/project/conventions.md`, `.ndf/project/testing.md`,
`.ndf/project/project.md` and `README.md`. Run such a task yourself instead of
dispatching `task-implementer` when every path in its `Files affected` is one
of those — the map, a page, the map task's legacy file, or one of those five
documents; the task stays in
the feature-chain loop (write, commit, fan out reviewers, next task), and the
session-ending shape applies only where the run ends. A task of that feature
naming any other path is a plan defect: classify it under *Correcting the plan
mid-`/implement`* (above); never run it directly, never dispatch it. Write a
map or page from the code, in /planning's *System map format* or *Page
format*; its test is `sh .claude/ndf/architecture-check.sh` reporting nothing
on the files the task wrote. When the map still holds lifted sections, the map
task moves each entry not already in `.ndf/project/history/v5-lifted-legacy.md`
to that file's end, verbatim, and removes the sections, as /planning's
*Building or redrawing the description* defines them: each section moves as
one block, its heading and any lines before its first entry included, and the
task creates the file when it is absent. An entry byte-identical to one in
that file or in a numbered `v5-lifted-legacy-<n>.md` beside it is left out of
the block; an entry whose heading such a file holds with other text is a
question for the owner (? Ask, with both texts shown), and the task writes
what they decide. The map task's test adds: the map holds no lifted section,
the legacy file's earlier lines are unchanged, and every line removed from the
map is in the appended block except the lines of entries left out as
identical or by the owner's answer. The pointer task is the one whose `Files
affected` names any of those five documents and no map or page; it changes
pointer lines only — a line its diff adds that is not a pointer is the same
plan defect — and its test is that every pointer line in those documents that
names a description file, a section or heading of one, or a `history/` entry
resolves: the file exists and any heading it names is present. Commit with
Step 7's prefix (`[<slug>][task-N]`; `[<slug>/<phase-slug>][task-N]` in a
phased feature). A task that writes under `.ndf/project/` or
`CLAUDE.project.md` fans out `planning-quality` (Step 8.1's row for those
paths). The close verifies every page the feature wrote (Step 12 f-ter).

**Continuous execution within a task.** Within a single task, do not pause for
milestones or intermediate check-ins. Execute the red-green-refactor cycle
continuously until the task is complete. Halt only when one of the framework's
safety checkpoints fires — surfaced at its firing point in the workflow below
(reviewer aggregation in Step 9; verification budget in Step 5; decisions
contradiction in Step 10; the implementer's plan-suspect signal carried in
TASK_REPORT). Context usage is human-monitored via the statusline; do not
self-stop on a guessed threshold.

Missing-reviewer caught post-hoc: dispatch the missed reviewer and aggregate
its findings normally; the existing halt logic fires on whatever it flags.
Append a late audit-log line to
`.claude/orchestrator/reviewer-set-<slug>-task-<M>.log` (or per-phase /
amendment / hotfix variant per Step 8.1).

Nothing else interrupts the cycle. Do not stop to summarize progress,
celebrate intermediate results, or ask "should I continue?" — the task file
defines done, and you're not done until the DoD check passes.

## Inspect over execute

Before reaching for `python -c`, `node -e`, `ruby -e`, or any equivalent inline
script to answer a question about installed code, ask: is this a static fact
or a runtime question?

**Static facts** — class hierarchies, subclass checks, symbol existence,
function signatures, enum or constant values, package versions, import paths.
Use `Read`/`Grep` on the installed source under your stack's dependency
cache (`node_modules/`, `.venv/lib/python*/site-packages/`,
`~/.cargo/registry/src/`, `$GOPATH/pkg/mod/`, `vendor/`, or wherever your
package manager places them). Per-stack documentation-lookup tools (e.g.,
`npm view`, `pydoc`, `cargo doc`) need explicit entries in your project's
`permissions.allow` if you want them auto-allowed; otherwise each probe
pauses for human approval. Inline `-c` / `-e` commands are also not in the
baseline allow-list.

If your project's tooling integrates an IDE with LSP support (e.g., the
Claude Code IDE plugin), use it for hover and goToDefinition where convenient.
The framework does not assume LSP is available — base your habits on
`Read`/`Grep` plus the per-stack inspection commands.

**Runtime questions** — does this import order produce side effect Y; does this
async call actually return Z under condition W; what size or colour does this page
actually render. What a page renders — a size, a colour, a spacing, a position — is a
runtime question even when every file that produces it can be read: styles cascade,
and later code overrides the defaults earlier code declares. Read it from the running
page: bring the page up the way the project's `rendered-output check` recipe in
`testing.md` does, where one covers it, and query the element's computed style or
measured box there; a render of the markup without a browser shows the declared
default, and a screenshot looked at is not a reading. Where you cannot get that
reading here, ask the owner to measure it in the browser's inspector before writing
it into a plan artifact or relying on it, and cite the reading where you write the
value. Write a throwaway scoped test in
`tests/scratch/test_<probe>.<ext>` (or your stack's equivalent scratch location) instead of inline — never tracked source or tracked tests; remove it after. Tests here are reviewable, bounded,
and removable. This is inspection, not implementation, so the same probe is available during `/planning` to ground a load-bearing runtime question the plan would otherwise assume — a library/API behaviour it pins, **a premise about the project's own runtime behaviour it treats as fact**, or whether a verification method can run at a task's position. In all three: **probe first, tag second** — for what a page renders, the owner's measurement comes between the two. A `VERIFY-AT-IMPLEMENT` tag is what an *unrunnable* probe leaves behind, not a substitute for running one — except where a probe shows a verification method is blocked by an artifact another task builds: that criterion belongs on the providing task (placed there by `/planning`, or moved there at Step 9.5), never under a tag.

Reserve inline `-c`/`-e` for cases where both alternatives genuinely don't fit,
and expect to request permission each time you use them.

**Verbatim text moves use bash CLI, not LLM-mediated Edit/Write.** When the work is moving file contents byte-perfect across files (file rename + path update; lifting a function unchanged into a new module; copying a fixture file into a test directory), use bash `cp` / `mv` / `git mv` rather than Read+Write through the LLM. Two reasons: (1) lower token cost — Read+Write reads the full content into context and writes it back, which scales with file size; `cp` is constant-cost regardless. (2) drift risk — Edit/Write through the LLM has nonzero probability of introducing a one-character diff on what should be a byte-perfect copy. Use bash for verbatim copies; use Edit/Write only when the file's content is actually being modified.

**Authored `.ndf/` content goes through Edit or Write — never a shell heredoc or an interpolated string.** The rule above covers *verbatim moves*, where bash is the safe tool. The reverse holds for text you are composing: a decision body, an open-question entry, a task description, a `current-state.md` paragraph. Routing composed prose through `cat <<EOF`, `echo`, `printf`, or any interpolated shell string hands it to the shell's quoting rules, which silently eat backticks, `$`, `!`, and quote characters — and the loss lands in a committed record where nothing flags it and the next reader takes the corrupted text as what was written. Compose records with Edit or Write, always.

**Workspace caveat.** When operating inside a worktree (any session mounted
from a different folder than the original project root), the project's
dependency cache directory (`.venv/`, `node_modules/`, `~/.cargo/registry/`,
or your stack's equivalent) does NOT live in the workspace — it stays in
the original project folder. Resolve the original project path before
grepping installed source, or the redirect silently fails and the agent
falls back to inline execution. When dispatching `task-implementer` into a
worktree, the dispatch prompt must instruct the subagent to run the
project's dependency-sync command (e.g., `uv sync`, `npm ci`, `cargo fetch`)
at the start of work to populate the dependency cache locally — this is
also why the project's lockfile must be committed to version control.

## Branch derivation

`/implement` derives the active feature (or hotfix) folder — and, for phased
features, the active phase folder — from the current git branch. This determines
which `tasks.md` is read, which folder the close-out writes target, and which
identifier appears in the commit prefix. All four branch shapes below are matched
at /implement entry and re-validated whenever the task file is re-read.

**Both shape families are accepted at runtime.** The framework recognises new
slug-only branches (`feature/<slug>`) and legacy `<NNN>-<slug>` branches
(`feature/<NNN>-<slug>`, created under v4.0–v4.4) side-by-side. The
load-bearing principle: the **second segment of the branch verbatim** (whether
bare slug or `<NNN>-<slug>`) is the `$FEAT` identifier used for all path
lookups (`.ndf/active/$FEAT/...`) and commit prefixes (`[<slug>]…`). Folders
on disk are named exactly the branch's second segment, so legacy folders keep
their `<NNN>-<slug>` names and new folders use bare slugs — both resolve via
the same lookup rule. **No NNN-prefix stripping is needed for path
resolution.** All regexes below treat the `[0-9]+-` prefix as OPTIONAL.

**Matching order is load-bearing.** Match the per-phase shape BEFORE the
flat-feature shape — the flat shape's regex is a prefix-style match on
`feature/<slug>` (with the legacy NNN prefix optional) that would also match
per-phase branches if tested first. The amendment shape (`-amendment-<NN>$`
anchored at end) and the hotfix shape (`hotfix/...`) are structurally distinct
and order-independent relative to the other two, as is the phased
integration shape (`feature/<slug>/integration` — a third segment that is
never `phase-…`).

```
- branch matches `feature/<slug>/phase-<phase-slug>` (slug-only; v4.5.1+)
  OR `feature/<slug>/phase-M-<phase-slug>` (legacy; phases created under v4.0–v4.5.0)
                                                              → operate on .ndf/active/<slug>/phase-<phase-slug>/
                                                                (legacy: .ndf/active/<slug>/phase-M-<phase-slug>/)
                                                                tasks file = that per-phase folder's tasks.md
                                                                feature folder = .ndf/active/<slug>/ (for feature-level reads)
                                                                regex: ^feature/([0-9]+-)?[^/]+/phase-([0-9]+-)?[a-z][a-z0-9-]*$
                                                                (the first optional `([0-9]+-)?` accepts legacy `<NNN>-<slug>` features;
                                                                the second optional `([0-9]+-)?` accepts legacy M-prefixed phases)
- branch matches `feature/<slug>` (flat feature)
                                                              → operate on .ndf/active/<slug>/
                                                                tasks file = .ndf/active/<slug>/tasks.md
                                                                regex: ^feature/([0-9]+-)?[^/]+$
                                                                (only valid for features whose meta.yml does NOT carry `phased: true`)
- branch matches `feature/<slug>/integration` (phased feature integration branch)
  OR `feature/<slug>` on a phased feature (renamed at entry — see "Moving a
  phased feature onto its integration branch" below)
                                                              → operate on .ndf/active/<slug>/
                                                                NO task pickup at this level — halt with the phased-feature
                                                                handoff message (see "Task pickup on a phased feature's
                                                                integration branch" below).
                                                                regex: ^feature/([0-9]+-)?[^/]+/integration$
                                                                (the `feature/<slug>` form is detected via meta.yml `phased: true`)
- branch matches `feature/<slug>-amendment-<NN>`
                                                              → operate on .ndf/active/<slug>/amendments/a<NN_PADDED>-<amendment-slug>/
                                                                tasks file = that folder's tasks.md
                                                                (amendment regex anchored at end: -amendment-[0-9]+$)
- branch matches `hotfix/<slug>`                              → operate on .ndf/active/hotfix-<slug>/
                                                                tasks file = .ndf/active/hotfix-<slug>/tasks.md
```

`fix/<slug>` is the branch `/fast-lane` works on and has no task list: on it,
halt and tell the developer to finish the fast-lane change (merge, pull request
or discard) or check out a feature branch.

**Identifier extraction.** Let `$FEAT` = the second path segment of the
branch verbatim. For `feature/auth-cleanup` → `$FEAT=auth-cleanup`. For
`feature/002-db-connectivity` (legacy) → `$FEAT=002-db-connectivity`. Use
`$FEAT` directly in path lookups (`.ndf/active/$FEAT/`) and in commit
prefixes (`[$FEAT][task-N]`). Do NOT split the legacy NNN prefix from the
slug for path resolution — folder names match the branch's second segment
character-for-character. The same rule applies to per-phase branches: feature
folder = first two path segments (`feature/$FEAT`), phase identifier = third
segment.

**Per-phase branch parsing.** When the branch matches the per-phase shape:
- Feature folder = first two path segments (`feature/$FEAT`).
- Phase identifier = third segment — either `phase-<phase-slug>` (slug-only,
  v4.5.1+) or `phase-M-<phase-slug>` (legacy, phases created under
  v4.0–v4.5.0). Extract `<phase-slug>` as the kebab-case slug after `phase-`
  (and after the optional leading `<M>-` for the legacy shape); use it
  verbatim as `$PHASE_SEG` for path lookups (so `$PHASE_SEG` is either
  `phase-<phase-slug>` or `phase-M-<phase-slug>` depending on shape).
- Per-phase folder = `.ndf/active/$FEAT/$PHASE_SEG/` — folder name matches
  the branch's third segment character-for-character (no shape rewriting).
- `tasks.md` lives inside that per-phase folder; there is NO `## Phase M:`
  section header to locate — the whole file is this phase's task queue.
- Per-phase `spec.md` and `design.md` also live in that folder.
- Feature-level `cross-phase.md` (the consolidated cross-phase umbrella —
  whole-feature scope and shared interfaces under its `## Spec` and
  `## Design` sections) and feature-level `decisions.md` / `open-questions.md` /
  `current-state.md` / `meta.yml` remain at the feature root and are read
  on demand. On pre-migration phased features, the umbrella may still be
  split as feature-root `spec.md` + `design.md` — read both in that case.
  There is no per-phase `decisions.md` — see "Sister-phase sweep within
  feature" below for the `[affects: phase-<phase-slug>]` discovery tag
  shape (legacy: `[affects: phase-M]`).
- **Nothing left on a phase branch.** If the phase's `phases:` entry reads
  `in-progress`, its `tasks.md` has at least one task, and every task reads
  COMPLETE (for example after a `/planning` correction took its unstarted
  tasks out), there is no task to pick: go straight to Step 12 — phase close.
  An entry that already reads `shipped` was closed: say so and point to the
  integration branch; do not close it again — unless the integration
  branch's entry still reads otherwise and no phase tag exists, which means
  an earlier phase close stopped after its commit: resume it at sub-step 2.

**Task pickup on a phased feature's integration branch.** When the current
branch is `feature/<slug>/integration` (legacy
`feature/<NNN>-<slug>/integration`; a phased feature still on `feature/<slug>`
is moved there first — see the next rule) AND the
feature's `meta.yml` carries `phased: true`, task pickup at this level is not
the right move — phased features have NO feature-level `tasks.md`. If every
phase in `meta.yml`'s `phases:` array reads `status: shipped` or `dropped`
(a `dropped` phase was taken out of the plan — `/planning` Mode 4), there is
no phase left to pick — if none reads `shipped`, nothing was built: **Halt**,
*"Every phase of `<slug>` was dropped and none shipped, so there is nothing to
close. Discard it as `/planning` describes under *When nothing shipped*."*
Otherwise go straight to Step 12 — this is a regular feature ship
(feature-close). Otherwise halt with
the decision-request format (per `.claude/ndf/ask-formats.md`):

- Read `meta.yml`'s `phases:` array and list each phase with its current
  `status` (planned / in-progress / shipped / dropped) and `branch` value (or
  "branch not yet cut" when `branch:` is null).
- Identify the next phase whose `status` is `in-progress` or `planned`
  with all `depends_on` already shipped — that's the unambiguous next
  candidate.
- Offer the human three paths: (A) start (or resume) the unambiguous
  candidate phase — switch to its branch if it exists, or invoke
  `/implement` from this feature branch with the phase named so the
  phase-branch creation step below cuts it; (B) pick a different phase
  by name; (C) wait — a phase the human wants to start has
  unsatisfied dependencies and they want to know which.

Do NOT silently pick a phase — phase selection is human-judgment territory
when the next candidate isn't unambiguous (e.g., two phases both planned
with their dependencies met, or the human wants to skip ahead with an
override). If the next candidate IS unambiguous and the human invoked
`/implement` with a phase named in the prompt, proceed directly to the
phase-branch creation step in workflow Step 1 — the Decision-request fires
only when the next phase is ambiguous from context.

**Moving a phased feature onto its integration branch.** This runs at
`/implement` entry, before anything else in this file reads the feature or
pulls. It fires in two cases; every command and message below carries the
real slug.

- **The current branch is `feature/<slug>` and `meta.yml` carries
  `phased: true`** — the feature was planned on its plain branch and no
  phase has started. Git cannot cut `feature/<slug>/phase-…` while
  `feature/<slug>` exists, so rename it:
  - **No `origin` remote** (`git remote get-url origin` fails):
    `git branch -m feature/<slug> feature/<slug>/integration`, then a
    one-line ▸ Notify: *"Renamed `feature/<slug>` to
    `feature/<slug>/integration` — phases are cut from it and merge back
    into it, and git cannot keep the plain name next to the phase
    branches."* With no `origin`, the pushes and pulls later in this file
    have nothing to reach; skip them.
  - **Otherwise run `git fetch --prune origin`.** If it fails, Halt in one
    line naming the failed fetch; re-run `/implement` once origin is
    reachable. Then check which name origin holds
    (`git rev-parse --verify --quiet refs/remotes/origin/feature/<slug>/integration`,
    and the same for `…/feature/<slug>`):
    - **`feature/<slug>/integration`** — the branch was renamed from
      another clone: `git branch -m feature/<slug> feature/<slug>/integration`
      and `git branch -u origin/feature/<slug>/integration
      feature/<slug>/integration`. Step 1's pull brings it up to date.
      ▸ Notify: *"`feature/<slug>` was renamed to
      `feature/<slug>/integration` on origin; this clone now uses the new
      name."*
    - **`feature/<slug>`** — the plain name is shared, and origin refuses
      the new name and every phase branch while it exists. Surface a
      decision-request (per `.claude/ndf/ask-formats.md`):
      - **(A) Rename it here and on origin** ← Recommended. Implications:
        the old name disappears from origin, which closes any open pull
        request from it; other clones follow with the commands in the
        Notify below.
      - **(B) Leave it for now.** Implications: no phase can start while
        `feature/<slug>` is on origin; re-run `/implement` and choose (A)
        when ready. The run ends here, in the session-ending shape.
      On (A), right before touching origin: `git fetch origin`, then
      `git merge-base --is-ancestor origin/feature/<slug> feature/<slug>`.
      If that fails, origin has commits this clone lacks — Halt: run
      `git pull origin feature/<slug>`, then re-run `/implement`. Otherwise run
      `git branch -m feature/<slug> feature/<slug>/integration`,
      `git push origin --delete feature/<slug>` (if refused — a protected
      branch, missing rights — rename the local branch back and Halt
      naming the refusal), then `git push -u origin
      feature/<slug>/integration` (if that fails, Halt: origin now holds
      neither name and the branch is intact here; re-run that push).
      Then post a ▸ Notify: *"Renamed `feature/<slug>` to
      `feature/<slug>/integration` here and on origin. Every other clone
      runs `git fetch --prune`. A clone that also has `feature/<slug>`
      runs `/implement` there to switch, or `git branch -m feature/<slug>
      feature/<slug>/integration` and `git branch -u
      origin/feature/<slug>/integration feature/<slug>/integration`."*
    - **Neither** (the usual case — nothing is pushed before the first
      phase starts): `git branch -m feature/<slug>
      feature/<slug>/integration`, then `git push -u origin
      feature/<slug>/integration` (if the push fails, Halt naming the
      failure), then a one-line ▸ Notify: *"Renamed `feature/<slug>` to
      `feature/<slug>/integration` and pushed it to origin — phases are cut
      from it and merge back into it, and git cannot keep the plain name
      next to the phase branches."*
- **The current branch is `feature/<slug>/integration`, an `origin` remote
  exists, and the branch has no upstream** (`git rev-parse --abbrev-ref
  '@{u}'` fails — e.g. it was created by hand): `git push -u origin
  feature/<slug>/integration` (if the push fails, Halt naming the failure).
  Phase-close pulls and pushes this branch, and the team cuts phases from
  it.

**2-digit padding for amendment number lookup.** The amendment number on
the branch (`-amendment-2`) maps to a 2-digit-padded folder slug (`a02-*`).
Pad it as text when constructing the folder lookup: a single digit gets one
leading zero, two or more digits are used as written. This matches the
migration spec's a01/a02 folder naming and the
`.claude/hooks/plan-check.sh` padding logic.

**Phased features run on per-phase branches.** When a feature is phased,
each phase has its own branch under the feature
(`feature/<slug>/phase-<phase-slug>`; legacy:
`feature/<slug>/phase-M-<phase-slug>`). The feature's integration branch
(`feature/<slug>/integration`) is the integration point; phases are cut
from it and merge back at phase-close. Wherever this file cuts a phase
from, merges a phase into, or ships a phased feature from "the feature
branch", that is this integration branch. It cannot be
plain `feature/<slug>`: git cannot hold a branch `feature/<slug>` and a
branch `feature/<slug>/phase-…` at the same time. A phased feature is
planned on `feature/<slug>`, which `/implement` renames the first time it
runs on the feature ("Moving a phased feature onto its integration branch",
above). The `feature-<slug>-phase-<phase-slug>-complete` tag (legacy:
`feature-<slug>-phase-M-complete`) fires on the merge commit. The
artifact model is heavyweight per-phase: each phase folder carries its
own `spec.md` / `design.md` / `tasks.md`; the feature root carries the
consolidated `cross-phase.md` umbrella (whole-feature scope and shared
interfaces under its `## Spec` and `## Design` sections; on pre-migration
features the umbrella may still be split as feature-root `spec.md` +
`design.md`) and feature-level `decisions.md` / `open-questions.md`
/ `current-state.md` / `meta.yml`. There is NO feature-level `tasks.md` —
tasks belong exclusively to phases. Per-phase task numbering restarts at 1
each phase (structural — each phase has its own `tasks.md`); the commit
prefix `[<slug>/<phase-slug>][task-N]` (legacy:
`[<slug>/phase-M][task-N]`) is unambiguous because phase-slug + task-N
together identify the task across the feature's lifetime. Legacy
`<NNN>-<slug>` features use `[<NNN>-<slug>/...][task-N]` — the
`$FEAT` second-segment-verbatim rule still applies, with the phase
segment carrying whichever shape the feature's phases use.

**Amendment regex anchored at end.** Match `-amendment-[0-9]+$` anchored to the end of the branch slug. The plan-check hook applies the same anchored matcher.

## Main-agent orchestration

The main session is the orchestrator. There is no separate orchestrator subagent.
This section describes how the main agent drives a feature: per-task dispatch
of `task-implementer`, post-commit reviewer fan-out, halt-and-surface to
the human when a framework checkpoint fires.

**Direct vs dispatched.** Isolated S- or M-size work (one `/implement` call, intent to `/clear` after) runs in the main session directly. L-sized isolated work and any task in an active feature chain dispatches `task-implementer` — except a docs-only description feature's tasks, which are yours (*A docs-only description feature's tasks are yours*, above). See *Direct /implement* below.

This is the one place size still decides something, and it is **not** a review decision — it is a context decision: whether the work fits in one session without degrading. Reviewer dispatch is unaffected either way (direct mode fans out the same reviewer set the dial derives — see Step 8.1), so a small high-risk task gets its full reviewer set whether it runs direct or dispatched. Size keys the session; risk keys the review.

**Per-task loop (the main agent's responsibility).** For each task in the
feature's task queue, walk through these loop stages (labeled L1–L9 to
distinguish them from the Implementation workflow's Steps 1–12 below — same
/implement command body, two different views of it):

- **L1. Pull, then read the task entry** from the active `tasks.md` (per "Branch derivation"
  above: `.ndf/active/<slug>/tasks.md` for a flat feature, the
  per-phase variant `.ndf/active/<slug>/phase-<phase-slug>/tasks.md`
  (legacy: `phase-M-<phase-slug>/`) for a per-phase branch, the amendment variant
  `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/tasks.md`,
  or the hotfix variant `.ndf/active/hotfix-<slug>/tasks.md`). Run Implementation
  workflow Step 1's pre-dispatch checks for this task — the paths the plan
  names that the branch no longer has, the parked findings that name it, and
  the premise probe — commit what they wrote, and dispatch with the entry as
  they leave it.
- **L2. Dispatch `task-implementer`** via the `Task` tool with
  `subagent_type: "task-implementer"` — except a docs-only description
  feature's task, which you run yourself (*A docs-only description feature's
  tasks are yours*) and then continue at L5. The prompt body contains the task
  entry verbatim, the path of the task file it came from, relative to the repository root (the
  implementer's idempotency check searches that file's own history), the relevant
  /implement workflow subset (Implementation
  workflow Steps 1–7 — read-before-write, red-green-refactor, verification
  with snapshot redirection, Step 5's *Which tests to run* paragraph, and
  Step 5's *Run each command in the background* paragraph and its bullets
  verbatim, DoD check, commit), and
  the TASK_REPORT
  contract. Do NOT include reviewer instructions — the `task-implementer`
  agent's hard prohibition is no inline reviewer logic.
- **L3. Receive the TASK_REPORT** from the subagent. Parse the report block.
- **L4. Read the verification log** at
  `.claude/orchestrator/last_verification.log` if the report block alone
  is insufficient (e.g., debugging a `verification: fail` claim).
- **L5. Fan out reviewers** as concurrent `Task` calls — multiple Task
  tool uses in a single message (Implementation workflow Step 8 has the
  full reviewer-set selection logic in 8.1/8.2/8.3). Reviewers run as
  leaf subagents in fresh context and report back to you.
- **L6. Aggregate findings** per Implementation workflow Step 9.
- **L7. Apply auto-fix when needed.** If a reviewer returned a blocking
  finding — a CONCERN or GAP not tagged LOW from a code reviewer, any
  `security-reviewer` finding, or a CRITICAL or HIGH from `planning-quality`
  — apply the smallest fix directly via
  `Edit` (not via another `task-implementer` dispatch — fixes are incremental
  on the existing commit, often one line). Then re-run the flagging reviewer.
  For a finding you believe is wrong, Step 9's review response protocol
  applies: a contestable one is carried into that same re-run with your
  evidence instead of fixed and the re-run's tag decides; the rest go to the
  human.
  `planning-quality`'s MEDIUM and LOW are not in that set: they park per
  /planning's *Parked findings*, spend no fix attempt, and trigger no re-run.
  A fix touching only prose takes Step 9's shorter path — folded into the
  close-out commit, no `[fix]` commit and no re-review dispatch — **except
  `planning-quality`'s CRITICAL and HIGH and any `security-reviewer` finding,
  which always take the normal path above.** Step 9 gives the reason: every pq
  fix is record text by construction, so routing its blocking findings to the
  prose path would leave the re-flag halt unable to fire for pq at all.
- **L8. On all-PASS:** run the task's full verification (Implementation
  workflow Step 9.7); once it has passed, flip the task entry's `**Status:**` to
  `COMPLETE` in the task file (Implementation workflow Step 10 covers
  the full main-agent close-out including the feature-level decisions.md
  update),
  advance to the next task, return to L1. A stop the human asked for between
  tasks lands here, once Step 10 has finished — its per-task squash included
  when squashing is on — never between the close-out commit and the squash.
- **L9. On any halt** (TENSION, reviewer re-flag after auto-fix,
  plan-suspect, verification-fail-after-3, a full verification that fails
  after its fix round, decisions-contradiction):
  surface to the human with a concise summary. The human decides; you
  resume on their instruction.

**Sequential dispatch is the operational model. Parallel batches are not supported.** The main agent dispatches `task-implementer` ONE task at a time, waits for the TASK_REPORT, runs reviewers, aggregates, advances the queue, dispatches the next task. A feature's tasks close serially. Independent work runs in parallel as sibling phases or sibling features, each with its own branch, worktree and session; planning makes that split.

### Loop discipline

Three rules for the autonomous loop. Each is a hard rule, not a heuristic.

**One task per `task-implementer` dispatch.** The dispatch prompt references exactly one task entry from the task file, regardless of task size or template stability. If you generate a prompt referencing multiple tasks, abandon it and re-dispatch one task at a time.

**No self-stop on guessed context usage.** Halts come from the framework's safety checkpoints (surfaced at their firing points in the workflow) or from the human; nothing else. The agent has no introspection into actual context usage. The human watches the statusline.

**No pause between tasks.** After L8 (PASS, Status flipped to COMPLETE, decisions.md updated), the next L1 fires immediately on the next queued task. The loop ends when the queue is exhausted, or at L8 when the human has asked it to stop after the current task.

### Per-iteration cadence anchor

At the top of every L1 iteration (before reading the next task), re-reference any user-provided memory or instruction that names an explicit chaining rule (e.g., "continue until task list exhausted; stop only on a halt, an ask or a failure"). Treat the directive as load-bearing for how this loop chains tasks — re-anchor every iteration so the agent doesn't drift toward "be helpful and pause" between tasks. Such a memory or instruction (to keep going, to run without questions, to note a halt and go on) sets only how tasks chain, and carries no weight in judging whether a stop is called for. Every stop for the human that the framework, the project's rules or a task's own text calls for — a halt, an Ask, an Approve — still ends the turn and waits for the human.

**TASK_REPORT contract** (the dispatched `task-implementer` returns this):

```
TASK_REPORT
status: PASS|HALT|FAIL
commit: <full-sha-of-this-run-or-PREEXISTING:<sha>-or-NONE>
task: [<slug>][task-N]                      (or [<slug>/<phase-slug>][task-N] for phased features, legacy: [<slug>/phase-M][task-N]; legacy features substitute <NNN>-<slug> for <slug>)
files_touched: <comma-separated paths or "none" or "previously committed (no-op)">
verification: pass|fail|preexisting
halt_reason: <one of: plan-suspect | verification-fail-after-3 | dispatcher-error | foundation-incomplete | planning-artifact-write-attempted ; blank if status != HALT ; detail prose goes in body, not in this field>
TASK_REPORT_END
```

`verification: preexisting` is for the idempotency-check no-op case (commit
was already present from a prior session, verification not re-run this
session). Use `pass` only when you actually ran Step 5's verification
this session — the selected tests, lint and type check — and it exited
cleanly; use `fail` when you ran it and it failed.

`status: PASS` means the code-writing portion completed cleanly, the
commit landed, and verification passed. (Reviewer status is NOT in this
report — the implementer doesn't run reviewers; the dispatching session
runs them post-commit. Decisions.md updates are also NOT in this report
— the main agent owns docs updates, per /implement Step 10.) `status: HALT`
covers implementer-side halts: **plan-suspect** raised mid-task,
**verification failure** after the 3-attempt budget, **dispatcher-error**
(multiple tasks dispatched in a single `task-implementer` invocation —
see `task-implementer.md` halt-on-precondition rule),
**foundation-incomplete** (defense-in-depth foundation-doc removal mid-session
detected by `task-implementer` — see its setup-reads section), and
**planning-artifact-write-attempted** (a dispatched `task-implementer` cannot
author planning artifacts from inside its single-task dispatch — see
*Correcting the plan mid-`/implement`* near the top of this file, and the
`halt_reason` enum in `task-implementer.md`). Other halts (TENSION, reviewer
re-flag, decisions-contradiction) are detected at the main-agent layer
post-commit and never appear in TASK_REPORT. `status: FAIL` means
an unrecoverable error inside the implementer's session.

**`commit:` field format.** Use the full git sha for runs that committed
this session. For idempotency-check no-ops (the implementer found the
target commit already on the branch and skipped), use the literal prefix
`PREEXISTING:` followed by the existing sha — e.g.,
`commit: PREEXISTING:a1b2c3d4`. Use `NONE` for FAIL runs that produced
no commit and HALT runs that halted before commit. The main agent uses
the prefix to distinguish a fresh commit (proceed to reviewer fan-out)
from a no-op (skip fan-out; run Step 9.7 on the task's code, then advance
the queue).

**Direct /implement (no `task-implementer` dispatch).** Direct work — the workflow runs in your main session, no subagent dispatched — applies to isolated S- or M-size feature tasks: a single `/implement` invocation with intent to `/clear` after, no autonomous feature-chain loop. L-sized isolated work and any task in an active feature chain dispatch `task-implementer`, except a docs-only description feature's tasks (*A docs-only description feature's tasks are yours*, above).

In direct mode, you are both implementer and orchestrator: write code, commit, fan out reviewers, aggregate findings. The TASK_REPORT contract doesn't apply (no subagent dispatched); finish in the session-ending shape (`.claude/ndf/ask-formats.md`) — this run ends with the intent to `/clear`, so it is a handover; if the run reaches feature-close (Step 12k) or phase-close (Step 12-phase sub-step 7), that summary **is** the closing turn and you do not post a second one here. If the task was ≥5 files and judged to diverge from its Stage-4 Proportionality claim (Step 10's check), include the aggregated **▸ Surface-note** in that wrap-up — unless this run reaches feature-close (Step 12), in which case Step 12k's Proportionality carry is the sole posting point and you do not also post here.

## Implementation workflow

**Setup precondition — main-agent layer, before Step 1.** This check runs at the orchestrator's /implement entry, NOT inside dispatched `task-implementer` runs.

**Hotfix detection first.** If this invocation is a hotfix run, skip the precondition entirely. Hotfix is detected by any of: (a) current branch matches the regex `^hotfix/` (including subdirectory shapes like `hotfix/<owner>/<slug>`); (b) a folder exists at `.ndf/active/hotfix-<slug>/` with a `tasks.md` inside AND the operator names that hotfix as the task to implement; (c) the most recent `decisions.md` entry on the current branch (the hotfix folder's `decisions.md` for hotfix runs hosted in `.ndf/active/hotfix-<slug>/`, or the in-flight feature's `.ndf/active/<slug>/decisions.md`) declares hotfix mode per the Hotfix protocol's prerequisite rule (a decisions.md entry written BEFORE starting the fix, stating what's broken, why it qualifies as a hotfix, and the expected fix scope — see "Hotfix protocol" at the bottom of this file). Verbal declaration alone (the operator saying "hotfix" in prose) is NOT sufficient — the protocol requires the decisions.md entry as the audit-trail gate. In any of these three cases, jump straight to Step 1 without running the precondition. Setup gaps get addressed during the hotfix protocol's 24-hour retroactive-planning window.

**Otherwise, verify the four foundation documents are substantive.** "Substantive" means **at least half of its `## ` sections have body content with no `<...>` markers, no `[TODO: ...]`, and no leftover template scaffold**:
- `.ndf/project/project.md` — substantive by the half-sections rule.
- `CLAUDE.project.md` — Stack, Key rules, and Verification commands sections specifically populated (not template placeholders).
- `.ndf/project/conventions.md` — substantive by the half-sections rule.
- `.ndf/project/testing.md` — substantive by the half-sections rule, AND contains both a `## Test taxonomy` and a `## Framework-trust` section. For each: an exact H2 match on `## Test taxonomy` / `## Framework-trust` (case-insensitive, hyphen / underscore / space equivalent) passes. If the project uses different wording, accept any H2 whose body declares the relevant content (the test-family taxonomy / the framework-owned-and-out-of-scope list) — if you're not sure the heading qualifies, treat it as missing and halt.

If any foundation document fails the check, halt immediately and tell the user: "Setup incomplete: `<doc>` is missing or lacks substantive content / mandatory sections. Run `/planning` to walk Setup before implementation. /implement cannot proceed without substantive foundation documents — task-implementer, test-quality-gate, planning-quality, plan-guardian, and simplicity-challenger all rely on them." Do not improvise stubs and do not proceed.

This check fires once at /implement entry. Subsequent dispatches in the same session can skip — the precondition has held.

**The system map's limit, at entry.** Once per run, after the precondition above: if `.ndf/project/architecture.md` is over 200 lines, the feature's `## Description` names the map or marks a part or page `(new)`, and the feature is not itself a docs-only description feature, read the map on `<main>`, the branch features merge into as the description halt in Step 12 f-ter defines it. With an `origin`, run `git fetch origin +refs/heads/<main>:refs/remotes/origin/<main>`; `<ref>` is `origin/<main>` when the fetch succeeds, or when it fails and `git rev-parse --verify -q refs/remotes/origin/<main>` finds that ref; otherwise — or with no `origin` — `<ref>` is the local `<main>`. On a branch under `feature/`, the *merge notice* below applies when all three hold: `git cat-file -e <ref>:.ndf/project/architecture.md` succeeds; `git show <ref>:.ndf/project/architecture.md | wc -l` prints 200 or less; and `git merge-base HEAD <ref>` prints a commit `<c>` where `git show <c>:.ndf/project/architecture.md | wc -l` prints more than 200. Otherwise the *rebuild notice* applies. The next text you print after this check starts with that ▸ notice, sentence for sentence (`CLAUDE.md` *Shapes*), before anything else that text says, and the run continues. The rebuild notice: *"▸ The system map (`.ndf/project/architecture.md`) is `<n>` lines, over its 200-line limit, and this feature changes it, so finishing this feature will stop until the map is fixed. This run carries on; if it stops at the finish, fix the map then. To fix it first instead, interrupt this run, then: on `<main>`, run `/planning write the system description from the code` — a docs-only feature that brings the map within 200 lines and moves the detail into one page per part — finish it with `/implement`, and merge it into `<main>`, then <merge-down> and run `/implement` on `<branch>` again."* The merge notice: *"▸ The system map (`.ndf/project/architecture.md`) is `<n>` lines on this branch, over its 200-line limit, and this feature changes it, so finishing this feature will stop until this branch has a map within the limit. `<main>` already has one (`<m>` lines) that this branch has not merged yet. This run carries on; if it stops at the finish, take that map in then. To take it in first instead, interrupt this run, <merge-down> — if a merge stops on a conflict in the map, keep the version being merged in — and run `/implement` on `<branch>` again."* Fill `<branch>`, `<main>` and `<merge-down>` as the description halt in Step 12 f-ter does — in the merge notice with `<ref>` in place of `<main>` as the first branch `<merge-down>` merges — and `<m>` with the count `git show <ref>:.ndf/project/architecture.md | wc -l` printed.

**Mid-chain foundation-incomplete recovery (rare).** If a `task-implementer` dispatch mid-chain returns a TASK_REPORT with `halt_reason: foundation-incomplete` (the defense-in-depth check inside the subagent caught a foundation doc that was removed or emptied mid-session), the main agent surfaces this to the human. Recovery path: invoke `/planning` to re-establish the missing foundation doc(s) (Setup walks only the missing Steps per the standard Detect rule); then re-invoke `/implement`. The chain auto-resumes — task files carry `Status: NOT STARTED` / `COMPLETE` markers, so the new `/implement` invocation picks up from the first non-COMPLETE task. No partial state to clean up: the halted dispatch produced no commit.

1. The developer specifies which task to implement (by task number or
   description — typically the next open task from the task file, in order or
   by team agreement). Read
   the active task file fully (per the Branch-derivation rule above — the
   per-phase folder's `tasks.md` on a per-phase branch, the feature root's
   `tasks.md` for a flat feature, the amendment subfolder's `tasks.md` for
   an amendment run, the hotfix folder's `tasks.md` for a hotfix). Read the
   feature's intent context:
   - For a flat feature: the feature's `spec.md` (the "what and why") and
     `design.md` (the "how") under `.ndf/active/<slug>/`.
   - For a per-phase branch: BOTH the feature-level `cross-phase.md` at
     `.ndf/active/<slug>/` (the consolidated umbrella holding the
     cross-phase Spec and Design sections; on pre-migration features the
     umbrella may still be split as feature-root `spec.md` + `design.md`
     — read both in that case) AND the per-phase `spec.md` and `design.md`
     at `.ndf/active/<slug>/phase-<phase-slug>/` (legacy:
     `phase-M-<phase-slug>/` for phases created under v4.0–v4.5.0). The
     feature-level umbrella carries whole-feature scope and shared interfaces;
     the per-phase files carry phase-specific scope, acceptance criteria,
     and implementation details (including the per-phase `**Depends on:**`
     line — see the dependency check below).
   - For an amendment: the amendment subfolder's `spec.md` and `design.md`
     under `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/`,
     plus the parent feature's `spec.md` for context.
   Pull the latest changes from the current branch before starting — another
   team member may have committed to it since your last session.

   **Paths the plan names that the branch no longer has — pre-dispatch,
   main-agent layer.** A dispatched `task-implementer` skips this block; in
   direct mode, run it before the red phase. Pull first (`git pull`) — this
   check reads the branch as the pull leaves it. Then, from the repository
   root, check that each of these exists (`test -e <path>`):
   - each *Files affected* path marked `(modified)` or `(deleted)` in a task of
     this task list whose `Status` is `NOT STARTED`, unless an earlier task of
     the list that is not `COMPLETE` creates it `(new)`;
   - each existing test the *Impact analysis* of this task list's own spec
     lists, unless a task of this list marks it `(deleted)`.

   Each missing path is a hit. For each hit, find the commit that removed it
   (`git log -1 --format='%h %s' -- <path>`) and what that commit did to it:
   `git show -M --name-status --format= <commit>` lists it as renamed
   (`R<score> <path> <new path>`) or deleted (`D <path>`, or `DD <path>` when a
   merge removed it). When the new path is missing too, repeat the lookup on
   it. A hit with no such commit never existed on this branch; the K-test
   classifies it the same way. No hit → nothing to do.

   Otherwise correct every hit in one pass, each at the rung the K-test gives
   it (*If the plan turns out to be wrong*):
   - A path the plan only has to follow to its new name is a K1.
   - A hit whose correction changes what was decided is a K2. Every K2 hit,
     contract- or design-shaped, goes into one Decision-request for the pass.
     When the removing commits change a convention — a whole kind of file or
     test removed or moved — that request asks once whether this plan follows
     the new convention. An answer that keeps a missing path marks it `(new)`
     in the task that will create it.
   - A hit that needs work the plan does not contain is a K3. It goes into the
     K3 brief: finish the pass's K1 and K2 corrections and the commit below,
     then stop at the brief.

   Write one audit entry for the pass's K1 hits and one for its K2 hits, each
   titled as that rung's entry is, with the artifact slot naming every artifact
   the entry edits; for each hit, name the commit that removed the path by its
   subject line, or say no commit on this branch has it. Review the pass's
   delta once, after the Decision-request is answered: planning-quality, told
   which entry records each edit, in one fan-out with simplicity-challenger
   and plan-guardian when an answer reshapes a component. `plan-suspect` stays
   the backstop for what an existence check cannot show, such as a change in
   what a file does.

   **Parked findings about this task — pre-dispatch, main-agent layer.** A
   dispatched `task-implementer` skips this block; in direct mode, run it before
   the red phase. In the `## Parked findings (planning-quality)` section of the
   feature-level `open-questions.md`, read — once — the MEDIUM lines that name
   this task (this task list's path and this task's number). Nothing else in the
   section is read or acted on here; LOW lines stay for the sweep. For each
   line, judge only this task's entry:
   - **The entry already agrees** with the finding → nothing to fix here.
   - **Would anyone have decided differently had the entry said it?** No → a K1
     (*If the plan turns out to be wrong*): fix the entry.
   - Yes → do not fix it and do not ask. Name it in a **▸ Surface-note**: the
     task is built from its entry as written, and a redirect lands as a
     follow-up. A parked MEDIUM read here was graded below blocking; it is not a
     plan-suspect stop.

   In the first two cases drop this task from the line, and delete the line
   once it names no other task and no other place. A MEDIUM or LOW the K1's own
   delta check returns parks as usual (a CRITICAL, HIGH or DECISION-CONFLICT
   follows the K1 rung); this block is not run again for it. Delete the section
   heading once the section is empty. No such lines → nothing to read here.

   **Premise probe — pre-dispatch, main-agent layer.** Before dispatching
   the implementer, confront this task's marked premises against the real
   substrate. **Fires when** the task entry carries a
   `VERIFY-AT-IMPLEMENT` tag (carried here by Stage 5 from an earlier
   stage's unrunnable probe — the tag names the files or symbols it
   constrains), **or** a `Verification:` carrier that planning flagged
   unrunnable or risky. No tag and no flagged carrier → nothing to do;
   skip this and proceed.

   Route by what the premise is about:
   - **In-process premise** (a value, a shape, a code path in this
     repo — not what a page renders, which is runtime-substrate) → answer it yourself with `Read`/`Grep` or a throwaway scratch
     probe per *Inspect over execute*. Cheap; no dispatch.
   - **Runtime-substrate premise** (needs the app running, a service
     reachable, a page rendered) → **one** bounded probe subagent, the
     generic probe primitive — **not** the acceptance-verifier, which
     answers a different question (did the built thing meet its AC) and
     is heavier. Cap: **one extra browser boot per task**. A premise
     needing more than that is not probeable here; leave the tag and let
     the implementer meet it — except what a page renders: ask the owner
     to measure it before dispatch (*Inspect over execute*), and leave the
     tag only if they cannot.

   **On mismatch — the premise is false.** Do NOT dispatch against a plan
   you now know is wrong. Route to the correction protocol (*If the plan
   turns out to be wrong*, below) at whichever rung the mismatch actually
   sits: usually **K1** (the plan's description of reality is wrong;
   intent unchanged) — fix the artifact, audit it, continue.

   **On confirmation — the precondition now holds.** When the probe
   confirms a `VERIFY-AT-IMPLEMENT`-tagged AC's precondition is now
   standing (the infrastructure is up, the secret provisioned), re-declare
   that AC's `Verification:` carrier — method and reference, a K1 in-place
   edit — so the acceptance step fires on it. A satisfied tag that keeps
   its AC carrier-less closes the task with the check unrun.

   **What this does and does not buy.** It removes the *marked-premise*
   share of `plan-suspect` halts — the case where planning already knew
   the premise was unverified and said so. It does **not** eliminate the
   halt class: an unmarked surprise still halts, and `plan-suspect`
   remains the backstop for premises nobody flagged. Claiming otherwise
   would be the same over-reach as claiming the probe makes planning
   correct.

   **Commit the pre-dispatch writes.** Whatever the three checks above wrote —
   path corrections, parked-line changes, premise-probe corrections — is
   committed as one commit, staging and committing in two separate Bash
   calls: before dispatch, or before stopping at a K3 brief. Its subject is
   the one *Commit a correction before any code that follows it* gives —
   `[plan][correction] <slug>` while this task's code commit is not on the
   branch.
   Nothing written → no commit.

   **Task-start class Notify.** Having read the task entry, post one
   **▸ Notify** naming its declared class and reviewer set, so the human
   sees the effort profile as the task opens rather than discovering it at
   the fan-out. Lead with what the task is in plain words; the class letters
   and reviewer initials follow it, never open it:

   > ▸ Task 3 — extracting the redirect-safety module — a new module on an
   > auth surface, so it draws the full review set (class C3 +security;
   > reviewers tqg, pg, sc, sr — tests, plan, simplicity, security).

   No reply is wanted; this does not end the turn. A **legacy task entry**
   with no `Class:` line gets `class unrecorded` rather than an invented
   one — say what is there. This is the last cheap moment to ask for a
   waiver or an upgrade (the *Class override* protocol in /planning Stage
   5): after the fan-out, a waiver saves nothing.

   **Phase-entry dependency check (phased features only — fires before
   phase-branch creation below).** This check runs from the feature branch
   (or, when the operator is already on the phase branch, from there) and
   gates entry into the phase. Conditions for the check to fire:
   - (a) `meta.yml` exists at `.ndf/active/<slug>/meta.yml`
     and carries `phased: true`.
   - (b) Either the current branch is the feature's integration branch
     (`^feature/([0-9]+-)?[^/]+/integration$`) and the operator has named a phase or
     a task contained in a phase folder, OR the current branch is a
     per-phase branch and this is the FIRST task of the phase (no prior
     `[<slug>/<phase-slug>][task-N]` commit on the phase branch; legacy:
     `[<slug>/phase-M][task-N]`).
   - (c) Identify the target phase: if the operator named a task, look up
     which per-phase folder's `tasks.md` contains that task entry; if the
     operator named a phase directly, use that phase — unless its entry
     reads `dropped`: then **Halt** — *"Phase `<phase-slug>` was dropped from
     this feature's plan (see `decisions.md`). Plan the work as a new phase or
     a new feature with `/planning`."*; if a named or picked phase's
     recorded `branch:` exists neither locally nor on origin, **Halt** — *"The
     branch for phase `<phase-slug>` no longer exists. `/planning`'s
     recovery for a started phase whose branch is gone re-creates it from
     the integration branch; then run `/implement` there."*; if `/implement` is
     picking the next unstarted task, scan `meta.yml`'s `phases:` array in
     order and pick the first phase whose `status` is `planned` or
     `in-progress`.

   When the check fires, first verify the per-phase folder exists. Scan
   `.ndf/active/<slug>/` for the per-phase folder matching this phase's
   slug — either `phase-<phase-slug>/` (slug-only; v4.5.1+) or
   `phase-M-<phase-slug>/` (legacy; for features whose phases were created
   under v4.0–v4.5.0). If NEITHER folder exists on disk, the phase has not
   been planned yet — under v4.2's per-phase folder model, feature-level
   `/planning` Stage 5 populates only the `phases:` array in `meta.yml`
   and does NOT create per-phase folders (folders are materialized lazily
   by per-phase `/planning`'s first write). This is a recoverable state —
   the phase simply hasn't been planned yet, not an error. It is nonetheless
   a no-options **Halt**: one fixed recovery path and no choice to make
   in-session. Halt and route the user to per-phase `/planning`:
   *"Per-phase folder for phase `<phase-slug>` does not exist for feature
   `<slug>`. Run per-phase `/planning` for this phase first — invoke
   `/planning phase-<phase-slug>` from inside the feature folder (the
   sub-flow detects the phased feature from `meta.yml`; naming the phase is
   what selects it). That sub-invocation will write the per-phase `spec.md` /
   `design.md` / `tasks.md` and create the folder. Then re-run
   `/implement`."* Name the feature, name the phase, and point at the
   `phases:` array entry's `slug` field as the authoritative phase
   identifier. Do NOT improvise — the per-phase /planning sub-invocation
   is the only path to producing valid per-phase artifacts (see
   planning.md's *Per-phase planning sub-flow* section and METHODOLOGY's
   phased-features cadence).

   If the per-phase folder exists, read the per-phase `design.md` at
   `.ndf/active/<slug>/<phase-folder>/design.md` — where `<phase-folder>`
   is whichever shape the feature uses (`phase-<phase-slug>/` slug-only,
   or legacy `phase-M-<phase-slug>/`).
   This file MUST carry a `**Depends on:**` line near the top (per
   planning.md's per-phase design requirement; `**Depends on:** none` is
   the valid form when there are no cross-phase dependencies). If the
   `**Depends on:**` line is absent, halt with the command-level
   anomalous-state path: name the feature, name the phase, point at the
   per-phase `design.md`, and state that the `**Depends on:**` line is
   required.

   The `phases:` array entry's `status` field is the **single source of
   truth** for phase lifecycle state. There are no `phases_complete` /
   `phases_active` / `phases_planned` counter fields in `meta.yml` — counts
   are derived by traversal of the `phases:` array, not maintained
   separately.

   If the `**Depends on:**` line names other phases, verify each named
   dependency has shipped before starting work. Two acceptable signals
   that a dependency phase has merged to the feature branch:
   - The feature's `meta.yml` `phases:` array entry for the dependency
     phase reads `status: shipped` (the
     `[<slug>/<phase-slug>][meta] phase-close` commit — legacy:
     `[<slug>/phase-M][meta] phase-close` — which lives on the
     phase branch and integrates to the feature branch via the merge —
     is what flipped this field).
   - The dependency phase's merge into the feature branch is reachable from
     the current branch (`git merge-base --is-ancestor <dep-merge-sha> HEAD`
     succeeds), where `<dep-merge-sha>` is the commit the
     `feature-<slug>-phase-<dep-phase-slug>-complete` tag (legacy:
     `feature-<slug>-phase-M-complete`) points to on the feature branch.

   The `phases:` array `status` is the primary signal; the tag/ancestor
   check is a defense-in-depth cross-check when the operator is verifying
   manually. If `status: shipped` is set but the tag isn't reachable (or
   vice versa), halt with the command-level anomalous-state path naming
   both signals — this indicates a broken commit or a meta.yml that
   wasn't flipped atomically with the merge.

   If any named dependency has `status` other than `shipped`, halt with
   the decision-request format (per `.claude/ndf/ask-formats.md`). Phrase the halt message in
   terms of the `status` field — "Phase `<dep-phase-slug>` is
   `status: <current-status>` in `meta.yml`'s `phases:` array; cannot
   start this phase until dependencies ship." Name the missing dependency,
   point at the dependency phase's branch
   (`feature/<slug>/phase-<dep-phase-slug>`; legacy:
   `feature/<slug>/phase-M-<dep-phase-slug>`), and ask
   the human whether to wait, start work on a different phase, or proceed
   anyway with an explicit override (the override should be a `decisions.md`
   entry recording the rationale; feature-local under
   `.ndf/active/<slug>/decisions.md` since the override is
   scoped to this feature's phasing). This check is in addition to the
   existing foundation-document precondition (above the Implementation
   workflow) and the tasks.md presence check at /implement entry.

   **Phase-branch creation (phased features only — fires after the
   dependency check above passes).** When the operator invokes `/implement`
   from a feature branch on a phased feature, `/implement` cuts the
   per-phase branch lazily on first entry into the phase. This is the
   canonical creation point for per-phase branches whose `meta.yml` entry
   currently reads `branch: null`. The per-phase commit shape introduced
   here is `[<slug>/<phase-slug>][meta] phase-start` (legacy:
   `[<slug>/phase-M][meta] phase-start`; recorded in CLAUDE.md's
   Git discipline section alongside the per-task shapes and the other two
   phase-scoped shapes — `phase-close` on the phase branch, and
   `phase-merge (no-ff)` on the feature branch under the no-ff merge
   strategy only).

   **Phase shape for this phase.** Phase shape is fixed at first-phase
   materialization time and held constant within a feature — every phase
   under the same feature uses the same shape (slug-only OR M-prefixed).
   Detect the prevailing shape by reading existing per-phase folder names
   under `.ndf/active/<slug>/`: if any folder matches
   `phase-M-<phase-slug>/` (with a numeric `M`), the feature's phase shape
   is M-prefixed and the new phase branch / folder / commits / tag must
   use that shape; otherwise (no existing phase folders OR all existing
   phase folders are slug-only `phase-<phase-slug>/`), use the slug-only
   shape. The same rule applies to the `meta.yml` `branch:` field — the
   value stored matches the branch shape actually cut.

   Conditions — all four must hold; otherwise this step is a silent no-op:
   - (a) Current branch is the feature's integration branch, NOT a
     per-phase branch: `^feature/([0-9]+-)?[^/]+/integration$`. The optional
     `([0-9]+-)?` accepts legacy `<NNN>-<slug>` features.
   - (b) `meta.yml` exists at `.ndf/active/<slug>/meta.yml`.
   - (c) `meta.yml` carries `phased: true`.
   - (d) The operator's invocation has named a specific task or phase
     (per the "Task pickup on a phased feature's integration branch" rule
     in Branch derivation — picking the next phase silently is not
     allowed on the feature branch when the candidate is ambiguous).

   When all four hold, execute the following sequence (the target phase
   has already been identified by the dependency check above, which
   has also already verified the dependencies have shipped):

   1. **Verify the phase has `branch: null` in `meta.yml`.** If the phase
      entry already has a non-null `branch:` value that exists neither
      locally nor on origin, Halt as the dependency check (c) above does
      (the branch is gone; `/planning`'s recovery re-creates it). If it
      does exist, the phase branch
      already exists — surface a decision-request (per `.claude/ndf/ask-formats.md`): name
      the existing branch (the `branch:` value verbatim — either
      `feature/<slug>/phase-<phase-slug>` slug-only or legacy
      `feature/<slug>/phase-M-<phase-slug>`) and ask the
      human whether to switch to it (recommended: `git checkout <branch>`).
      Do NOT re-create or overwrite. The same applies when `meta.yml` still
      reads `branch: null` but origin already has the phase branch
      (`git rev-parse --verify --quiet
      refs/remotes/origin/feature/<slug>/phase-<phase-slug>`, legacy shape
      likewise) — another clone started the phase, and its phase-start
      commit is on that branch, not here; `git checkout
      feature/<slug>/phase-<phase-slug>` picks it up.
   2. **Cut the phase branch from the integration branch HEAD.** The
      branch name uses the phase shape determined above (slug-only for
      new features, M-prefixed for legacy features with existing
      M-prefixed phases): `git checkout -b feature/<slug>/phase-<phase-slug> feature/<slug>/integration`
      (slug-only; v4.5.1+) or
      `git checkout -b feature/<slug>/phase-M-<phase-slug> feature/<slug>/integration`
      (legacy). The phase slug comes from the `meta.yml` `phases:` array
      entry's `slug` field (the canonical source).
   3. **Update `meta.yml` in place via Edit, atomically with the
      phase-start commit (no intermediate filesystem state).** For this
      phase's entry in the `phases:` array: set the `branch:` field to
      the actual branch name just cut (`feature/<slug>/phase-<phase-slug>`
      for slug-only, `feature/<slug>/phase-M-<phase-slug>` for legacy) —
      store the shape verbatim so subsequent reads carry the same shape
      forward. Also set `status: in-progress`, and populate `owner:` from
      `git config user.name` if currently null. Preserve every other
      field (`slug`, `title`, `depends_on`, plus the umbrella-migration
      provenance fields if present and the `phased` / `phase_count` /
      `migrated_from_v3_phases` markers at the top level); implement as
      an in-place Edit, not a full rewrite, so fields don't drop
      silently. NO counter-field updates — there are no
      `phases_complete` / `phases_active` / `phases_planned` fields to
      recompute under v4.2 (the `phases:` array `status` field is the
      single source of truth).
   4. **Commit the meta.yml update.** Use the commit shape
      `[<slug>/<phase-slug>][meta] phase-start` (slug-only) or
      `[<slug>/phase-M][meta] phase-start` (legacy) — singular `[meta]`
      segment, no `task-N` segment (the start is phase-scoped, not
      task-scoped). Scope the commit to ONLY
      `.ndf/active/<slug>/meta.yml` — `git add` that path explicitly and
      nothing else, staging and committing as two separate Bash calls (per
      the close-out commit's two-call rule at Step 10). Phase-start is
      strictly meta + branch existence; no
      other file modifications land in this commit. The commit lands on
      the new phase branch (now the current branch); it does NOT land on
      the feature branch. Push the phase branch to origin so the new
      branch is visible to sister-phase sweeps and to other developers
      on the team.
   5. **Proceed.** Continue with the rest of Step 1 (Deduplication check,
      Existing-code read-before-write rule, Sister-branch sweep,
      Sister-phase sweep) normally.

   Two scopes of commit shape coexist on a per-phase branch (see CLAUDE.md's
   Git discipline section for the full table). Per-task shapes carry
   `[task-N]`: implementation, reviewer or full-verification fix (`[fix]`), close-out
   (`[meta] close-out`). Per-phase shapes have no `[task-N]` segment:
   `[<slug>/<phase-slug>][meta] phase-start` fires here at first phase-task
   entry on the phase branch; `[<slug>/<phase-slug>][meta] phase-close`
   fires on the phase branch at phase close (flipping `meta.yml`'s
   `phases:` entry to `status: shipped`); `[<slug>/<phase-slug>][meta]
   phase-merge (no-ff)` fires on the feature branch only under the no-ff
   merge strategy (under squash or fast-forward the merge produces no
   separate merge commit, so phase-merge is absent — see Step 12-phase for
   the merge-strategy mechanics). Legacy phases substitute `phase-M` for
   `<phase-slug>` in all of the above.

   **Deduplication check.** Before writing new code, search the codebase for
   existing functions, utilities, or patterns that already serve the same
   purpose as what this task requires. Reuse existing code; don't duplicate.
   This is especially important across features — Task 15 shouldn't recreate what
   Task 3 built.

   **Existing-code read-before-write rule.** Before writing any new code that integrates with existing modules, read the files you'll be modifying and at least one file that follows the same pattern you're about to implement. Match the existing style: naming, error handling, import structure, test patterns. If the existing style conflicts with the design, surface it — don't silently introduce a new convention. **Named reuse targets are mandatory reads.** If the spec's `## Brownfield notes` or the design named specific reuse targets (per Stage 4's *Named reuse targets are binding* rule — concrete files/classes/components to reuse rather than reimplement), read them before writing and reuse them rather than shipping a new equivalent; if reuse turns out to be wrong once you see the code, surface it for a `decisions.md` deviation (main-agent layer, Step 10) rather than silently building the equivalent.

   **Sister-branch reverse-direction sweep (multi-feature / multi-developer projects only).** Before red-green-refactor, scan active sister branches for entries that affect the current feature. Skip on greenfield single-developer projects. Procedure:

   a. `git fetch --prune origin` (a merged sister's branch is deleted at its merge; the prune drops its tracking ref), then list active sister branches: `git branch -r --list 'origin/feature/*'` minus every branch of the current feature (`origin/feature/<slug>` and everything under `origin/feature/<slug>/` — a phased feature's own phase branches are covered by the sister-phase sweep). **Also include main:** `git fetch origin main` and treat `origin/main` as one of the branches to scan. A sister feature may have merged to main and had its branch deleted; without including main in the sweep, those changes are invisible. Compare `git log HEAD..origin/main --oneline -- .ndf/ CLAUDE.project.md` to see new commits to shared docs since the current feature branched.
   b. For each sister branch, fetch latest and grep the sister feature's own feature-level `decisions.md` and `open-questions.md` (`.ndf/active/<other-slug>/`), and `.ndf/project/project.md`'s `## Open questions (cross-feature)` section, for the current feature identifier. For `origin/main`, read what changed under `.ndf/project/` since this branch was cut (`git diff HEAD...origin/main -- .ndf/project/` — a merged sister feature's close updated the pages of the parts it touched), and grep the `decisions.md` / `open-questions.md` of the features archived on main since then. Two passes:
      - **Tag pass** — `git fetch origin <sister>:<sister> --quiet` then `git show <sister>:.ndf/active/<other-slug>/decisions.md <sister>:.ndf/active/<other-slug>/open-questions.md <sister>:.ndf/project/project.md 2>/dev/null | grep -nE '\[affects:[^]]*<slug>[^]]*\]'`. Collect any matches. A sister feature's own `[affects: feature-<this-slug>]` tags are the cross-feature record: discovery propagation writes them at the feature level. The `feature/*` glob in step a matches both new slug-only and legacy `<NNN>-<slug>` branches; the `<slug>` token here is the current feature's `$FEAT` (the branch's second segment verbatim) — whether bare slug or legacy `<NNN>-<slug>`. Tags in scanned files may use either shape; the grep substring-matches both. For a legacy `$FEAT` like `004-billing`, also run a second grep on the bare-number form `feature-<NNN>` (`feature-004` in this example) to catch legacy `[affects: feature-<NNN>]` entries that omit the slug.
      - **Body-mention pass** — the same files, grep entry bodies for `<slug>` substring (case-insensitive). This pass catches entries that mention the current feature in prose without a structured `[affects:]` tag.
   c. Build a per-artifact reconciliation grid: rows = each sister branch (and `origin/main`), columns = the system map and pages (`.ndf/project/architecture.md`, `.ndf/project/architecture/`) / `.ndf/project/project.md` (open-questions section + main body) / `.ndf/project/roadmap.md` / sister-feature `decisions.md` / sister-feature `open-questions.md` / sister-feature `spec.md` / sister-feature `design.md` / sister-feature `tasks.md`. For each cell, mark `reconciled` (you've read the relevant entries and their impact on the current task) or `no delta` (no entries touched the current feature). Empty cells are not allowed — every sister × every artifact must be one or the other before starting work. For the `origin/main` row, the sister-feature columns (decisions.md, open-questions.md, spec.md, design.md, tasks.md) are inherently n/a (main has merged feature artifacts under `.ndf/archive/<slug>/` rather than active) — mark those columns `no delta` and reconcile only the project-level docs (the map and pages, project.md, roadmap.md); the archive folder is read-only context, not a reconciliation target.
   d. If any reconciliation cell surfaces a finding that invalidates the current task — the spec assumed an interface that a sister-branch decision changed, or an open question the current task depends on was just resolved with an answer that changes the approach — halt before red. Use the decision-request format (per `.claude/ndf/ask-formats.md`): present the finding, propose options (proceed as planned with caveat, re-plan the task, escalate to feature owner). Wait for human direction before continuing.

   The grid lives ephemerally for the duration of the task — there is no file artifact. If the same sister-branch finding recurs across multiple tasks in this feature, log a `decisions.md` entry on the current branch capturing the constraint so subsequent tasks don't re-discover it. The entry goes in the feature-level `.ndf/active/<slug>/decisions.md`. If the constraint binds sister features too, handle it as /planning's *Decisions that bind beyond this feature* (Stage 4) says.

   **Sister-phase sweep within feature (per-phase branches only).** If the
   current branch is a per-phase branch (matches
   `^feature/([0-9]+-)?[^/]+/phase-([0-9]+-)?[a-z][a-z0-9-]*$` — the second
   optional `([0-9]+-)?` accepts both slug-only `phase-<phase-slug>` and
   legacy `phase-M-<phase-slug>` shapes), run an additional
   scan over sister phase branches of the same feature. This is scoped one
   level down from the cross-feature sweep above — surfacing feature-local
   signals written on a sister phase's branch. Decisions and open questions
   live at the feature level only; there is no per-phase `decisions.md`.
   Cross-phase entries that originated mid-phase live in the feature-level
   `decisions.md`, carrying an `[affects: phase-<phase-slug>]` tag (legacy:
   `[affects: phase-M]`) to identify which phase(s) they touch (see
   METHODOLOGY.md's phased-features section for the placement rationale).
   Procedure:

      i. List sister phase branches:
         `git branch -r --list 'origin/feature/<slug>/phase-*'`
         minus the current phase branch. The `phase-*` glob matches both
         slug-only `phase-<phase-slug>` and legacy `phase-M-<phase-slug>`
         shapes. Fetch each:
         `git fetch origin <sister-phase>:<sister-phase> --quiet`.
      ii. For each sister phase, grep the feature-level `decisions.md` and
          `open-questions.md` (at `.ndf/active/<slug>/`) for
          entries tagged `[affects: phase-<phase-slug>]` (slug-only) or
          `[affects: phase-M]` (legacy) where the phase identifier matches
          the current phase, AND for body mentions of the current
          phase identifier (`<phase-slug>`, `phase-<phase-slug>`, or
          legacy `phase-M` / `phase-M-<phase-slug>`).
          Two passes, mirroring the cross-feature sweep above:
         - **Tag pass** — substitute the current phase's identifiers
           into the regex before invoking grep, scoping the match to
           THIS phase only. Each match must end with `]` (the closing
           bracket of the `[affects: ...]` tag) or with a non-slug
           character (comma, space) — without that boundary, the slug
           `data` would falsely match `phase-data-model]`, and the M
           digit `1` would falsely match `phase-10-foo]`.
           - If the current phase is slug-only (folder `phase-<phase-slug>/`),
             substitute `<phase-slug>` and use:
             `grep -nE '\[affects:[^]]*phase-<phase-slug>(\]|[^a-z0-9-][^]]*\])'`.
           - If the current phase is legacy M-prefixed (folder
             `phase-<M>-<phase-slug>/`, where `<M>` is the position
             digit read from the folder name), substitute both `<M>` and
             `<phase-slug>` and use:
             `grep -nE '\[affects:[^]]*phase-(<phase-slug>|<M>(-<phase-slug>)?)(\]|[^a-z0-9-][^]]*\])'`.
             The legacy branch catches three tag shapes that may
             reference this phase: `[affects: phase-<M>]`
             (position-only), `[affects: phase-<M>-<phase-slug>]`
             (position + slug), and `[affects: phase-<phase-slug>]`
             (slug-only, in the rare case a sister phase under v4.5.1+
             semantics referenced this legacy phase by its bare slug).
           Do NOT use a static `[0-9]+` alternation without per-phase
           substitution — that would match tags targeting OTHER phases
           and surface irrelevant findings.
         - **Body-mention pass** — same files, grep entry bodies for the
           current phase's identifier in any of its valid shapes
           (`phase-<phase-slug>` slug-only, or legacy `phase-M` /
           `phase-M-<phase-slug>`) substring (case-insensitive).
      iii. Add a `sister-phases` block to the reconciliation grid: rows =
           each sister phase branch, columns = feature-level `decisions.md`
           / `open-questions.md` / `current-state.md`. Mark each cell
           `reconciled` or `no delta`. (Sister-phase per-phase folders'
           `spec.md` / `design.md` / `tasks.md` are scoped to that phase's
           work — read them only if the tag pass surfaces a cross-phase
           tag linking back to the current phase.)
      iv. If any sister-phase finding invalidates the current task — a
          cross-phase interface assumed by this task was changed in a
          sister phase's per-phase `design.md`, or an open question this
          phase depends on was just resolved in the feature-level
          `open-questions-resolved.md` — halt before red. Use the
          decision-request format. Wait for human direction.

   Two `[affects:]` tag scopes — keep separate when authoring entries:
   - `[affects: feature-<slug>]` — cross-feature propagation. Entry lives
     at the feature level (`.ndf/active/<slug>/decisions.md` or
     `.ndf/active/<slug>/open-questions.md`), where the sister-features
     sweep reads it; an open question that genuinely spans features goes to
     `.ndf/project/project.md`'s `## Open questions (cross-feature)`
     section, which the sweep reads too. Legacy form
     `[affects: feature-<NNN>-<slug>]` is also recognised.
   - `[affects: phase-<phase-slug>]` — within-feature propagation. Entry
     lives at the feature level (`.ndf/active/<slug>/decisions.md`, or
     `open-questions.md` for a carried verification criterion); there
     is no per-phase decisions.md. Picked up by sister phases' sister-phase
     sweep. Legacy form `[affects: phase-M]` is also recognised.
   An entry can carry both tags if the decision affects both scopes.

   **Scope placement.** Per-task writes belong in the per-phase folder's
   artifacts. Cross-phase decisions, open questions, and current-state
   distillation belong at the feature level. When in doubt, write
   feature-level; the `[affects: phase-<phase-slug>]` tag (legacy:
   `[affects: phase-M]`) carries the scope signal.

2. **Red** — Write a failing test based on the task's acceptance criteria.
   Run it. Confirm it fails for the right reason (the feature doesn't exist
   yet). If it passes immediately, stop — either the test is trivial or the
   task is misdefined.

   **Distinguish failure from error:** A test that throws a syntax error, import
   error, or setup exception is NOT in a valid red state — it's just broken. The
   test must fail because the feature doesn't exist, not because the test itself
   doesn't compile. If you wrote code before its test, delete the code and start
   over — tests written to match existing code are retroactive justification,
   not verification.
3. **Green** — Implement the minimum code to make the test pass, following
   the plan exactly. Do not add anything beyond what the test requires.
4. **Refactor** — Clean up the implementation while keeping the test green.
   Remove duplication, improve naming, tighten interfaces. Keep comments to
   non-obvious *local* behavior; design rationale and `.ndf/` record references
   belong in the records (the source of truth for *why*), not narrated or cited
   in code comments — a comment that restates a decision goes stale when the
   record moves. Follow the project's `conventions.md` documentation policy for
   docstring style and comment density.
5. Run the project's verification commands on the tests this task touches,
   with lint and type check. Do not continue if anything fails. The whole
   test suite is not run here: the main agent runs the project's full
   verification once, on the task's final code, after the review (Step 9.7).

   **Which tests to run.** Select them from this task's changes, never from
   its size:
   - every test file this task created or changed;
   - the tests the task's test plan names;
   - the test code inside a source file this task changed, and the test
     files in that file's own directory or package;
   - the existing tests that exercise a source file this task changed — the
     ones the related-tests command in `.ndf/project/testing.md`'s
     `## Suite execution` lists, when that section names one; otherwise every
     test file that imports or names the changed file's module or path (one
     search of the test directories).

   An empty selection runs no tests here; the log's first line then reads
   `tests run: none`.

   Run them with the form for chosen tests that `## Suite execution` gives,
   when it gives one; otherwise with the test command from `CLAUDE.project.md`'s
   *Verification commands*, given the selected test files the way its runner
   takes them (a path argument or a name filter; a runner that builds per
   package, such as Go's, takes the selected files' package directories or a
   name filter, never the files). When that runner cannot run
   a chosen set of tests, run the whole test command. The log's first line
   names the selection (below).

   **Verification snapshot.** Redirect the verification output to
   `.claude/orchestrator/last_verification.log`, in a dispatched run and a
   direct one alike; `test-quality-gate` reads it for what the tests did.

   **Issue ONE Bash call per command** — do NOT combine the verification
   commands into a single compound shell expression with `(...; ...; ...)`.
   Claude Code's Bash allow-list is a prefix matcher; a compound expression
   starts with `(`, not with your test runner (e.g. `pytest`, `npm test`), so it falls outside the
   allow-list and pauses for permission approval, defeating the autonomous
   loop. Per-command calls each match their own `Bash(<your-cmd>*)` allow
   entry. Note: bash `>` and `>>` redirections write the file directly
   through the shell — they do NOT go through Claude Code's Write tool, so
   the plan-check hook does not fire on these redirections.

   **Run each command in the background, and wait for it in this turn.** A
   foreground Bash call is cut off at its time limit (two minutes unless the
   call sets more, ten at most) while the command runs on, so the call's
   result is lost. Start every verification command with the Bash tool's
   `run_in_background: true` and `timeout` 7200000 (two hours): the call is
   the same command with the same redirection, so it still starts with your
   command, and the command's whole output goes to the log. Then, for each
   one:
   - **Stay in this turn until it has finished.** Do not end your turn or
     write a report while a verification command is running: once your turn
     ends, the command may be stopped, and its result may never reach you.
   - **Wait until the harness reports that it finished, with this foreground
     Bash call** (`timeout` 600000): `until [ -s <output-file> ]; do sleep 5; done`,
     where `<output-file>` is the path the start call's result names. That
     file stays empty while the command runs, and the harness writes the
     outcome into it when the command ends. The call needs no permission
     approval; other wait forms can need approval or be blocked. If the wait
     comes back moved to the background, issue it again — unless the
     completion notice carrying the start call's ID has already arrived:
     then the command has finished.
   - **Take the outcome of the start call** — the line in its `<output-file>`
     (read it with the Read tool), or the completion notice carrying its ID.
     A notice for a wait call says nothing about the verification. Only exit
     code 0 is a pass; any other exit code, `[killed]` or a stopped command
     is a failure, whatever the log says.
   - **Read the result in the log**, `.claude/orchestrator/last_verification.log`.
   - **Start the next command only when this one has finished** — all of
     them write to the same log.

   Concretely (substitute for your stack):
   ```
   mkdir -p .claude/orchestrator
   echo "tests run: <selected test files>" > .claude/orchestrator/last_verification.log
   <test-cmd> <selected test files> >> .claude/orchestrator/last_verification.log 2>&1
   <lint-cmd> >> .claude/orchestrator/last_verification.log 2>&1
   <typecheck-cmd> >> .claude/orchestrator/last_verification.log 2>&1
   ```
   `mkdir` and `echo` run in the foreground; each of the other three is one
   background call, waited for as above. The `echo` writes; the other three
   append. Replace `<test-cmd>`,
   `<lint-cmd>`, `<typecheck-cmd>` with your project's stack equivalents (e.g.
   `pytest`, `npm test`,
   `cargo test`, etc.) — and add the matching `Bash(<your-cmd>*)` entries
   to your project's `.claude/settings.json` allow-list, or each call will
   pause for permission approval. Add `.claude/orchestrator/` to
   `.gitignore`.

   **Evidence rule:** Every claim that tests pass, lint is clean, or the build
   succeeds must be backed by a fresh command run in this session — not a prior
   run, not extrapolation, not confidence. Run the command. Read the full output.
   Only then state the result.

   **Rationalization prevention** — if you catch yourself thinking:
   | Thought | Response |
   |---------|----------|
   | "Should work now" | Run the verification |
   | "I'm confident" | Confidence ≠ evidence |
   | "Just this once" | No exceptions |
   | "Part of the selection is enough" | Run every test the selection names |
   | About to say "Done!" before running verification | Stop. Run it first. |

   **When verification fails.**

   **Rule 1: Fix budget.** You have 3 attempts to fix a verification failure.
   Each attempt = investigate → hypothesize → smallest change → re-verify. After
   3 failed attempts, HALT and escalate to the human. Do not attempt fix #4
   without an architectural discussion. Log each attempt briefly in the task file
   (what you tried, what happened).

   **Rule 2: Root cause before fix.** Do not change code until you can state a
   hypothesis: "I think X is the cause because Y." Read the full error output.
   Check git diff for recent changes. Trace the data flow. If you find yourself
   changing code without a hypothesis, stop — you're guessing.

   **Rule 3: One variable at a time.** Each fix attempt changes exactly one thing.
   If you change two things and the test passes, you don't know which one fixed
   it — and the other change may be wrong.

   **Red flags** (if you catch yourself thinking any of these, stop):
   - "Quick fix for now, investigate later" → investigate now
   - "Just try changing X and see if it works" → form a hypothesis first
   - "Skip the test, I'll manually verify" → never skip
   - "One more fix attempt" (when already tried 2+) → HALT
   - Each fix reveals a new problem in a different place → architectural issue, stop fixing symptoms

   For complex failures (multi-component, intermittent, or after 2 failed
   attempts), use the full debugging methodology:

   **Phase 1: Root Cause Investigation.** Read the full error output — stack
   traces, error codes, line numbers. Don't skip past them. Reproduce
   consistently. Check recent changes via git diff. In multi-component
   systems, add diagnostic logging at each boundary. Trace data flow
   backward from the error to the source of the bad value.

   **Phase 2: Pattern Analysis.** Find similar working code in the same
   codebase. Read reference implementations completely. List every
   difference between working and broken code, however small.

   **Phase 3: Hypothesis and Test.** Form a single, specific hypothesis:
   "I think X is the cause because Y." Test with the smallest possible
   change. One variable at a time.

   **Phase 4: Fix Implementation.** Create a failing test that reproduces
   the bug. Implement a single fix addressing the root cause. Verify: test
   passes, the selected tests pass, original issue resolved.

   **Phase 4.5: Architecture Review (after 3+ failed fixes).** If each fix
   reveals a new problem in a different place, stop fixing symptoms. The
   pattern indicates an architectural problem. Discuss with the human.

   **Step 5b — light acceptance-verification check (implementer side,
   pre-commit).** Re-read this task's acceptance criteria in the task file.
   For **each** AC that carries a `Verification:` sub-bullet naming a
   **light** method (`state assertion` or `golden-output diff`), run that
   check now, in this same verification turn — they are
   mechanical (a binary pass/fail from a command, no running server, no
   interpretive judgement of your own output), so they belong here alongside
   the test suite, not in a separate review. Read the matching family entry
   in `.ndf/project/testing.md`'s `## Verification recipes` for the concrete
   method + ground-truth reference, run it, and capture the evidence into
   `.claude/orchestrator/last_verification.log` (same redirection, background
   run and wait as the verification commands above). A light carrier that fails is a
   verification failure like any other: self-fix through the **existing
   3-attempt fix budget** (Rule 1 above) — no new machinery, no new halt
   path. A `Verification: none — <reason>` sub-bullet is a no-op (the
   reason already satisfied the planning gate), and so is
   `Verification: moved — task <N>` (the check is owed at task <N>, not
   here). **Any carrier naming a
   heavy method (`rendered-output check` / `real-system exercise`) is NOT
   run here** — those defer to the main-agent step (Step 9.5) after the
   reviewer pass, even when the same task also carries light carriers; do
   not attempt them from the implementer.

   **No `Verification:` carrier anywhere on the task → this check is a
   no-op, and Definition-of-Done verification is tests, lint and type check
   only.** A task written without carriers is verified that way.

6. **Definition of Done check** — before committing, verify:
   - [ ] All acceptance criteria from the task file are met
   - [ ] Per-task acceptance verification satisfied (light `Verification:` carriers passed pre-commit at Step 5b; heavy carriers deferred to the post-commit acceptance-verification step; **no carrier → trivially satisfied**)
   - [ ] Tests cover happy path and at least one error path
   - [ ] The selected tests, lint and type check green (Step 5) — verified this session, not assumed; the full suite runs at the task's close (Step 9.7)
   - [ ] Verification evidence is fresh (commands were run in this session)
   - [ ] File changes match task scope (no extra files modified)
   - [ ] If any decisions were made, they're noted for the main agent to append to the feature-level `.ndf/active/<slug>/decisions.md` (Step 10 main-agent layer; the implementer does not write to decisions.md itself). A contract or invariant the decision fixes reaches the system description at the feature's close (Step 10 *Decision placement*).

7. Commit. Message format: `[<slug>][task-N] <short description>` for a flat feature; `[<slug>/<phase-slug>][task-N] <short description>` inside a phased feature on a per-phase branch (legacy: `[<slug>/phase-M][task-N] <short description>` when the feature's phases are M-prefixed); on an amendment branch the prefix is the parent feature's `<slug>` (the amendment is tracked by branch + folder, not by the prefix). Legacy features substitute `<NNN>-<slug>` for `<slug>` — `$FEAT` (the branch's second segment verbatim) is the canonical identifier. Never commit a failing state. After the commit succeeds, end your work and emit the TASK_REPORT block (see "Main-agent orchestration" above for the contract). This is the last step of the implementer's work. **Direct-mode squash note:** if you are running `/implement` directly (not as a dispatched `task-implementer`) AND the project sets `Squash per-task commits: on` (`CLAUDE.project.md`), record this commit's sha now — `git rev-parse HEAD` — and keep it; Step 10's squash needs it as the code-commit sha, and the reviewer-fix and close-out commits will move HEAD past it before then. In a dispatched run the implementer returns this sha in the TASK_REPORT `commit:` field, so no capture is needed there.

> **Role swap (the canonical implementer ↔ main-agent boundary).** Steps 1–7
> are implementer-side: when this /implement command body is in a dispatched
> `task-implementer` subagent's prompt, "you" means the implementer through
> Step 7 (commit + emit TASK_REPORT). When /implement is invoked directly in
> the main session (no `task-implementer` dispatch), "you" means the main
> session doing the implementer work through Step 7. Steps 8–12 are
> main-agent-side: the main agent that dispatched `task-implementer` (or the
> main session that just ran Steps 1–7 directly) takes over post-commit. If
> you are a dispatched `task-implementer` subagent reading this command
> body, your work ends after Step 7. Do NOT proceed into Step 8 — that is
> the dispatcher's job.

8. **Run review agents in parallel** (main-agent layer — `task-implementer`
   does NOT run reviewers; see its agent body for the inline-self-review
   prohibition). The main agent (the session that dispatched `task-implementer`,
   or the main session itself for direct /implement invocations) determines
   the reviewer set, dispatches the set as concurrent leaf subagents in a
   single message, and aggregates findings.

   **Step 8.1 — reviewer-set checklist (machine-checkable).** Walk through
   this checklist explicitly and record yes/no for each row by writing a
   line to `.claude/orchestrator/reviewer-set-<slug>-task-<M>.log` (one
   file per task; e.g., for feature `auth-cleanup` task 12, run
   `echo "tqg=yes, pg=yes, sc=yes, sr=no" >
   .claude/orchestrator/reviewer-set-auth-cleanup-task-12.log`). Use `$FEAT`
   (the branch's second segment verbatim — bare slug for new features,
   `<NNN>-<slug>` for legacy features) as the `<slug>` token in the
   filename; this prevents collisions across features (e.g.
   `reviewer-set-auth-cleanup-task-12.log` vs
   `reviewer-set-005-db-connectivity-task-12.log`).
   **For amendment runs**, substitute `<slug>-amendment-<NN>` for `<slug>` so
   the amendment's reviewer-set history doesn't collide with the parent
   feature's (e.g., `.claude/orchestrator/reviewer-set-auth-cleanup-amendment-02-task-3.log`).
   **For hotfix runs**, substitute the slug `hotfix-<slug>` (matching the
   hotfix folder name) — e.g., `.claude/orchestrator/reviewer-set-hotfix-<slug>-task-<M>.log`.
   Hotfix runs typically have a smaller reviewer set (tqg + sr per the
   hotfix protocol; sc and pg are skipped).
   **For per-phase branches in a phased feature**, substitute
   `<slug>-<phase-slug>` (slug-only) or `<slug>-phase-M` (legacy) for `<slug>`
   so a phase's reviewer-set history doesn't collide with sister phases of
   the same feature (per-phase task numbering restarts at 1 each phase —
   structural under v4.2 because each phase has its own `tasks.md` — so
   feature `auth-cleanup` phase `tokens` task 3 and feature `auth-cleanup`
   phase `sessions` task 3 would otherwise share
   `reviewer-set-auth-cleanup-task-3.log` and overwrite each other) — e.g.,
   for feature `auth-cleanup` phase `sessions` task 3, run
   `echo "tqg=yes, pg=yes, sc=yes, sr=no" >
   .claude/orchestrator/reviewer-set-auth-cleanup-sessions-task-3.log`
   (slug-only); on a legacy M-prefixed phase, the filename would use
   `reviewer-set-auth-cleanup-phase-2-task-3.log`. The phase identifier
   comes from the per-phase branch (`feature/<slug>/phase-<phase-slug>` or
   legacy `feature/<slug>/phase-M-<phase-slug>`); use the phase segment
   verbatim minus the `phase-` prefix.
   The feature-and-task-number naming prevents collisions across features
   (feature `auth-cleanup` task 12 and feature `payment-flow` task 12 would
   otherwise overwrite each other); the phase-number extension prevents
   collisions across sister phases of the same feature. The file lives
   alongside the verification snapshot and is gitignored — per-session
   audit, not durable history. It captures the dispatcher's reasoning for
   later human review. The recording happens BEFORE Step 8.3
   dispatch, not after — so no commit amend is needed.

   **Dispatch keys on facts about the diff and on the task's declared
   profile — never on task size.** Effort scales with risk, not size: a
   small task that moves an interface or touches an auth path gets the
   same reviewers as a large one, and a large task that trips nothing gets
   none beyond `tqg`. Read the task entry's `Reviewers (declared)` line
   (Stage-5 authored — /planning's Task format), then walk the rows below
   against the committed diff.

   **The declared set is a floor, not a ceiling.** Dispatch the union of
   what the plan declared and what the diff trips. A reviewer the diff
   trips but the plan did not declare is *promoted* onto the set at Step
   8.2 (the plan under-read the work). A reviewer the plan declared but
   the diff does not independently trip is dispatched anyway (the planner
   saw a contract or interface touch this diff's shape does not show).
   The **only** subtraction is an audited waiver (the *Class override*
   protocol in /planning Stage 5, available mid-loop here as well as at
   plan review); nothing else removes a reviewer the diff or the plan
   asked for. A waiver is recorded before dispatch, in the reviewer-set
   log and the feature's `decisions.md` — never applied silently.

   **Legacy task entries** carry a `Size:` field and no `Reviewers
   (declared)` / `Class:` line. They need no migration and are not
   defective: the floor is simply empty, so dispatch is whatever the diff
   trips. Do not infer a declared set from the old size field — size never
   licensed a reviewer under this table.

   - [ ] **test-quality-gate (`tqg`)** — fires when the diff touches any
         code or test path. A commit wholly inside planning artifacts or
         docs does not trip it.
   **Two terms these rows turn on, defined once.** A **public symbol** is
   anything outside the module can reference: an export, a component prop,
   a route, a published type — not an access modifier, which many stacks
   lack. A **signature change** is one that forces an existing caller's
   call site to change; a purely *additive* optional parameter or prop is
   not one.

   - [ ] **plan-guardian (`pg`)** — fires on ANY of:
         (a) a signature change on an existing public symbol,
         (b) a new public symbol, module, or dependency,
         (c) the task entry declares `pg` — *Step 8.1 only; not
         evaluable at Stage 5, where the entry is being authored*.
   - [ ] **simplicity-challenger (`sc`)** — fires on ANY of:
         (a) a new public symbol, module, or dependency,
         (b) a new abstraction or pattern file,
         (c) the task entry declares `sc` — *Step 8.1 only; not
         evaluable at Stage 5, where the entry is being authored*.
   - [ ] **stack-canon-reviewer (`scr`)** — **does not fire here.** It is a
         Stage-4 design reviewer only (see /planning Stage 4); no Step-8
         dispatch. Listed so its absence reads as intended, not as an
         omission.
   - [ ] **security-reviewer (`sr`)** — fires on ANY of:
         (a) authentication or authorization logic,
         (b) credential storage, retrieval, or access patterns,
         (c) data access or query construction,
         (d) environment variables (read or write — including reading
         `os.environ` / `process.env` / equivalent for runtime config),
         (e) data isolation boundaries (tenant, user, session scoping),
         (f) the task entry declares `sr` — the floor applies to every
         reviewer, this one included.

         **Stated residual — session lifecycle.** (e) covers session
         *scoping* — an isolation boundary. Session *lifecycle* (rotation
         on privilege change, expiry, cookie `sameSite` / `secure` /
         `httpOnly` attributes) is not an isolation boundary and no row
         here names it, though /planning's Stage-4 screen does. In
         practice such code usually sits in an auth module, which Step
         8.2's file-level check catches — but that is a tendency, not a
         guarantee.

         **Stated residual — a validator touched alone.** A pure
         input-validating function in a utility module — an allowlist
         regex, a path joiner, a deserializer — changes no signature,
         adds no symbol, and touches no auth path or query. Modified on
         its own, it trips no row here, and the file-level check at Step
         8.2 does not recognise it either. Its catches are both at
         **planning** time: the Stage-4 security screen when the design is
         authored, and a `Reviewers (declared)` entry from a planner who
         knows what the file is. The scope-close backstop is **not** one —
         that dispatches plan-guardian, a plan-adherence reviewer, and a
         validator loosened in line with its design draws no plan-adherence
         flag. **Named, not hidden** — the same footing as the
         plan-adherence residual /planning records.
   - [ ] **planning-quality (`pq`)** — fires if the task's diff touches ANY of:
         `.ndf/active/<slug>/` (the current feature's folder,
         including its `amendments/` subtree and any `phase-<phase-slug>/`
         or legacy `phase-M-<phase-slug>/` per-phase subtrees),
         `.ndf/project/`, `CLAUDE.project.md`.
         These are the planning + foundation documents whose internal consistency
         the agent guards. The Planning-quality gate rule (in /planning) fires
         this agent automatically when those paths are written during /planning;
         this checklist row covers the case where a /implement task touches one
         of them.

         Whichever dispatch point fired it — this row, or another the
         *Planning-quality gate* paragraph at the top of this file names, or
         /planning's gate — the response is the same ladder: CRITICAL and HIGH block, MEDIUM and LOW park, and a
         DECISION-CONFLICT halts for the human. A pq dispatched
         from this row aggregates through Step 9 with the rest of the set;
         Step 9 says how its blocking findings are handled there.

   The Step 8.1 checklist is the dispatch contract during feature
   implementation — walk it explicitly; do not rely on description-driven
   subagent firing.

   **Step 8.2 — diff sanity check (catches checklist mistakes).** Run
   `git diff --stat HEAD~1` from the root of the tree the task committed
   into — the worktree, if you are working in one — to see the
   file-level surface of the just-committed task. If any of these patterns
   match the diff but the corresponding reviewer is not yet in your set,
   ADD it before dispatching:

   - File path matches a module whose name signals an auth, security,
     credential-storage, tenant-isolation, IAM, or permissions concern
     (examples — substitute your stack's equivalents: `auth/`, `security/`,
     `credentials/`, `tenant/`, `iam/`, `permissions/`) → security-reviewer
   - Diff includes new or changed environment-variable access or
     secrets-config reads (examples — substitute your stack's equivalents:
     `os.environ[...]`, `process.env.*`, `os.getenv(...)`, `std::env::var`,
     `dotenv` loaders, typed-config readers such as `Settings()`)
     → security-reviewer
   - Diff includes new database queries, ORM calls, or data-access
     patterns → security-reviewer
   - Diff introduces a new pattern, interface, or architectural component
     — heuristic includes: new public symbol, new module, new data shape
     passed across module boundaries, AND modified interface signature
     on an existing public symbol → plan-guardian + simplicity-challenger
     (regardless of how small the task is)
   - Diff includes any of `.ndf/active/<slug>/` (current
     feature root including its `amendments/` and per-phase
     `phase-<phase-slug>/` or legacy `phase-M-<phase-slug>/` subtrees),
     `.ndf/project/` (project-level planning + foundation files), or
     `CLAUDE.project.md` → planning-quality

   The sanity check is NOT a halt trigger — adding a reviewer caught here
   is normal flow (and update the reviewer-set log file accordingly).
   Misses caught after the dispatch round (post-commit, by human prompt
   or by another reviewer's findings hinting at it) are handled by
   dispatch-and-aggregate-normally per Step 9 — also no halt, only an
   audit-log line in the same `reviewer-set-<slug>-task-<M>.log` file
   (or per-phase / amendment / hotfix variant per Step 8.1) noting the late addition.

   **Promotion — one-way, in-flight, audited.** When the re-derivation
   above trips a reviewer the plan did not declare, *promote* it: dispatch
   it on the diff that is already committed. Promotion never triggers
   rework and never reverses within the task — a reviewer that joins the
   set stays in it. Promote on any of:

   - the re-derivation trips a reviewer the plan did not declare;
   - the implementer reports work outside its declared scope;
   - a reviewer's finding references a surface outside the declared profile;
   - a verification failure implicates an undeclared surface;
   - the implementer returns `plan-suspect` **and the correction (K1 or
     K2) resumes the task** — promote on the eventual commit. A
     `plan-suspect` halt on its own has no committed diff to review, so
     there is nothing to promote onto until the task lands.

   Render each promotion as a **▸ Notify** (proceeding; no reply wanted)
   and append the reason to `reviewer-set-<slug>-task-<M>.log`:
   `promoted: sr (diff touches session scoping; plan declared tqg,pg)`.

   **Waiver precedence — facts beat judgments.** A human waiver (the
   *Class override* protocol in /planning Stage 5)
   binds the *declared* profile — the forecast the human was shown. A
   fresh mechanical trip from the actual diff is **new evidence**, not a
   re-litigation of the waived judgment, so the ratchet re-promotes over
   it and the Notify names the waiver it overrode: `▸ Promoted security-
   reviewer — the diff adds a data-access call the plan did not name, and
   the waiver at plan review did not cover it. Re-waive if this is still
   intended.` The human may re-waive on the new facts; the framework does
   not silently honour a waiver the evidence has outrun.

   **A waiver the re-derivation cannot reach stays waived.** The trip
   above comes from Step 8.2's file-level patterns, so a waived reviewer
   is only re-promoted on a surface those patterns recognise. That is the
   bound on "facts beat judgments": it is real where the diff's shape
   announces itself, and absent where it does not. Do not read the
   ratchet as a guarantee that any waiver is temporary.

   **Step 8.3 — dispatch.** Open ONE assistant message containing N `Task` tool-use blocks, where N = the size of your reviewer set (typically 2-4). Do NOT issue them across N turns with one `Task` call per turn — that runs them sequentially, not in parallel. **Diagnostic:** if the assistant message has only one `Task` block when your reviewer set has multiple, you've made the slip — abandon that message and re-dispatch with all reviewers in a single message. They have no dependency on each other's output and run independently. Wait for all to complete; the wall-clock cost is the slowest reviewer, not the sum.

   **While a reviewer is running, edit nothing.** Reviewers read the working
   tree for themselves. While any reviewer you dispatched is still running —
   here, on a re-review, or at any other step that dispatches one — edit
   nothing and commit nothing, not even the fix for a finding another reviewer
   has already returned.

9. **Aggregate findings — auto-fix once, then halt.** Collect all reviewer
   reports. Apply this aggregation in order:

   **Missing-reviewer post-hoc handling (audit, not halt).** If a reviewer
   is added to the dispatch set after the initial Step 8.3 fan-out (caught
   by human prompt, by another reviewer's findings hinting at it, or by
   any other post-hoc signal that the Step 8.1 checklist + Step 8.2 sanity
   check failed to catch), do NOT halt for the human just because a miss
   was caught. The forward-progress action is to dispatch the missed
   reviewer and feed its findings into the normal aggregation below — the
   existing aggregation logic handles whatever the late reviewer flags
   using the same logic it'd apply to any reviewer's output.

   **Audit the miss, however.** When a post-hoc miss is caught, append a
   line to the task's `.claude/orchestrator/reviewer-set-<slug>-task-<M>.log` file
   (or per-phase / amendment / hotfix variant per Step 8.1) noting the late addition
   (e.g., `late-add: sr=yes (caught: human-prompt)`).
   If this is the second or later late-add for the same reviewer in the
   same feature (the feature's earlier reviewer-set logs still on disk show
   it), the repeat is evidence the miss may come from the dispatch rules
   rather than a one-time slip: judge it against the Methodology-awareness
   bar in CLAUDE.md now.

   **Late-re-dispatch awareness.** A reviewer that PASSed at an earlier task's close may surface fresh findings when re-dispatched in a later task's reviewer pass against overlapping code. This is expected, not a contradiction — broader framing in the later task's diff legitimately exposes gaps the earlier task's narrower diff didn't surface. When a later task's reviewer aggregation surfaces gaps in earlier-task code, treat them as normal auto-fix work in the *current* task — do NOT amend the prior task's COMPLETE status retroactively. The audit trail is the new commit (`[<slug>][task-current][fix] <reviewer>: <one-line>`, or the `[<slug>/<phase-slug>][task-current][fix] …` variant in a phased feature — legacy: `[<slug>/phase-M][task-current][fix] …`), not a status edit on the prior task.

   **A LOW from a code reviewer is recorded, never fixed.** `plan-guardian`,
   `simplicity-challenger` and `test-quality-gate` tag every finding CRITICAL,
   HIGH, MEDIUM or LOW. Append each finding tagged LOW to the task's
   reviewer-set log as `low: <reviewer>: <one-line>` and take it no further: it
   gets no fix, no `[fix]` commit and no re-run, and for everything below it is
   not a finding — a reviewer whose worst finding is LOW counts as PASS. The tag
   is the reviewer's: never re-grade it downward, and a finding with no tag is
   not a LOW. A LOW on something its own reviewer's file says is never LOW is
   not a LOW either. A TENSION is untouched by this: a TENSION verdict a
   reviewer returns always goes to the human, and so do findings from
   `simplicity-challenger` and `plan-guardian` that pull opposite ways on the
   same code when either is tagged above LOW. Two such findings both tagged LOW
   are logged like any other LOW — neither is ever acted on, so there is nothing
   to decide.
   `security-reviewer` keeps its own scale, and every one of its findings,
   LOW included, takes the normal path below.

   **All PASS** (no findings to aggregate) → proceed to step 10 (Mark task
   complete).

   **TENSION** (simplicity-challenger and plan-guardian flagged conflicting
   findings on the same code path) → halt for the human. TENSIONs are by
   definition the case where two reviewers disagree on what "right" means;
   an auto-fix attempt would be guessing. Surface both findings, the
   conflicting recommendations, and your interpretation of the tradeoff.

   **Any non-TENSION finding** (CONCERNS, HIGH, CRITICAL, or GAPS) → attempt
   one auto-fix pass:

   **planning-quality is graded by its own severity ladder, not by this
   bound.** When pq is in the reviewer set (Step 8.1's row fired because the
   task's diff touched `.ndf/`), only its CRITICAL and HIGH findings enter the
   auto-fix flow below. Its MEDIUM and LOW findings park per /planning's
   *Parked findings* and consume no fix attempt — the same response they get at
   Step 10 and during /planning. One ladder, whichever entry point fired. When
   the fix for a CRITICAL or HIGH corrects a fact other places state, run Step
   10's *Sweep every carrier before you re-gate* before the re-run.

   **A DECISION-CONFLICT is not a finding on that ladder and never enters the
   auto-fix flow.** It carries no severity tag, and "fixing" it would mean
   re-deciding something the human already decided. Halt for the human from
   this entry point, exactly as Step 10 does from its own.

   **You write the parked line yourself**, with `Edit`, per the authored-records
   rule in *Inspect over execute*. `planning-quality` holds `Read`, `Grep` and
   `Glob` only — it cannot write, so a finding nobody transcribes is a finding
   lost.

   **Prose-only findings take a shorter path — no `[fix]` commit, no
   re-review.** When the entire fix touches only comments, docstrings, prose
   naming, or record text — nothing executable, no test — apply it directly and
   let it ride into this task's close-out commit at Step 10. No dedicated
   `[fix]` commit, no re-review dispatch, and it does not spend the reviewer's
   one fix attempt. Record it in the task's
   `.claude/orchestrator/reviewer-set-<slug>-task-<M>.log` as
   `prose-fix: <reviewer>: <one-line>`, so the log still shows the finding was
   answered. A prose fix that lands in a **source file** is named in the
   close-out commit's `git add` scope alongside the `.ndf/` paths (Step 10) —
   it has no other commit, and an uncommitted fix is a lost one. Note that the
   commit gate's docs-only skip then does not apply, so that close-out commit
   runs the project's commit script.

   **Two exclusions, both about not letting a blocking finding through on a
   judgement call.** `planning-quality`'s CRITICAL and HIGH findings take the
   normal path below, never this one — pq reviews only `.ndf/` records, so every
   pq fix is "record text" by construction, and routing its blocking findings
   here would leave the "reviewer flags AGAIN → halt for the human" gate unable
   to fire for pq at all. `security-reviewer` findings likewise always take the
   normal path: the re-review costs one dispatch and is the confirmation you
   want on that surface.

   The test is what the fix **touches**, not what the finding was **about**. A
   comment describing a behaviour is prose; a renamed symbol, an edited string
   literal, a changed assertion, or a touched test is executable and takes the
   normal path below. A fix that spans both takes the normal path, whole — do
   not split it to qualify. If you are unsure, it is not prose-only.

   - Read the finding and identify the smallest change that addresses it.
   - Apply the change directly via the main agent's `Edit` tool (in-place
     on the just-committed code; this becomes a follow-up commit, not an
     amend, so the SHA the implementer reported in TASK_REPORT remains
     valid). Use commit message format `[<slug>][task-N][fix] <reviewer>:
     <one-line fix summary>` for flat features (or `[<slug>/<phase-slug>][task-N][fix] …`
     inside a phased feature; legacy: `[<slug>/phase-M][task-N][fix] …`) so a reader of the feature's history can distinguish the
     original implementer's commit from main-agent auto-fix follow-ups
     (the idempotency check looks for the code commit, `[<slug>][task-N]`
     followed by a space, so a re-run still finds this task as committed and
     a `[fix]` commit is never taken for it).
   - Re-run only the reviewer that flagged (not the full set). **Send it the
     finding, verbatim as the reviewer wrote it** — the re-dispatch is a fresh
     context that has never seen the report it is being asked to re-check, and
     the fix on its own does not say what it was answering. Name the fix commit's
     sha and dispatch on Step 8.3's terms. Then record it:
     append `re-review: <reviewer>=<verdict>` (PASS when the worst finding
     from `plan-guardian`, `simplicity-challenger` or `test-quality-gate` is
     LOW, with the LOWs logged as above) to the task's
     `.claude/orchestrator/reviewer-set-<slug>-task-<M>.log` (or per-phase /
     amendment / hotfix variant per Step 8.1) — e.g.
     `re-review: tqg=PASS`. One line per re-dispatch. The log now records
     both directions of set error: `late-add:` for a reviewer that should have
     fired and didn't, `re-review:` for the set that did fire.

     **Anti-pattern — a fix round is not a second review round.** After a fix
     lands, the reasoning "the code changed, so re-run the whole set to be
     safe" sounds careful and is wrong. The other reviewers already returned
     their verdict on this task, and the fix addressed one reviewer's finding
     — re-fanning the full set re-asks a question nobody raised, at N× the
     cost, and is the single most expensive slip available in this loop. Only
     the reviewer that flagged re-runs. If a fix is broad enough that you
     believe it genuinely invalidates another reviewer's PASS, that is a
     plan-suspect signal to surface, not a licence to re-fan silently.
   - If it now PASSes, proceed to the next unresolved finding (if any) and
     repeat until the set is clean, then go to step 10.
   - If the reviewer flags AGAIN after the single fix attempt, halt for
     the human. The bound is one fix attempt per reviewer per task, plus one
     in Step 9.7's review of a full-verification fix, full
     stop — no judgment call about whether the second flag is "the same"
     finding or "a different" one. The reviewer's PASS/non-PASS status
     after the re-run is the only gate: PASS → proceed, anything else →
     halt. **One exception, and it is the same ladder as everywhere
     else:** for `planning-quality`, a re-run returning CONCERNS whose
     highest severity is MEDIUM satisfies this gate — park and proceed.
     Only a CRITICAL, a HIGH, or a DECISION-CONFLICT on the re-run halts.
     Without that carve-out this gate reinstates the blocking MEDIUM one
     step after the ladder above removed it — and a fix pass whose own edits
     supply the next MEDIUM is exactly the shape pq warns about when it says
     never to inflate a severity. For `plan-guardian`,
     `simplicity-challenger` and `test-quality-gate`, a re-run whose worst
     finding is LOW is a PASS here — proceed. A MEDIUM on
     their re-run still halts: nothing sweeps a code finding later.

   The bound is "one fix attempt per reviewer per task," not "one
   fix attempt per finding" — if a reviewer raises three findings and one
   fix addresses all three, that's one attempt; if a reviewer raises one
   finding and the fix doesn't take, that's one attempt and you halt.

   **Review response protocol** (during the auto-fix attempt):
   - If the finding is unclear, do NOT guess — halt for the human. Partial
     understanding leads to wrong fixes; halting at unclear is cheaper than
     fixing wrong and re-flagging.
   - No performative agreement ("You're right!", "Great point!"). Just fix
     it, or halt.
   - If you believe a finding is wrong — the reviewer misread the code, the
     plan, or a convention — do not fix it and do not drop it: carry it into
     that reviewer's single re-run. The re-dispatch sends every finding
     verbatim as the reviewer wrote it; beside the one you contest, add your
     evidence — the `file:line` it missed, or a decision recorded before the
     finding was raised (a decision written in answer to a finding is a plan
     correction and takes the rungs under *If the plan turns out to be
     wrong*). The re-run's verdict is the only gate, as above: PASS →
     proceed, and log `withdrawn: <reviewer>: <one-line> — <evidence>` next
     to the `re-review:` line; anything above LOW → halt for the human with
     the finding and your reasoning. The tag decides, never your own
     judgment. Not contestable — straight to the human: a CRITICAL or HIGH;
     a finding with no tag; any `security-reviewer` finding; a `test-quality-gate` finding on its
     security carve-out surface (if unsure whether it is, it is); a
     `plan-guardian` finding from its back-check of an in-flight plan
     correction; a TENSION. This is Step 9's reviewer pass; a delta review
     under the correction rungs and the scope-close backstop keep their own
     routing.

   **Step 9.5 — heavy acceptance verification (main-agent layer).** Runs
   after the reviewer aggregation above (Step 9) and before marking the task
   complete (Step 10), at the same dispatch surface as the reviewer fan-out.
   This step belongs to the main agent (the session that dispatched
   `task-implementer`, or the main session itself for direct /implement
   invocations) — the implementer never reaches it and never triggers it.

   **Trigger.** Re-read this task's acceptance criteria. This step fires
   **iff** at least one AC carries a `Verification:` sub-bullet naming a
   **heavy** method (`rendered-output check` or `real-system exercise`).
   - **No `Verification:` carrier anywhere on the task, OR every carrier is
     light / `none` / `moved` → this step is a no-op.** Light carriers were
     already run by the implementer pre-commit (Step 5b); `none` carriers were
     satisfied at planning; a `moved — task <N>` carrier's check is enforced
     at task <N>'s own acceptance step. Skip straight to Step 10. Legacy
     tasks always skip here.

   **Pre-dispatch move.** A **specific** heavy carrier whose blocking
   artifact you have observed absent this session — a prior
   `artifact-not-built:` CANNOT-RUN, or your own `Glob`/`ls` of the named
   path — and whose provider passes the full test in the
   artifact-not-built branch below, **bounds included** → move that
   carrier now without dispatching for it — exactly as that branch
   specifies: audit entry first, then the two task-entry writes, then
   the Surface-note. Dispatch normally for any remaining heavy carrier
   on this task. A task list is not evidence of absence — only the tree
   or a verifier verdict is.

   **Dispatch (when triggered).** Dispatch **exactly ONE `acceptance-verifier`
   subagent** in a single `Task` call, naming the task and pointing it at the
   task's heavy `Verification:` carrier(s) and the matching
   `## Verification recipes` family in `.ndf/project/testing.md`. It runs the
   declared method against the ground-truth reference, captures the actual
   rendered output / live behaviour to a scratch file, **re-opens the named
   source reference** and diffs the captured artifact against it with fresh eyes
   (an element checklist or the plan's recorded binding-vs-incidental annotation
   scopes what is binding; the source is the precision ground truth), and returns
   a terse verdict — `VERDICT: PASS|FAIL|CANNOT-RUN`
   plus a short `gaps:` list and an `evidence:` path. It does NOT fix.

   **Hard precondition — a single linear verifier run, no fan-out.** The
   `acceptance-verifier` exercises one leaf recipe; it has no `Task` tool and
   cannot sub-dispatch. If the declared check would need fan-out to run (a
   multi-recipe or orchestration shape), that is **out of scope** — the
   verifier returns a verdict saying so and you **halt for the human**
   (main-agent layer). Do not build a fan-out recipe here.

   **Trigger-don't-hold.** Only the terse verdict returns to you. The bulk
   (logs, trace, screenshots, the verifier's analysis) stays in the verifier
   or its scratch/evidence file; read it only if the verdict alone is
   insufficient.

   **On the verdict:**
   - **PASS** → per-task acceptance verification is satisfied; proceed to
     Step 10.
   - **FAIL → a bounded ONE-ROUND fix cycle.** Re-dispatch the
     `task-implementer` **once**, feeding it the verifier's terse gap list as
     the fix scope (a normal implementer dispatch — it self-fixes through its
     own Step 5 budget and re-commits). Then re-dispatch the
     `acceptance-verifier` **once** to re-verify. If the re-verify returns
     PASS, proceed to Step 10. If it still returns FAIL (or CANNOT-RUN),
     **halt for the human** (main-agent layer) — do not open a second round.
   - **CANNOT-RUN with an `artifact-not-built:` gap — the check needs an
     artifact a later task builds** (the page that renders it, the route
     that drives it) → **the verification-move: relocate the criterion; do
     not halt.** Identify the provider by reading, not recall — all three
     hold. **First, take the candidate path from the plan, not your own
     naming**: read the `(new)` entries across the `NOT STARTED` tasks'
     `**Files affected:**` in the active `tasks.md` and identify the one
     that is the artifact the verifier named — if none plausibly is, or
     more than one, Ask. **Exactly one** task lists it. **Second**, that
     path is **absent from the tree** — `Glob`/`ls` it yourself; the
     verifier's gap line is a report, not your observation. **Third**,
     that task has no commit in this task list's own history. Find the
     commit that created the active `tasks.md` —
     `git log -1 --diff-filter=A --format=%H -- ":(top)<path of the active tasks.md>"`,
     the path relative to the repository root (confirm it with `test -f`
     from the root first: a wrong path also prints nothing) — then, putting the sha it printed in place of `<created>`,
     `git log --oneline --first-parent --ancestry-path <created>..HEAD | grep -F "[<slug>][task-N] "`
     — the prefix followed by a space, so it finds the task's code commit and
     not a `[fix]` or `[meta]` commit with the same prefix — returns
     **nothing** for that task — substituting the branch's actual
     commit prefix, not the placeholder: `[<slug>/<phase-slug>][task-N]`
     inside a phased feature (legacy `[<slug>/phase-M][task-N]`), and the
     branch's second segment verbatim as `<slug>` on legacy `<NNN>-<slug>`
     features (Status is not the done-signal; the commit is). The search
     is bounded because the prefix is shared: on an amendment branch the
     parent feature's and earlier amendments' task commits carry it too.
     If the first command prints nothing, the task list was never
     committed and no task against it has a commit. That task is the
     provider (task `<N>` below; this task is `<M>`). Then:
     1. Write the correction's audit entry in the feature's
        `.ndf/active/<slug>/decisions.md` (the K2 correction title
        format), citing the provider task, the `Files affected:` line
        that identified it, and the two status facts as observed at the
        move — the provider's `Status:` read `NOT STARTED`, and no
        task commit existed for it (this is what the back-check weighs;
        the provider will have closed by then).
     2. Via `Edit` on the active `tasks.md`, on task `<N>`: add a copy
        of the criterion line, appending
        `(moved from task <M> — <YYYY-MM-DD>)` to it, with the
        `Verification:` sub-bullet copied beneath it byte-identical.
     3. On this task: replace the sub-bullet with
        `- Verification: moved — task <N> (decisions.md [<YYYY-MM-DD>])`,
        appending the audit entry's `[<seq>]` after the date only when
        that day already had an entry (the decisions.md convention). The
        criterion line itself stays.
     Announce the move as a ▸ Surface-note — the check now runs at task
     `<N>`'s own acceptance step; if the human would rather it had been
     verified in place, they say so and that lands as a follow-up — and
     proceed to Step 10. This move proceeds without an Ask **because an existing
     step re-enforces the moved obligation at its destination**: task `<N>`
     cannot close without running the check. That re-enforcement is the
     test; no correction lacking it inherits this exception.
     **Do not move when any bound fails — Ask, except where noted:** the
     provider test does not land on exactly one task (the artifact is
     present after all; no task lists it as `(new)`; several do; or the
     only candidate already carries its task commit); the provider
     already declares a heavy `Verification:` method (a move must not
     give a task a second heavy carrier — the single linear verifier run
     cannot exercise two); the
     criterion already carries a `(moved from …)` provenance (one move
     only — a second blockage means the first classification was wrong);
     or the provider sits in another phase — there, first record the
     criterion as an `[OPEN]` entry in the feature-level
     `open-questions.md` (the standard entry format, `**Author:**` line
     included) tagged `[affects: phase-<phase-slug>]`, which that phase's
     `/planning` reads at entry, so the Ask's outcome survives the
     session; commit the entry with this task's close-out, or as its own
     `[meta]` commit if the Ask defers the close. A provider nothing in the plan builds is a
     plan gap (K3-shaped), not a move.
   - **CANNOT-RUN, any other cause** (missing recipe, missing secret /
     `.env` a human must provide, would-need-fan-out,
     would-require-editing-tracked-source — a change to code that already
     exists)
     → **halt for the human** (main-agent layer). Do not improvise the check
     yourself.

   These halts live at the **main-agent orchestration layer** — the same
   layer as TENSION and reviewer re-flag — and are surfaced to the human via
   the Decision-request / Question-request format (per `.claude/ndf/ask-formats.md`), exactly
   like the L9 halts. They are **NOT** implementer-side and do **NOT** add a
   value to the TASK_REPORT `halt_reason` enum (which stays the five values
   defined in the TASK_REPORT contract above).

   **Step 9.7 — the task's full verification (main-agent layer).** Every
   task passes through this step before Step 10, wherever the text above
   sends it on to Step 10. Run the project's full verification commands from
   `CLAUDE.project.md`'s *Verification commands* — the whole test suite, lint
   and type check, with no selection — on this task's final code: its
   commits, plus a prose-only fix waiting for the close-out commit. This is
   the task's one full test run.

   **Skip it** when every path this task changed — in its commits and in the
   working tree — lies under `.ndf/` or `docs/references/` or is
   `CLAUDE.project.md`, the paths the commit gate skips.

   **How.** Run these in order, each its own Bash call; the background
   ones are started and waited for in this turn as Step 5's are. Stop at the
   first command that fails.
   1. `mkdir -p .claude/orchestrator`, then
      `echo "tests run: full verification" > .claude/orchestrator/last_verification.log`
      (foreground).
   2. `<lint-cmd> >> .claude/orchestrator/last_verification.log 2>&1`
      (background).
   3. `<typecheck-cmd> >> .claude/orchestrator/last_verification.log 2>&1`
      (background).
   4. The test suite (background), this line exactly:
      `<test-cmd> >> .claude/orchestrator/last_verification.log 2>&1 && git rev-parse HEAD > .claude/orchestrator/full-run-passed && git status --porcelain -- . ':(exclude).ndf' ':(exclude)docs/references' ':(exclude)CLAUDE.project.md' ':(exclude).claude/orchestrator' >> .claude/orchestrator/full-run-passed`
      Its exit code is the suite's. On a pass it records the commit and,
      below it, any code the tree held uncommitted — a prose-only fix waiting
      for the close-out commit, an untracked file — so a record of more than
      one line is not a pass on that commit alone.

   `.claude/orchestrator/full-run-passed` is written by step 4's line and in
   no other way — never write, copy or edit it yourself. Step 12b reads it.
   A code change after this step has passed — a fix Step 10 makes in code —
   runs this step again before the close-out commit.

   **If a command fails — one fix round.**
   1. Fix it under Step 5's *When verification fails* rules: a stated cause
      before each change, one change at a time, at most three attempts, each
      checked by re-running what failed — the failing tests, or the command
      that failed — never the test-suite line that writes the record; only
      the rerun from **How** in item 4 writes it. After the third failed attempt, halt for the
      human.
   2. Commit the fix — `git add` in one Bash call, `git commit` in the next —
      as `[<slug>][task-N][fix] full verification: <one-line>` (phased:
      `[<slug>/<phase-slug>][task-N][fix] …`; legacy:
      `[<slug>/phase-M][task-N][fix] …`).
   3. Review it before anything else: walk Step 8.1's checklist against this
      fix commit's own diff, append the result to the task's reviewer-set log
      as one line beginning `full-verification fix <sha>:`, and dispatch that
      set on Step 8.3's terms, naming the fix commit. This is a review of new
      code: each reviewer in it has Step 9's one fix attempt for this review,
      and a reviewer that flags again after it halts.
   4. Run this step again from **How**. If it fails again, halt for the
      human — there is no second round.

   These halts are main-agent halts, surfaced like Step 9.5's; they add no
   value to the TASK_REPORT `halt_reason` enum.

10. Mark the task complete. The canonical per-task "done" signal is always
    the commit `[<slug>][task-N]` (or `[<slug>/<phase-slug>][task-N]` inside a
    phased feature; legacy: `[<slug>/phase-M][task-N]`).

    **Write the cost line.** Add one `**Cost:**` line to this task's entry
    in `tasks.md` — replacing any existing one rather than appending a
    second; the entry carries exactly one — in the literal field order
    pinned by /planning's Task format:

    ```
    **Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=6 · runtime=14m
    ```

    Actuals only — never an estimate, and never a number you did not
    observe. **Every field describes what happened, `class=` included**:
    re-render it from the **dispatched** set using /planning's class table,
    not from the forecast in the entry's `Class:` field. A task declared
    `C1` that had `pg` promoted onto it closes `class=C2`; the two
    disagreeing is the record working. `reviewers=` records what was
    **actually dispatched**, after promotions and waivers, not what the
    plan declared; that is what the
    phase-close aggregate and the scope-close backstop read. `runtime=n/a`
    when the harness does not report it — the counts still stand. A task
    that closed with no reviewers records `reviewers=none`, not an empty
    field. **The consumer of that distinction is the phase aggregate, not
    the backstop:** to the backstop both read as pg-less and both fire, so
    it cannot tell them apart and does not need to. The aggregate can and
    must — `reviewers=none` is a task that closed with zero reviewers and
    counts in the totals; an absent line is a task with no record, which
    is excluded and reported as excluded. Collapsing the two would silently
    turn "no reviewers ran" into "we have no idea", which is the one thing
    telemetry must never do.

    The line lives in `tasks.md` — durable, travelling with the repo,
    surviving sessions and worktrees — rather than in the gitignored
    orchestrator logs, which do none of that.

    **Close-out precondition — per-task acceptance verification passed or
    waived.** Before any Status flip, confirm this task's per-task
    verification is satisfied: light `Verification:` carriers passed
    pre-commit (Step 5b); any heavy carrier returned PASS at Step 9.5; or
    the task has no real carrier (no `Verification:` sub-bullet, only
    `none`, or only `moved — task <N>` — that check is enforced at task
    <N>'s own close), in which case it is trivially satisfied. And Step
    9.7's full verification passed on this task's final code, or was skipped
    because the task changed only those records paths.
    Do NOT proceed to close-out on a heavy check that failed or never ran:
    a FAIL / CANNOT-RUN at Step 9.5 is a main-agent halt, not a close (the
    artifact-not-built CANNOT-RUN resolves by the verification-move
    instead, per its branch).

    **Proportionality check (≥5-file tasks).** Before flipping the Status to COMPLETE, run `git diff --name-only HEAD~1` and count files touched in this task's commit. Under 5 → proceed silently. If 5 or more for a single conceptual feature, judge whether the as-shipped surface area **diverges** from what the design's Stage-4 `## Proportionality` section claimed — then flip the task to COMPLETE either way (this never blocks):

    - **Matches the claim** (roughly the surface the design said it would ship) → **silent. Do not surface it and do not record it** — a matched surface is not a decision. (A defensive-but-faithfully-matched over-scope can ship unflagged; that is tolerated here — the human still sees gross bloat in the merge diff, and the alternative, a per-task confirmation, is exactly the interruption the act-by-default posture removes.)
    - **Diverges** (materially larger or different than the claim, or the design under-estimated) → carry a one-line note forward to this run's close. Do NOT fire a per-task interrupt.

    Aggregate any divergences across this `/implement` run and surface them **once** at the run's close, as a single standalone **▸ Surface-note** (never one per ≥5-file task; posted separately from any close-time Decision-request so a non-blocking FYI never rides a blocking Ask). The note lives only in your context — the proportionality check writes no record — so you post it *from context*, and the "summarize from what's persisted, not from memory" rule at the close steps does not apply to it. Post it wherever this invocation ends: a **phased** run ends at phase-close (Step 12-phase sub-step 6-bis); a **flat** or **amendment** run ends at feature-close (the reminder in Step 12k); a **direct-mode** single-task run ends at its wrap-up. With no divergences, nothing is posted:

    > ▸ Task <N> shipped more files than the design predicted — <count> for <feature>, against a claim of <claimed surface>. Proceeding; a late redirect lands as a follow-up task or a `/planning` scope-correction. <what diverged, one line>.

    The 5-file count is the heuristic trigger, not the decision — the divergence judgment is yours (the reviewer set checks coherence with the spec and codebase, not value-vs-cost). Refactor tasks that legitimately touch many files (rename, formatting, mechanical sweeps) match their claim and pass silently.

    Flip the task entry's `**Status:**` line
    in the active `tasks.md` (per "Branch derivation" — the per-phase
    folder's `tasks.md` on a per-phase branch, the feature root's
    `tasks.md` for a flat feature, the amendment / hotfix variants in
    their respective folders) to `COMPLETE`.
    (The Status field tracks only `NOT STARTED` and `COMPLETE` — there is
    no committed `IN PROGRESS` state. Resumability after a crashed run is
    signalled by the absence of the task's `[<slug>][task-N]` commit in
    this task list's own history — or the `[<slug>/<phase-slug>][task-N]`
    variant for phased features, legacy `[<slug>/phase-M][task-N]` — not
    by a status field.)
    Before editing any shared document
    (`decisions.md` / `decisions-archive.md` / `open-questions.md` /
    `open-questions-resolved.md` / `current-state.md` under
    `.ndf/active/<slug>/`, or `project.md` / `conventions.md` under
    `.ndf/project/`), pull the latest changes from the feature branch —
    another team member may have appended entries since your last pull.
    **Record-authoring bar — applies to every write in this step.** Both rules
    are stated in full in /planning's *Document formats*:

    - **Cite durable handles, never `<path>:<line>` and never the sha of one
      of this feature's own commits.** Reference code, documents, and tests
      by symbol name, heading, or verbatim test title. A line number stops
      being true the next time anyone edits the file it points into.
      Reference one of this feature's commits by its task handle —
      `[<slug>][task-N]`, or `[<slug>/<phase-slug>][task-N]` inside a phased
      feature (legacy `[<slug>/phase-M][task-N]`), whose phases each number
      their tasks from 1. **On an amendment, write the amendment in front —
      `a02 [<slug>][task-1]`, never the bare prefix:** an amendment's commits
      share the parent feature's prefix, so the bare form also names the
      parent's and every other amendment's task. Add
      `[fix]` or `[meta]` only where those commits stay separate (per-task
      squashing off). Cite a commit that belongs to no task, a hotfix commit
      included, by its subject line. A rewritten history drops a cited sha
      from the branch: per-task squashing does it at task close, and a
      squash or rebase on the way to the shared branch does it again. Citations already on disk are grandfathered — no sweep.
    - **Claim a mechanism only where you measured it.** A sentence asserting
      *why* or *how* something behaves names the measurement that established
      it this session: the test that ran, the probe, the diff read. With no
      measurement, write the intent, the instruction, or a pointer to where the
      answer lives. You have just run this task's tests and read its diff, so
      where a mechanism claim is warranted the evidence is already in hand —
      and where it is not, it is a claim you cannot support and the record
      reads truer without it. The same bar binds a claim that something is
      **checked or tracked elsewhere**. A claim that it is checked ("rides the
      manual check", "verified at task 5") names what runs or ran the check:
      a test in the suite; an acceptance criterion or `Verification:` line on
      a task that ran it or will; or the close-level `**Verification:**`
      annotation, when the item is one of the success criteria it verifies.
      A claim that it is tracked names the `[OPEN]` entry; an `[OPEN]` entry
      records a gap and is never coverage. Where nothing holds it, add the
      carrier to a task still to run (a test only through a task) — a plan
      correction, classified like any other (*If the plan turns out to be
      wrong*) — or write the gap as an `[OPEN]` entry. A carrier added now to
      the task you are closing is one no step will run.

    If the task involved any non-trivial choices worth preserving, append an
    entry at the TOP of the feature-level `.ndf/active/<slug>/decisions.md`
    (newest first; see *Decision placement* below if the decision binds
    beyond this feature) using this format:

    ```
    ## [YYYY-MM-DD][<seq>] — <title> [affects: feature-<slug>, ...]

    **Author:** <git config user.name>
    **Decision.** <body>
    **Rationale.** <body>
    **Alternatives considered.** <body>
    **Impact.** <body>
    **Open questions created.** <body or "none">
    ```

    **Decision placement — the decision stays here; the fact it fixes goes
    where other features read.** Decisions land in
    `.ndf/active/<slug>/decisions.md`, and their rationale stays there. A
    decision that fixes a contract or invariant of a part (an API shape, a
    repo-wide pattern, an isolation rule) is stated on that part's
    system-description page at this feature's close, with a `Decided:` line
    naming this entry — Step 12's decision-code reconciliation (f-bis) puts
    the page in the close's due set; write nothing on the pages now. A
    project-wide coding or team convention it fixes is stated in
    `.ndf/project/conventions.md`, with the same `Decided:` line, at that
    same step. See /planning Stage 4's *Decisions that bind beyond this
    feature*.

    The `[<seq>]` letter (`a`, `b`, `c`, ...) disambiguates same-date entries; first entry of the day omits it. **Author attribution rule:** use `**Author:** <git config user.name>` when the human selected the choice; use `**Author:** <agent-role> (<git config user.name> session)` when an agent decided autonomously without surfacing the specific choice (e.g. `**Author:** task-implementer (<your-name> session)`). For collaborative human decisions, add `**Discussed with:** <name>, <name>` after the Author line.

    **Contradiction check before appending — halt-trigger.** Re-read `decisions.md` (and grep `decisions-archive.md` if a search for the new decision's topic surfaces a related entry) before writing. Two outcomes:

    - **Complementary entry** — the new decision answers a different question, or extends a prior decision without overturning it. Append normally. No halt.
    - **Contradicting / superseding entry** — the new decision asserts a different choice on the same question an existing entry already decided. **Halt for the human.** Use the decision-request format (per `.claude/ndf/ask-formats.md`). Do NOT append silently. The human approves the supersession explicitly. When approved:
      1. Write the new entry with `**Supersedes:** [<prior-date>] — <prior title>`.
      2. **In the same commit**, move the prior decision's entry block from `decisions.md` to `decisions-archive.md`, appending `**Superseded by:** [<new-date>] — <new title>` to the moved entry. When the prior entry lives in a `.ndf/project/history/v5-lifted-legacy*.md` file, it stays there: append the same line to it.
      3. If `conventions.md` or a system-description page states the prior entry's fact with a `Decided:` line naming it, the fact follows the new decision at this feature's close (Step 12 f-bis).

      Atomic supersession-plus-move is one commit; never split into "supersede now, archive later."

    **Multi-facet decisions — the facet is the unit, not the entry.** A decision entry often bundles several facets (a choice, plus the description of the world it was chosen against, plus a mechanism note). Those facets **drift independently**: the descriptive half can go stale while the chosen half stands untouched. When facets drift independently, **write one facet per entry** going forward, so a later correction has something to aim at.

    On the check itself: drift on a **clearly descriptive** facet, **endorsed by a reviewer**, is a **K1** correction (the plan described reality wrongly; nobody's intent changes) — fix it in place, audit it, no halt. **Conservative default, and it is the whole rule:** a facet that is **not clearly descriptive**, or one whose **meaning the correction changes**, keeps the **full contradiction halt**. Reviewer endorsement is **necessary, not sufficient** — a reviewer agreeing the text is wrong does not establish that the text was merely descriptive. If you are weighing whether a facet is "clearly" descriptive, it is not, and it halts.

    **Resolving open questions (move on resolution).** If this task's decision resolves an open question currently in `open-questions.md`, move that OQ entry from `open-questions.md` to `open-questions-resolved.md` in the same commit, appending `**Resolved by:** [<decision-date>] — <decision title>` to the moved OQ entry. If the question also sits in `.ndf/project/project.md`'s `## Open questions (cross-feature)` section, remove it from there in the same commit — this feature's `open-questions-resolved.md` holds it from now on. Same atomic-commit rule.

    Routine, non-contradicting entries do NOT trigger a halt — they are audit trail, reviewed at feature close along with the rest of the branch.
    **Discovery propagation (parallel work only).** If this decision or
    finding affects a future feature that someone is currently planning,
    tag the entry with `[affects: feature-<slug>]` in the title and
    notify the planner immediately over your team's chat channel. The
    propagation is informal — a tag on the entry plus a chat ping; the
    receiving planner picks it up on their next sister-branch sweep at
    /implement Step 1. The discovery lives at the feature level
    (`.ndf/active/<slug>/decisions.md`), where sister features' sweeps read
    it; a contract or invariant it fixes reaches the part's page at this
    feature's close (*Decision placement* above).

    **Surface-stability update (multi-feature projects).** If this task confirms
    that the feature's architecture works as designed — i.e., the spec is
    locked, the design is approved, and this task (or recent tasks) validated
    the architecture in practice — update the feature-local
    `.ndf/active/<slug>/current-state.md` with the current
    architectural state, locked interfaces, and any constraints discovered.
    Other features read locked interfaces from the system-description pages,
    which this feature's close updates; until then, a sister planner reads
    this branch's `current-state.md`. This update signals to the team
    that parallel planning of the next feature can begin against the
    now-stable surface. The feature owner decides when this threshold is
    reached; it typically happens after the first 2-3 implementation tasks.

    **Mid-feature discovery update (multi-feature projects).** If this task
    revealed something that changes the architectural picture mid-feature —
    a new constraint, a pattern that didn't work, a better approach found
    while implementing — update the feature-local `current-state.md` on the
    feature branch with the discovery, even if surface stability hasn't
    been declared yet; a discovery that changes another feature's plan is also
    an `[affects: feature-<slug>]` entry (*Discovery propagation* above).
    Don't wait for feature completion when the
    architectural shift would affect parallel planning of a sister feature.

    **Close-out depth scales with the task's diff — three tiers.** Read them
    in order; the first that matches governs — after three rules that bind
    before tier 1 is even tested.

    **A close-out whose Step 9.5 performed a verification-move is always tier
    3**, whichever tier its other writes would suggest. The move's `tasks.md`
    and `decisions.md` writes carry a relocated acceptance criterion, which is
    body content, not bookkeeping — and its `Verification: moved — task <N>`
    line reads like tier 2's allowed pointer without being one.

    **Judge the tier on the writes the close-out has already made** — records
    written earlier in the task that no dispatch reviewed included (the
    *Planning-quality gate* paragraph at the top of this file) — at the
    moment it reaches this point — before the planning-quality dispatch, never
    after. The parked-findings line in tier 1's list is written *from* that
    dispatch's output; a tier re-judged once that line exists would let the
    gate's own result decide whether the gate applied.

    **Whichever tier you take, record it** — append `close-out-tier: 1|2|3` to
    the task's `.claude/orchestrator/reviewer-set-<slug>-task-<M>.log`. This is
    stated here, above the tiers, because it binds on all three and a rule
    placed after tier 3 would be reached only by tier 3. Tiering is a judged
    subtraction from a gate, and the ones this command already logs — the
    audited waiver, the `prose-fix:` line — are logged for the same reason.

    **Tier 1 — mechanical writes only. No planning-quality dispatch at all.**
    **Every** write this close-out made is mechanical bookkeeping. The
    exhaustive list:

    - a `Status:` flip (`NOT STARTED` → `COMPLETE`);
    - a pointer line — `Superseded by:` / `Resolved by:` / `Lifted from:`;
    - an archive move (an entry relocated between a file and its
      `-archive` / `-resolved` sibling, body unchanged);
    - the `**Cost:**` line — machine-written telemetry, named here
      explicitly so it can never silently defeat the exemption by being
      the write nobody thinks to count;
    - a **parked-findings line** — planning-quality's own output, transcribed,
      named here for the same reason as the Cost line.

    All-or-nothing: one body edit alongside five mechanical writes drops out of
    tier 1. If you are unsure whether a write is mechanical, it is not.

    Then **commit the close-out** per *Close-out commit* below. Tier 1's gate is
    satisfied by there being nothing to gate; do not read that section's "after
    planning-quality returns PASS" as a condition you cannot meet, and do not
    reach for a shortcut around it — its staging discipline still binds.

    **Tier 2 — thin close-out. One planning-quality invocation, no iteration
    loop.** Both halves must hold.

    *The task's shape* — all three:

    - no contract change (no interface, signature, schema, wire shape, or
      config shape moved);
    - no new public symbol, module, or dependency;
    - **no `[fix]` commit on this task.** Read the log, not your memory. A
      prose-only fix produces none, so a task whose reviewer findings all took
      that path passes. A `[fix]` commit fails the condition even where the fix
      changed no behaviour — a `planning-quality` blocking finding is excluded
      from the prose path and lands here — which is the safe direction: it buys
      the fuller close-out gate, not a thinner one.

    *The close-out's writes* — nothing beyond tier 1's list plus **at most a
    1–2 line decisions pointer** (a reference to where a choice is already
    recorded, not a new decision body). A `Verification: moved — task <N>`
    line is **not** one of those pointers: it relocates a criterion rather
    than referencing a recorded one, and its close-out is tier 3 by the
    override above.

    Invoke planning-quality **once** — tier 2 is one invocation, always. Three
    outcomes:

    - **DECISION-CONFLICT** → halt for the human immediately, at any tier. It
      carries no severity tag, so it is not "nothing above MEDIUM"; it is the one
      verdict the framework defines as needing a conscious human decision rather
      than a fix.
    - **Nothing above MEDIUM** (the expected case, and the point of the tier):
      park per /planning's *Parked findings* and commit the close-out.
    - **CRITICAL or HIGH** → that is evidence the close-out was **not thin
      after all**. Do not re-invoke under this tier: drop to tier 3 and resolve
      the finding under the full gate below, counting the invocation you have
      already made as its first. No 2-iteration loop runs *inside* tier 2 —
      there is not enough new record surface for one to converge on, and a
      blocking finding on this little surface means the tier was misjudged.

    **Tier 3 — everything else. The full gate below.** A close-out that writes
    real body content: a new `decisions.md` entry body, any spec / design /
    tasks body edit, any `current-state` write. Also anything whose writes went
    **beyond** tier 1's list but stayed inside tier 2's allowance, and that fails
    tier 2's task-shape half — a contract change, a new public symbol, a `[fix]`
    commit on this task — since tier 2 is the
    only tier those three discriminate. These records carry claims worth
    re-reading against the plan.

    This governs the **Step-10 close-out dispatch only**. Step 8.1's pq row is
    untouched (a task whose diff touches `.ndf/` still fires pq there), and
    Step 8.1's pq **trigger** and /planning's **dispatch** are unchanged — the
    severity ladder governs the *response* at those sites, not when the agent
    fires. It is the same ladder at every entry point: whichever dispatch
    fired, a MEDIUM parks.

    After all planning document updates in step 10 are complete — and, if this
    task corrected a fact that other places state, after the sweep below —
    invoke the planning-quality agent once. **Only CRITICAL and HIGH iterate.** They hold
    all Step 10 writes uncommitted while you resolve them in place and
    re-invoke. MEDIUM and LOW never iterate: park them per /planning's *Parked
    findings* and proceed — a CONCERNS whose highest severity is MEDIUM is a
    pass at this gate, and the close-out commit below carries the parked lines
    along with everything else. Do NOT commit between iterations; one close-out
    commit covers all Step 10 writes.

    **Sweep every carrier before you re-gate.** A correction that changes a fact, a
    contract or a requirement stated in more than one place is finished only when
    every place agrees — whatever prompted it: a finding (any severity, any
    reviewer), an owner decision, a plan correction. Before the next
    planning-quality run:

    1. **Search on the subject and on the old wording, never on the wording you just
       wrote.** The subject is what the fact is *about*, under every name it goes
       by — the path, symbol, component, count or name; a contract goes by its
       symbol and by the file that holds it. A place that states the fact in other words shares
       nothing with your correction, and it is the place the next round finds. When
       the finding carries a `Stated in:` list, cover every place on it first; that
       list is a floor, not the sweep.
    2. **Grep, then read.** Grep the subject and the old wording across this
       feature's artifacts, the `.ndf/project/` files this feature wrote or
       declared, and — when a task is being closed out — any code comment that
       task touched. A correction to a foundation or project-layer document searches
       the foundation documents and `.ndf/project/` too — during Setup, where no
       feature exists yet, they are the whole scope. Then, in each artifact that names the subject, read the sections
       that restate what other sections decide — typically the feature's exit
       criteria, the spec's success criteria and impact analysis, the design's
       approach, contracts and failure modes, the tasks' acceptance criteria. They
       restate in their own words, which is what grep misses. Where the correction
       *adds* a distinction or a requirement, a place that refers to the subject can
       be right as written and still say too little now. Read only where the subject
       is named — this is not a re-read of the feature folder.
    3. **Re-read what you wrote, where it sits.** For every passage you changed, read
       the section around it: no sentence beside it still says the old thing, the old
       claim is replaced rather than left standing next to its correction, and
       nothing that pointed at the old text now points at nothing. The next gate run
       would find these; this is the same read, one round earlier.

    Bound: at most 2 blocking iterations. If the third planning-quality
    invocation still returns CRITICAL or HIGH, halt for the human — repeated
    blocking findings on the same writes signal an inconsistency the agent
    cannot resolve mechanically, and human judgment is the right next step.
    This bound and Step 9's reviewer auto-fix cap are separate budgets on
    separate objects: Step 9 bounds fix attempts on the **code**, once per
    reviewer per task; this bounds iterations on the **close-out records**.
    Neither consumes the other, and a prose-only fix at Step 9 spends nothing
    in either.

    **At the third invocation, read the severity before halting.**

    - **CRITICAL or HIGH still present, or any DECISION-CONFLICT** → halt for
      the human, per *Recovery from the third-CONCERNS halt* below.
    - **Nothing above MEDIUM and no DECISION-CONFLICT** → do **not** halt.
      Park the residual, commit the close-out, and post a **▸ Notify**
      (proceeding; no reply wanted):

      > ▸ Task <N> is committed and closed; some minor review notes are parked rather than fixed — planning-quality
      > residuals after two fix rounds: <the findings, one line each>. Parked in
      > `open-questions.md`; swept at feature close or amendment ship.

      The Notify exists because two rounds were spent, not because the residual
      blocks anything. It is an FYI and never an Ask.

    **Recovery from the third-CONCERNS halt.** This fires only on a third
    invocation still carrying CRITICAL or HIGH, or on a DECISION-CONFLICT at
    any invocation — a residual at MEDIUM or below took the ▸ Notify path above
    and never arrives here. When the halt does fire, the
    Step 10 writes are still uncommitted on the working tree. Surface a
    Decision-request to the human with the planning-quality CONCERNS
    output — and, when Step 9.5 performed a verification-move this
    close-out, the move's criterion and provider task, since option (C)
    discards every artifact of it. Three valid resolution paths:
    - **(A) Fix and continue.** The human resolves the underlying issue
      in-place (often by editing the Step 10 writes or a referenced prior
      artifact). On confirmation, re-invoke planning-quality once; on PASS — or
      on a CONCERNS whose highest severity is MEDIUM, once parked — proceed to
      the close-out commit below. A subsequent CRITICAL, HIGH, or
      DECISION-CONFLICT after this fix-and-continue still halts; the 2-iteration
      bound applies fresh per halt cycle, not cumulatively across the task.
    - **(B) Accept and commit with caveat.** The human accepts the
      drift as known and proceeds to the close-out commit. Append a
      `decisions.md` entry documenting the accepted inconsistency
      (planning-quality CONCERNS text, justification for accepting,
      follow-up task created or deferred to a separate `scope-correction`
      `/planning` run). The decisions.md entry is part of the Step 10
      writes that the close-out commit covers.
    - **(C) Revert and defer.** The human reverts the Step 10 writes
      (`git checkout -- <Step 10 paths>`) and defers the close-out to a
      separate `scope-correction` `/planning` run that will revisit the
      underlying drift before re-attempting close-out. The task's
      implementer commit and any `[fix]` follow-ups remain on the branch;
      only the Step 10 close-out is deferred.

      *Orphan Status note.* Reverting the Step 10 writes also reverts the
      `Status` flip in the active `tasks.md` — Status reads `NOT STARTED`
      for a task whose code is committed. It also reverts any
      verification-move made at Step 9.5 **in full** — the moved carrier
      returns to this task, the copied criterion leaves the receiving
      one, and the K2 audit entry goes with them — after the move's
      Surface-note already announced it. The move leaves no artifact
      behind, so the deferred `scope-correction` run must re-decide it
      from scratch; the path-(C) Decision-request names the move
      (criterion, provider task) so the human can carry it there. The `/implement` chain still
      advances correctly past this task (idempotency keys on the
      `[<slug>][task-N]` commit, not on Status). Resolve via the deferred
      `scope-correction` `/planning` run (which writes a fresh Step 10
      close-out covering the original writes plus the Status flip), or
      manually flip Status via Edit and commit as
      `[<slug>][task-N][meta] close-out` (phased variant:
      `[<slug>/<phase-slug>][task-N][meta] …`; legacy:
      `[<slug>/phase-M][task-N][meta] …`).

    The agent does not pick the resolution path — the human does. Surface
    all three options in the Decision-request and wait for the response.

    **Close-out commit.** After planning-quality returns PASS — or a CONCERNS whose highest severity is MEDIUM, once parked — commit all Step 10 writes as a single `[<slug>][task-N][meta] close-out` commit (or `[<slug>/<phase-slug>][task-N][meta] close-out` in a phased feature; legacy: `[<slug>/phase-M][task-N][meta] close-out`) with explicit scope — `git add` only the files this task actually touched. **Stage and commit as two separate Bash calls** — `git add <scope>` in one call, `git commit` in the next. Never chain them into one command (`git add … && git commit …`), and never let the commit stage its own content (`git commit -a`, or a pathspec after the message). A commit command that stages its own content runs the project's commit script even when everything in it is planning output. This two-call rule applies to every `[meta]` commit in this command, not just the close-out. On a per-phase branch, the per-phase `tasks.md` (the Status flip) is at `.ndf/active/<slug>/phase-<phase-slug>/tasks.md` (legacy: `.ndf/active/<slug>/phase-M-<phase-slug>/tasks.md`); feature-level `decisions.md` / `decisions-archive.md` / `open-questions.md` / `open-questions-resolved.md` / `current-state.md` remain at the feature root (`.ndf/active/<slug>/`) — there is no per-phase decisions.md or open-questions.md. On a flat feature, all paths are at the feature root. If this task wrote or moved a cross-feature open question, the close-out scope also includes `.ndf/project/project.md`. This is the canonical Step 10 commit; the supersession-plus-move "in the same commit" rule above and the OQ-resolution "same atomic-commit rule" both refer to this single commit. Do NOT amend the implementer's `[<slug>][task-N]` commit. Do NOT fold these writes into a `[fix]` follow-up commit — `[fix]` is reserved for reviewer auto-fixes per Step 9 and a failing full verification's fix per Step 9.7. The three commit shapes per task — implementation commit (`[<slug>][task-N] <description>`), optional fix commit(s) (`[<slug>][task-N][fix] <reviewer>: <one-line>`, or `[<slug>][task-N][fix] full verification: <one-line>`), and close-out commit (`[<slug>][task-N][meta] close-out`), with the phased-feature variants substituting `<slug>/<phase-slug>` for `<slug>` (legacy: `<slug>/phase-M`; and legacy features substituting `<NNN>-<slug>` for `<slug>`) — are also documented in CLAUDE.md's Git discipline section.

    **Squash per-task commits (optional — off by default).** If the project's
    `CLAUDE.project.md` declares `Squash per-task commits: on` (a `## Commit style`
    posture line), collapse this task's commits into a single commit once the
    close-out commit has landed. When the line is absent or `off` — the default —
    skip this step entirely; the three commit shapes above are the branch history,
    unchanged. This mode is for teams that review commit-by-commit and want one
    commit per task; it does not change how the task is built or reviewed, only how
    its commits are recorded after review is complete.

    **Skip the squash — leave this task's commits unchanged — in any of these cases:**
    - The `commit:` was `PREEXISTING`/`NONE` (an idempotency no-op — nothing new
      this session to collapse). A task whose commits landed in a *prior* session,
      or that was committed before this mode was turned on, keeps its granular
      commits; a feature that enables the mode mid-stream therefore ends up with
      mixed granularity, which is expected — only tasks this session commits are
      squashed.
    - This task's code commit is already on a remote branch. Squashing rewrites
      shas with `git reset --soft`, which is safe only for **unpushed local
      history**; never rewrite published commits. In the normal flow this never
      trips — a flat feature or amendment pushes its branch once at close, and a
      phased feature's per-phase branch carries only the pushed `[meta] phase-start`
      commit before its tasks (which the squash never touches). Guard it anyway:
      run `git branch -r --contains <code-commit-sha>` and skip the squash if the
      output is non-empty (the commit is published — leave it granular rather than
      force-push a rewrite).
    - Something other than this task's own commits sits on top of its code
      commit — a pull earlier in this step brought in a merge or a teammate's
      commit. Check with `git log --format='%p %s' <code-commit-sha>~1..HEAD`:
      skip if any line shows two parent shas (a merge), or a subject that does
      not start with the code commit's own bracketed task prefix — read it from
      the code commit's subject (`git log -1 --format=%s <code-commit-sha>`),
      as git carries it, legacy forms included. Squashing would fold someone
      else's work into this task's commit and drop theirs from the branch.

    **Otherwise squash, keyed on this task's code commit.** Its sha is the `commit:`
    value from the TASK_REPORT you parsed this session (in a direct `/implement` run
    there is no TASK_REPORT — it is the sha you captured at Step 7 right after making
    the `[<slug>][task-N]` commit, per Step 7's squash-mode note). Do NOT search
    history for it — see the amendment note below.

    **First, rewrite any record that cites one of this task's shas.** The squash
    replaces every commit of this task with one new commit, so a sha of its code,
    `[fix]` or close-out commit that a record picked up during the task drops off
    the branch the moment the squash runs. `git log --format=%H
    <code-commit-sha>~1..HEAD` lists this task's commits. Search `.ndf/` for the
    first seven characters of each in one call — `grep -rnF -e <first-7> -e
    <first-7> … .ndf/` — since a record may have abbreviated a sha to any length
    from seven up. For each hit that cites one of those commits, replace the sha
    with this task's handle, via `Edit`. **On an amendment branch
    (`feature/<slug>-amendment-<NN>`) the handle is `a<NN> ` followed by the
    prefix — `a02 [billing][task-1]`, never bare `[billing][task-1]`, which also
    names the parent's and every other amendment's task 1.** Otherwise it is the
    code commit's own bracketed task prefix as its subject carries it
    (`[<slug>][task-N]`, phased `[<slug>/<phase-slug>][task-N]`, or a legacy
    form). Never add `[fix]` or `[meta]`: only the one commit survives. Then
    `git add` the files you edited: staged changes
    survive the soft reset and fold into the squashed commit. No hit — the
    expected case when the records were written to the bar — means nothing to
    do.

    **Then squash.** Substitute the code commit's literal sha into two **separate
    Bash calls** (no shell variable persists between separate calls, and a leading
    `VAR=$(…)` would miss the commit allow-list and pause the loop):

    1. `git reset --soft <code-commit-sha>^`  — moves HEAD to the code commit's
       parent (the pre-task HEAD), keeping this task's whole cumulative diff staged.
    2. `git commit -m "$(git log -1 --format=%B <code-commit-sha>)"`  — re-commits
       it under the code commit's whole message, subject and body. The `$( … )`
       reads the message at commit time and its output is **not** re-expanded, so
       a message containing backticks, `$`, or quotes (NDF messages routinely wrap identifiers in
       backticks) is carried verbatim and never executed — the commit gate already
       handles this `-m "$(…)"` shape (git's default heredoc-commit form uses it
       too), and the command leads with `git commit` so it is approved as every
       task commit is. (`<code-commit-sha>` is still resolvable here: the soft reset
       leaves it a dangling object, and the reflog holds it.)

    The single result keeps the code commit's `[<slug>][task-N]` prefix (phased
    `[<slug>/<phase-slug>][task-N]`, legacy `[<NNN>]` — all carried verbatim from
    git), so the next task's idempotency grep still finds it; the changes of the
    `[fix]` / `[meta]` commits made on top fold in, under the code commit's message. **Amendment note — why the code-commit sha, not a
    history search:** an amendment branch reuses the *parent feature's*
    `[<slug>][task-N]` prefix (Step 7) and the parent's commits are reachable from
    HEAD, so a `git log | grep`-for-prefix would find the parent's commit and
    collapse the wrong (ancient) range; the code commit's own sha names this task's
    commit unambiguously. **Phased features:** the base is this task's code commit's
    parent, so a preceding `[meta] phase-start` sits *outside* the collapsed range —
    phase-boundary commits (`phase-start` / `phase-close` / `phase-merge`) are never
    squashed. Never `git commit -a` or pass a pathspec — the soft reset already
    staged exactly this task's cumulative diff, along with any citation rewrite
    you staged before it. The commit gate runs on the result
    like any commit: a code-touching task runs the project's commit script once
    (its code is the code Step 9.7 passed on); a task whose whole diff is
    docs hits the gate's doc-only skip and runs nothing. If step 2 is ever blocked
    (a flaky gate, a missing `git reset --soft` or `git commit` permission), nothing
    is lost — the soft reset kept every change staged and the pre-squash commits
    remain in the reflog (`git reset --soft HEAD@{1}` restores them); re-run the
    commit once the block is cleared, or leave the task granular.

    **Artifact summary in chat.** After the close-out commit lands, post a summary in chat for the artifacts you just wrote/edited (decisions.md entry, OQ updates, current-state.md changes, etc.). Re-read the file(s) before summarizing — summarize from what's persisted, not from memory of what you intended. Cover what changed, key concepts/decisions captured, what to verify. Length adapts to content (soft cap ~300 words / ~10 bullets). Scope is one summary per Step-10 event covering all writes in this step, not one per file.
11. Disagreeing with a reviewer: Step 9's review response protocol governs.
    Never drop a finding.
12. **Scope-close.** After the last task in the current scope is complete,
   this step closes the scope (phase, feature, or amendment), runs final
   checks, and — for a feature scope, and for an amendment scope whose
   feature had shipped — moves the folder to archive. The Branch-derivation rule above tells you which scope is
   closing.

   **The map's ceiling, before anything in this step writes.** If
   `.ndf/project/architecture.md` is over 200 lines and this close will edit
   it — `sh .claude/ndf/architecture-check.sh --due --base <base>` prints it
   (`<base>` as f-ter sub-step 1 defines it; on a phase ship, as sub-step
   1-ter-bis does), or `## Description` names the map or a part marked
   `(new)` — stop now with f-ter's *description halt*, before any write of
   this step.

   **Scope distinction — phase ship vs regular feature ship vs amendment ship.**
   - **Phase ship.** Branch is
     `feature/<slug>/phase-<phase-slug>` (legacy:
     `feature/<slug>/phase-M-<phase-slug>`); last task in
     the per-phase folder's `tasks.md`
     (`.ndf/active/<slug>/phase-<phase-slug>/tasks.md`; legacy:
     `.ndf/active/<slug>/phase-M-<phase-slug>/tasks.md`)
     is COMPLETE; the feature has other phases not yet shipped per
     `meta.yml`'s `phases:` array. This step closes the phase, merges
     back to the feature branch, and tags
     `feature-<slug>-phase-<phase-slug>-complete` (legacy:
     `feature-<slug>-phase-M-complete`). NO archive move and NO final
     feature-close. See step 12-phase below.
   - **Regular feature ship.** Branch is `feature/<slug>`
     for a flat feature (last task COMPLETE in
     `.ndf/active/<slug>/tasks.md`, no `phases:` array in
     `meta.yml`); OR branch is `feature/<slug>/integration` for a
     phased feature AND every phase in `meta.yml`'s `phases:` array
     reads `status: shipped` or `dropped` on this branch (phase close's
     `meta.yml` flip reaches it with the merge, whatever the merge strategy),
     AND at least one phase reads `shipped` — a feature with nothing built
     does not close; it is discarded (`/planning`, *When nothing shipped*). No open amendments — checked, see below. This
     is the feature's initial ship. NO tier-1 changelog-append fires (that
     is the amendment ship's step; a feature that carries shipped
     amendments keeps their changelog bullets as they are).

     **Open-amendment check (regular feature ship, before anything below).**
     A feature that has not shipped can carry amendments (`/planning` Mode 1
     opens them in place). Shipped ones travel with the folder; the close
     does not run while any other is outstanding. If `origin` exists, run
     `git fetch --prune origin` first; if that fails, **Halt** naming the
     failed fetch (re-run once origin is reachable). Then take each
     amendment found in any of these, once per amendment — by its folder
     name `a<NN>-<amendment-slug>` (by `<NN>` alone for a branch that has
     no folder yet):
     - the folders `amendments/a<NN>-<amendment-slug>/` on this branch;
     - the branches `feature/<slug>-amendment-<NN>`, local
       (`git branch --list 'feature/<slug>-amendment-*'`) and on origin
       (`git branch -r --list 'origin/feature/<slug>-amendment-*'`). On each,
       find the amendment's `meta.yml` with `git ls-tree -r --name-only
       <ref> -- .ndf/active/<slug>/amendments .ndf/archive/<slug>/amendments`
       and read it with `git show <ref>:<path>`; none found counts as not
       shipped.

     Each amendment is then exactly one of:
     - **Shipped here** — its `meta.yml` on this branch reads `shipped`.
       Nothing to do.
     - **Shipped, not merged here** — some copy (local or origin branch)
       reads `shipped`, this branch's does not or has none.
     - **Not shipped** — no copy reads `shipped`.

     If any is not *shipped here*, **Halt** in one message: *"`<slug>`
     can't close until every amendment is shipped and merged here, or
     discarded. Settle each, then re-run `/implement` on this branch:"*
     and list each `a<NN>-<amendment-slug>` with what settles it:
     - *Shipped, not merged here:* merge the branch that carries its
       shipped copy into this branch.
     - *Not shipped:* finish it (`/implement` on its branch, then merge it
       here); or, if it will not be finished, discard it — `git branch -D
       feature/<slug>-amendment-<NN>` where it exists locally, `git push
       origin --delete feature/<slug>-amendment-<NN>` where it exists on
       origin, and on this branch `git rm -r` its folder if present, plus a
       line in the feature's `decisions.md` saying it was discarded and why,
       committed together. If its work is in fact already merged here and
       only its `meta.yml` was never set to `shipped`, set it and commit.
     Write nothing before this check passes.
   - **Amendment ship.** Branch is `feature/<slug>-amendment-<NN>`;
     last task COMPLETE in
     `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/tasks.md`.
     Tier-1 changelog-append fires (step 12-tier1 below) BEFORE step 12i.

   **12-phase. Phase-close (phase ship only — skip on regular feature and amendment ships).**
   When this run closed the last task of a phase on a per-phase branch:
      1. Verify the last task closed on the current phase branch: its
         `[<slug>/<phase-slug>][task-N][meta] close-out` commit (legacy:
         `[<slug>/phase-M][task-N][meta] close-out`) — the close-out from
         Step 10 — is present. **If `Squash per-task commits` is on**, that
         close-out was folded into the single `[<slug>/<phase-slug>][task-N]`
         commit (the `[meta] close-out` suffix does not survive squashing), so
         verify *that* commit is present instead. If neither is on this branch
         — the phase branch was cut again after its tasks reached the line by a
         squash or hand merge — every task in the phase's `tasks.md` reading
         COMPLETE is enough; say so in the phase-close summary.
      1-bis. **Phase-level acceptance gate (pre-merge).** Read the phase's
         `spec.md` `## Success criteria` block (the per-phase spec at
         `.ndf/active/<slug>/phase-<phase-slug>/spec.md`; legacy:
         `phase-M-<phase-slug>/spec.md`). **If that block carries a
         `**Verification:**` annotation** (the close-altitude carrier — one
         declared end-to-end method + reference for the assembled phase),
         verify the phase's success criteria against that declared method
         **before merging**; **if it carries no `**Verification:**`
         annotation, this gate is a no-op — proceed directly to the
         merge-strategy decision-request (sub-step 2) and phase-close runs
         its existing git mechanics exactly as today.** A
         `**Verification:** none — <reason>` annotation is likewise a no-op
         (the reason was settled at planning); legacy phases carry no
         annotation and are wholly unaffected.

         **Dispatch (annotation present).** Dispatch **exactly ONE
         `acceptance-verifier` subagent** in a single `Task` call — the same
         agent and the same dispatch surface used by the per-task heavy step
         (Step 9.5) — naming the phase and pointing it at the phase
         `spec.md`'s `**Verification:**` method + reference and the matching
         `## Verification recipes` family in `.ndf/project/testing.md`. It
         runs the declared end-to-end check against the phase's success
         criteria, captures the actual behaviour / rendered output to a
         scratch file, re-opens the named source reference and diffs the
         captured artifact against it with fresh eyes (an element checklist or
         the plan's recorded binding-vs-incidental annotation scopes what is
         binding; the source is the precision ground truth),
         and returns a terse verdict —
         `VERDICT: PASS|FAIL|CANNOT-RUN` plus a short `gaps:` list and an
         `evidence:` path. It does NOT fix. **Single linear run, no
         fan-out** (the verifier has no `Task` tool); if the declared check
         would need fan-out, the verifier returns CANNOT-RUN and you halt for
         the human. **Trigger-don't-hold** — only the terse verdict returns;
         the bulk stays in the verifier or its scratch file.

         **On the verdict:**
         - **PASS** → the phase meets its success criteria; proceed to the
           merge-strategy decision-request (sub-step 2).
         - **FAIL / CANNOT-RUN** → **halt for the human** (main-agent layer)
           via the Decision-request / Question-request format (per `.claude/ndf/ask-formats.md`).
           This includes an `artifact-not-built:` gap — the
           verification-move is per-task only: at close altitude every
           task in the scope is closed, so there is no `NOT STARTED`
           provider to move to.
           **Do NOT merge a phase that does not meet its success criteria.**
           Unlike the per-task heavy path, there is **NO auto-fix cycle and
           NO implementer re-dispatch at phase-close** for a success-criteria failure (the description check corrects from the code — Step 12 f-ter sub-step 4) — a phase whose
           assembled success criteria fail is a re-planning / scope decision
           for the human, not a one-task fix. Surface the gap and wait.

         Like the per-task heavy
         halts, the FAIL / CANNOT-RUN halt is a **main-agent orchestration
         halt** (the TENSION / reviewer-re-flag layer) and does **NOT** add a
         value to the TASK_REPORT `halt_reason` enum (which stays the five
         values defined in the TASK_REPORT contract above).
      1-ter. **Scope-close plan-guardian backstop.** A phase closing its
         task queue is a closing scope: apply the backstop exactly as
         defined at Step 12 sub-step d-quater, with the phase's `tasks.md`
         as the scope and the phase branch's accumulated diff as the
         subject. Same predicate (each task's `**Cost:**` line;
         `reviewers=` omitting `pg`, or no cost line at all, counts as
         pg-less), same firing conditions, same dispatch. Defined once
         there and not restated here — one definition, two boundaries.
         A phase is chain-dispatched, never a direct-mode run, so
         d-quater's single-task carve-out does not reach it: a one-task
         phase still gets the pass.
      1-ter-bis. **System description.** Run Step 12 f-ter on the phase
         branch for the phase's diff: `<base>` is `git merge-base HEAD
         feature/<slug>/integration`, and the declared pages are those the
         phase's `design.md` names in `## Description`. Its writes join the
         phase-close commit (sub-step 3); its check output — and the `[OPEN]` entry of statements corrected and not re-checked, when there is one — goes into sub-step
         7's ▸ Notify, or into the closing turn when no phase follows.
      1-quater. **Phase cost aggregate.** From the phase's per-task
         `**Cost:**` lines, post one **▸ Notify** carrying the phase
         totals: dispatch count, reviewer share, promotion rate, waiver
         count. Sum the actuals from the lines — never re-derive them from
         memory of the run, and never estimate a runtime where a line says
         `runtime=n/a` (report the counts and say runtime was not
         reported). Tasks with no cost line are excluded from the totals
         and their count is stated, so a partial aggregate never reads as
         a complete one.
      2. **Merge-strategy decision-request.** Surface a decision-request
         to the human (per `.claude/ndf/ask-formats.md`) offering the merge options:
         - **(A) Squash merge** — collapse the phase branch's commits into a
           single merge commit on the feature branch.
         - **(B) Fast-forward merge** — replay the phase branch's commit
           history onto the feature branch with no merge commit.
         - **(C) Merge commit (no-ff)** — preserve history with an explicit
           merge commit.

         Apply the no-ground-for-recommendation sub-form (omit
         `← Recommended.` and `Why (A)`) — the choice is team convention.

         **Implications:**
         - **(A):** Single squash commit on the feature branch; the phase's
           per-task commits stay on the phase branch only.
         - **(B):** All phase-branch commits appear on the feature branch in
           order; no merge commit.
         - **(C):** Phase-branch commits appear on the feature branch plus an
           explicit merge commit at the top.
      3. **Update `meta.yml`'s `phases:` array entry for this phase ON
         THE PHASE BRANCH FIRST, atomically with the phase-close
         commit.** Set the phase's `status: shipped`. Preserve `slug`,
         `title`, `owner`, `branch`, `depends_on` (and any
         umbrella-migration provenance fields). NO counter-field updates
         — there are no `phases_complete` / `phases_active` /
         `phases_planned` fields under v4.2; the `phases:` array
         `status` field is the single source of truth and counts are
         derivable by traversal. Implement as an in-place Edit so other
         fields don't drop silently. Commit on the phase branch with the
         per-phase commit shape `[<slug>/<phase-slug>][meta] phase-close`
         (legacy: `[<slug>/phase-M][meta] phase-close`) — singular
         `[meta]` segment, no `task-N` segment because the
         close is phase-scoped, not task-scoped. Scope the commit to
         ONLY `.ndf/active/<slug>/meta.yml` and the description files
         sub-step 1-ter-bis wrote, plus the feature's `open-questions.md` and `decisions.md` when its f-ter run wrote to them — `git add` those paths explicitly and
         nothing else, staging and committing as
         two separate Bash calls (per the close-out commit's two-call rule
         at Step 10). Push the phase branch.
         This `[meta] phase-close` commit is the canonical
         phase-status-transition commit (the one that flips
         `status: shipped` in `meta.yml`'s `phases:` array entry);
         the merge step below integrates it onto the feature branch.
         The merge strategy determines HOW it reaches the feature
         branch (as the merge commit's diff for squash, as a replayed
         commit for fast-forward, or as a parent commit beneath an
         explicit `[meta] phase-merge (no-ff)` merge commit for no-ff).
         There is one and only one `[meta] phase-close` commit per
         phase — it lives on the phase branch and is what every phase
         status transition in `meta.yml` history correlates to.
      4. **Execute the merge from the feature branch.** Switch and pull:
         `git checkout feature/<slug>/integration && git pull`. Then
         run the git invocation corresponding to the human's selection
         — each option maps to a distinct command, NOT to a literal
         `<chosen-strategy>` token:

         - **(A) Squash:** the `--squash` flag stages the phase branch's
           cumulative diff (including the just-pushed `[meta] phase-close`
           commit's meta.yml flip) without auto-committing; a follow-up
           commit is required. The follow-up commit carries the
           `[meta] phase-close` shape — it BECOMES the integration
           record on the feature branch. Use the phase branch's actual
           shape (slug-only or legacy M-prefixed) in the merge target
           and the commit prefix:

           ~~~bash
           # slug-only (v4.5.1+)
           git merge --squash feature/<slug>/phase-<phase-slug> && \
             git commit -m "[<slug>/<phase-slug>][meta] phase-close (squash from phase branch)"
           # legacy (M-prefixed)
           git merge --squash feature/<slug>/phase-M-<phase-slug> && \
             git commit -m "[<slug>/phase-M][meta] phase-close (squash from phase branch)"
           ~~~

         - **(B) Fast-forward:** `--ff-only` refuses to create a merge
           commit if the feature branch has advanced past the phase
           branch's base. The phase branch's existing
           `[meta] phase-close` commit is replayed verbatim onto the
           feature branch as the integration record:

           ~~~bash
           # slug-only (v4.5.1+)
           git merge --ff-only feature/<slug>/phase-<phase-slug>
           # legacy (M-prefixed)
           git merge --ff-only feature/<slug>/phase-M-<phase-slug>
           ~~~

           If `--ff-only` fails (the feature branch advanced — e.g., a
           sister phase already merged), surface a decision-request to
           the human re-offering (A) Squash or (C) Merge commit (no-ff)
           — (B) is no longer available on this merge. Do not silently
           switch to a different strategy.

         - **(C) Merge commit (no-ff):** `--no-ff -m <message>` forces an
           explicit merge commit even if fast-forward is possible. The
           merge commit carries a distinct `[meta] phase-merge (no-ff)`
           shape to record the merge event itself; the phase branch's
           existing `[meta] phase-close` commit (the canonical
           phase-status-transition commit that flipped `status: shipped`)
           appears in history as a parent. Two separate `[meta]` commits
           with distinct shapes — `phase-close` on the phase branch records
           the status transition, `phase-merge (no-ff)` on the feature
           branch records the merge:

           ~~~bash
           # slug-only (v4.5.1+)
           git merge --no-ff feature/<slug>/phase-<phase-slug> \
             -m "[<slug>/<phase-slug>][meta] phase-merge (no-ff)"
           # legacy (M-prefixed)
           git merge --no-ff feature/<slug>/phase-M-<phase-slug> \
             -m "[<slug>/phase-M][meta] phase-merge (no-ff)"
           ~~~

         Capture the merge commit's SHA after the chosen command lands
         (for option (B), the SHA of the fast-forwarded tip — which is
         the `[meta] phase-close` commit replayed from the phase branch).
      5. **Tag the phase completion at the merge commit.** Use the tag
         shape matching the feature's phase shape:

         ~~~bash
         # slug-only (v4.5.1+)
         git tag feature-<slug>-phase-<phase-slug>-complete <merge-sha> && \
           git push origin feature-<slug>-phase-<phase-slug>-complete
         # legacy (M-prefixed)
         git tag feature-<slug>-phase-M-complete <merge-sha> && \
           git push origin feature-<slug>-phase-M-complete
         ~~~

         Push the feature branch. The tag fires on the merge commit
         regardless of which merge strategy the human selected — it is
         the load-bearing backward-compatibility signal with v4.0.3
         phase tagging conventions, and the canonical signal
         sister-phase sweeps and dependency checks read.
      6. **Phase branch retention.** Keep the phase branch as-is locally
         and on `origin` — do NOT delete it. Sister-phase sweeps on
         in-flight phases scan
         `origin/feature/<slug>/phase-*` (the glob matches both slug-only
         and legacy M-prefixed phase branches) and read shipped
         phase branches via tag pass and body-mention pass. Cleanup
         happens at feature-close (step 12i).
      6-bis. **Aggregated proportionality Surface-note (phased-feature carrier).**
         This phase's task queue is now exhausted — phase-close is this run's
         queue boundary. If any ≥5-file task in this phase was judged to diverge
         from its Stage-4 Proportionality claim (Step 10's Proportionality
         check), post the aggregated **▸ Surface-note** now: one standalone,
         non-blocking note, kept separate from the merge-strategy Decision-request
         above so a FYI never rides a blocking Ask. This is the phase-ship carrier
         for the note a flat feature folds into feature-close Step 12k; with no
         divergences it is silent.
      7. **Loop continuation — or the phase's closing turn.** A phase ship
         skips 12k, so this sub-step decides whether the run continues or
         ends, and only the ending branch is a handover. If another phase is
         open on the same feature, post a one-line ▸ Notify naming the phase
         just shipped, then switch to its branch and resume — if it has no
         branch yet, stay on the integration branch and treat that phase as
         named, so Phase-branch creation (Step 1) cuts it. The phase-entry
         dependency check fires on the next phase's first task and owns every
         not-yet-enterable case (unplanned folder → its Halt; unshipped
         dependency → its Decision-request). Only when all phases in
         `meta.yml` now read `status: shipped` or `dropped` does the run end here: close in
         the session-ending shape (`.claude/ndf/ask-formats.md`), the handoff
         naming the feature, the branch or worktree, the phase just shipped,
         and the next command — a fresh `/implement` on the integration
         branch (`feature/<slug>/integration`) for feature-close. Do not attempt to run feature-close from inside a
         phase ship.

   Skip step 12-tier1 and steps 12a through 12l on phase ship. Phase ship
   is a partial closure — only the steps above fire.

   a-pre. **Re-closeout detection.** An amendment ship (branch `feature/<slug>-amendment-<NN>`) is always a re-closeout, whether or not the parent feature has shipped; no tag check is needed to classify it. On a regular ship, read `git tag --list 'feature-<slug>-complete'` (`<slug>` is the branch's second segment verbatim, so a legacy feature reads `feature-<NNN>-<slug>-complete`; for a legacy feature also accept the pre-v4.5 `feature-<NNN>-complete`): if a tag exists, this is a re-closeout (not the initial close). Two rules apply for the rest of Step 12:
      - **Tag immutability.** On a re-closeout, step 12l applies no feature-complete tag — neither `feature-<slug>-complete` nor a legacy form. On amendment ship, `feature-<slug>-amendment-<NN>-complete` is the only tag, placed on a local merge (12l).
      - **Close-out narrative preservation.** In `current-state.md` (steps 12a and 12f), keep the existing close-out narrative — what was built, key decisions, lessons — and *append* a paragraph describing what was amended and why; the original narrative stays as historical context. Locked interfaces and established conventions are current state, not narrative: update them in place to the amended state (12f, 12f-bis) in the feature-local file; the system description follows at 12f-ter.

      **Partial-state recovery — amendment-ship crash inside Step 12i.** On an amendment opened in place on a feature that never shipped, 12i only flips the amendment's `meta.yml`, and this case cannot arise — its detection needs the parent to read `shipped`. Otherwise, Step 12i runs three operations in sequence on amendment ship: (1) archive `git mv .ndf/active/<slug>/ .ndf/archive/<slug>/`, then (2) flip the parent feature's `meta.yml` to `status: shipped` with `last_amendment_at: <date>`, then (3) flip the amendment subfolder's `meta.yml` to `status: shipped` with `shipped_at: <date>`. A crash between any two of these — most consequentially between (2) and (3) — leaves partial state on disk: parent meta says shipped, amendment meta still says `in-progress`, and the folder may be in `.ndf/active/` (crash before mv) or already in `.ndf/archive/` (crash after mv, regardless of whether parent-meta was flipped). Re-closeout detection above evaluates TRUE on the next /implement run (as on any amendment ship), but the default re-closeout path would either redo work already done (duplicate the tier-1 bullet, retry a `git mv` whose source no longer exists) or leave the missing amendment-meta flip undone. Detection rule for this sub-branch: on amendment ship, read the parent feature's `meta.yml` and the amendment folder's `meta.yml` — each at `.ndf/active/<slug>/…` or `.ndf/archive/<slug>/…` (`meta.yml` and `amendments/a<NN>-<amendment-slug>/meta.yml` respectively), checking the two locations in that order. If parent meta is `status: shipped` AND amendment meta is `status: in-progress`, this is the partial-state recovery case. Apply these rules for Step 12:
         - **Skip the narrative-preservation append if it already landed.** Before 12a / 12f append the "what was amended and why" paragraph, read `current-state.md` (feature-local, wherever the folder now is); if it already carries a paragraph for this amendment (`a<NN>`), do not append another.
         - **Run Step 12-tier1 (the tier-1 changelog-append) as normal.** Its step-4 guard skips the bullet if it already landed on the crashed run; if the parent reads `shipped` because a concurrent amendment's ship was merged in, this amendment's bullet has not landed yet and is written now.
         - **Skip Step 12i's archive `git mv` if the folder is already in `.ndf/archive/`.** Probe: `[ -d .ndf/archive/<slug>/ ] && [ ! -d .ndf/active/<slug>/ ]` ⇒ already moved, skip. If the folder is still in `.ndf/active/`, run the `git mv` normally (the crash happened before the move).
         - **Skip Step 12i's parent-meta update.** The parent already says `status: shipped`; don't rewrite it. (Re-closeout-detection's Close-out-narrative-preservation rule above also applies here.)
         - **DO run Step 12i's amendment-meta flip.** This is the missing piece — set the amendment folder's `meta.yml` to `status: shipped`, `shipped_at: <ISO date>`, preserving the other fields written by /planning Mode 1 (`created`, `parent_feature`, `amendment_number`, `amendment_slug`) AND any migration-only fields written by the v3→v4 migration spec (`migrated_from_v3_filename`, `spec_synthesized_during_migration`, and `originating_phase` on umbrella-mode-migrated amendments). Implement as an in-place Edit, not a full rewrite, so migration-provenance fields don't drop silently.
         - **DO run Steps 12j, 12k and 12l as normal** (commit the recovery diff, present the merge/PR options, tag the amendment landing). The recovery commit is 12j's close commit, with its usual subject `[<slug>][meta] amendment-<NN>-close`.

   a. Update planning artifacts to reflect what was built:
      - **Feature-local close-out.** In `.ndf/active/<slug>/` (during the close; step 12i moves the folder to `.ndf/archive/`, except on an amendment ship whose parent never shipped, where it stays): close resolved questions in `open-questions.md`, update `current-state.md` if the implementation changed the feature-local snapshot. **On amendment ship both of those writes stay at the feature level.** There is no per-amendment `open-questions.md` or `current-state.md` — /planning's artifact list says so, `planning-quality`'s amendment read set is the subfolder's `spec.md` / `design.md` / `tasks.md` plus the parent's feature-level artifacts, and step 12g's sweep reads only the feature-level file. Redirecting the close-out's record writes into `amendments/a<NN>-<slug>/` would put the parked list somewhere nothing sweeps and nothing reviews. The amendment subfolder carries the amendment's own spec / design / tasks and its `meta.yml`; that is all.
      - **Project-level close-out.** No `.ndf/project/roadmap.md` write — step 12i's `meta.yml` updates (and its archive move, when it moves the folder) are what record the ship. The system description is brought to the shipped state at step f-ter.
   b. Run the full test suite one final time, as Step 9.7 runs its test command — `mkdir -p .claude/orchestrator`, then the test command redirected into `.claude/orchestrator/last_verification.log` with the record of a pass exactly as Step 9.7's **How** step 4 writes it, started in the background and waited for — unless it has already passed on this code. Skip it only when all three hold: `.claude/orchestrator/full-run-passed` holds exactly one line, a commit; `git diff --quiet <that commit> HEAD -- . ':(exclude).ndf' ':(exclude)docs/references' ':(exclude)CLAUDE.project.md'` exits 0; and `git status --porcelain -- . ':(exclude).ndf' ':(exclude)docs/references' ':(exclude)CLAUDE.project.md' ':(exclude).claude/orchestrator'` prints nothing. Anything else — no file, a commit git does not know, a difference — runs it.
   c. If the final test run fails: create a fix task in the appropriate `tasks.md` (the feature's `tasks.md` for flat features; for phased features, a new wrap-up phase — add it to `meta.yml`'s `phases:` array and plan it with per-phase `/planning`, then run it through `/implement` and its phase-close before re-running this step on the integration branch (a shipped phase is never reopened); the amendment's `tasks.md` for amendment ship), implement it via /implement (same red-green-refactor cycle), and re-run from step 12b. Do not tag or merge a feature with failing tests.
   d. Review the implementation against the feature's design. For a flat feature, that's `.ndf/active/<slug>/design.md`. For a phased feature on its initial ship, walk BOTH the feature-level `cross-phase.md`'s `## Design` section AND each per-phase `phase-<phase-slug>/design.md` (legacy: `phase-M-<phase-slug>/design.md` for features whose phases were created under v4.0–v4.5.0; pre-migration features may still carry a feature-root `design.md` instead of `cross-phase.md` — walk that in those cases) — the feature-level umbrella carries shared interfaces and cross-phase architecture; the per-phase files carry phase-specific implementation contracts. Skip a phase whose `meta.yml` entry reads `dropped` — it was taken out of the plan and nothing was built for it. If the feature carries shipped amendments, review against the baseline as usual, and before recording a behaviour as a divergence, look it up in the spec's `Changes since v1.0` bullets (one per shipped amendment); open that amendment's `design.md` only then. Behaviour an amendment designed is not a divergence; each amendment was reviewed against its own design at its own ship. On amendment ship, review against the amendment's `design.md` (with the parent feature's design as context).
   d-bis. **Substrate fidelity check.** For each external system named in the spec (DB, blob store, message bus, third-party API), confirm at least one test exercised it against the real protocol — not just an in-process double, fake, or stub. Walk the spec's external-system list and the test suite's actual coverage. **Skip any external system already exercised by a declared-and-verified method this run** — keyed on the carrier, not on prose: a per-task `Verification: real-system exercise` carrier that returned PASS (the heavy check at Step 9.5 booted/drove that real substrate), or a close-altitude `**Verification:**` annotation whose declared end-to-end method exercised it (the phase-level gate at sub-step 1-bis, or the whole-feature gate at d-ter below). Those systems already met a real-protocol check this run; re-listing them would be a false gap. Legacy or otherwise unexercised systems — those covered by no declared method this run — get the full treatment below, exactly as today. For any such remaining external system where the test suite ran only against in-process doubles, name the substrate that ran (e.g., "in-memory mock for <system>") and surface it as a **▸ Surface-note** naming the gap and the alternatives (add an integration test as a follow-up task, accept the gap as known, restructure the test plan), **and append the gap to the feature's `open-questions.md`** (feature-level, prepended newest-first, committed with the rest of the close at step 12j) so it persists as a durable trail. Surface-only — does NOT block feature close, and a late redirect lands as a follow-up. The human sees the gap and can act on it, and the `open-questions.md` entry keeps it on record.
   d-ter. **Whole-feature acceptance gate.** (On a regular ship of a feature that carries shipped amendments, the gate verifies the feature's own block below. To find criteria an amendment changed, read the spec's `Changes since v1.0` bullets and open an amendment's `spec.md` only for a criterion its bullet touches. A changed criterion is checked as that amendment states it — the later amendment governing — and the verifier is handed that wording with the amendment named as its source. The amendments' own criteria are not verified again: each was verified at its own ship.) Read the cross-phase / flat Success-criteria block — for a phased feature, the feature-level `cross-phase.md` `### Success criteria` (inside its `## Spec` section); for a flat feature, `spec.md` `## Success criteria` (legacy pre-migration phased features may still carry a feature-root `spec.md` — read its `## Success criteria` in that case). **Read ONLY this cross-phase / flat set** — by the v4.6 artifact model the whole-feature success criteria are **disjoint** from the per-phase success criteria (those were already checked at each phase's sub-step 1-bis gate), so there is **no cross-altitude de-dup**: do not re-read or re-derive the per-phase criteria here. **One-line no-op guard:** skip any criterion in this block that was already discharged by a passed phase-level check this run — under a correctly-partitioned plan this guard is a no-op (the sets are disjoint); its only job is the rare case where a phase-scoped criterion is restated verbatim at the feature level.

      **On amendment ship, override the ship-unit source:** read the amendment's own `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/spec.md` `## Success criteria` block (and its `**Verification:**` annotation) in place of the cross-phase / flat set. The unit being shipped is the amendment, not the parent feature — the parent's success criteria belong to the parent's own close — verified there if it shipped, still to be verified there if it has not — so they are not verified here; and the disjoint/de-dup note above does not apply (no per-phase 1-bis gate runs on amendment ship). Everywhere the annotation-check, dispatch, and halt below say "cross-phase / flat" or "whole-feature," read the amendment's block / criteria instead — the machinery (Verification-annotation → `acceptance-verifier` dispatch → FAIL/CANNOT-RUN halt, or no-op when there is no annotation) is otherwise identical. This gives amendment close the same acceptance discipline as a phase close (sub-step 1-bis reads the phase's own `spec.md`), against the amendment's own criteria rather than a re-extrapolation.

      **If the relevant block carries a `**Verification:**` annotation** (the close-altitude carrier — one declared end-to-end method + reference for the assembled whole feature), verify the whole-feature success criteria against that declared method; **if it carries no `**Verification:**` annotation, this sub-step is a no-op — feature-close proceeds with the d-bis substrate-fidelity check as the only surface check, exactly as today.** A `**Verification:** none — <reason>` annotation is likewise a no-op (settled at planning); legacy features carry no annotation and are wholly unaffected.

      **Dispatch (annotation present).** Dispatch **exactly ONE `acceptance-verifier` subagent** in a single `Task` call — the same agent and dispatch surface as the per-task heavy step (Step 9.5) and the phase-level gate (sub-step 1-bis) — naming the feature and pointing it at the cross-phase / flat `**Verification:**` method + reference and the matching `## Verification recipes` family in `.ndf/project/testing.md`. It runs the declared end-to-end check against the whole-feature success criteria, captures the actual behaviour / rendered output to a scratch file, re-opens the named source reference and diffs the captured artifact against it with fresh eyes (an element checklist or the plan's recorded binding-vs-incidental annotation scopes what is binding; the source is the precision ground truth), and returns a terse verdict — `VERDICT: PASS|FAIL|CANNOT-RUN` plus a short `gaps:` list and an `evidence:` path. It does NOT fix. **Single linear run, no fan-out** (the verifier has no `Task` tool); if the declared check would need fan-out, the verifier returns CANNOT-RUN and you halt for the human. **Trigger-don't-hold** — only the terse verdict returns; the bulk stays in the verifier or its scratch file.

      **On the verdict:**
      - **PASS** → the whole feature meets its success criteria; continue feature-close (step e onward).
      - **FAIL / CANNOT-RUN** → **halt for the human** (main-agent layer) via the Decision-request / Question-request format (per `.claude/ndf/ask-formats.md`). This includes an `artifact-not-built:` gap — the verification-move is per-task only; at close altitude every task in the scope is closed, so there is no `NOT STARTED` provider to move to. Unlike the per-task heavy path, there is **NO auto-fix cycle and NO implementer re-dispatch at feature-close** for a success-criteria failure (the description check corrects from the code — Step 12 f-ter sub-step 4) — a whole-feature success-criteria failure is a re-planning / scope decision for the human, not a one-task fix. Surface the gap and wait; do not continue the close.

      This halt is a **main-agent orchestration halt** (the TENSION / reviewer-re-flag layer) and does **NOT** add a value to the TASK_REPORT `halt_reason` enum (which stays the five values defined in the TASK_REPORT contract above).
   d-quater. **Scope-close plan-guardian backstop.** The per-task dial can miss a task that changed behaviour *inside* an existing locked surface without touching a signature or adding a symbol — a named, accepted residual. This is its catch: one plan-guardian pass on the **accumulated diff** at the boundary that closes the task queue.

      **Fires when all three hold:**
      - this is **not** a direct-mode single-task run — i.e. NOT both of: the closing scope's `tasks.md` holds exactly one task, AND you implemented it yourself in this session rather than dispatching `task-implementer`. Both halves are readable where you stand: count the `## Task N:` entries, and you know whether you dispatched. (See the carve-out below); AND
      - the closing scope contained **≥1 task that closed without a pg dispatch**; AND
      - the accumulated diff is **not wholly planning artifacts** (a scope whose every change is under `.ndf/` has no implementation for pg to guard).

      **The predicate is the cost line, read — not remembered.** For each task in the closing scope, read its `**Cost:**` line in `tasks.md` and look at `reviewers=`. A task whose list omits `pg` is pg-less. **A task with no cost line at all is treated as pg-less and the backstop fires** — legacy tasks predate the line, and an absent record is not evidence of a dispatch. This is the fail-safe direction: a missing line costs one extra review, a wrongly-trusted line costs the catch.

      **Dispatch:** one plan-guardian on the accumulated diff (`git diff --stat` across the closing scope), briefed that it is reviewing a completed scope against the feature's design rather than a single task. Findings route like any close-time reviewer finding — to a fix task per sub-step c, or a `decisions.md` divergence entry per sub-step e. A finding it tags LOW is listed in the close summary, where there is one, and routed nowhere else.

      **A direct-mode single-task run gets no backstop.** One task, closed in the main session, with no queue behind it: the dial already read that task against the table, and re-reading it at close would re-litigate that decision on every small task — reinstating `pg` across the whole lane the dial exists to create.
      **What this leaves, stated rather than argued away:** the dial reads the implementation commit (`git diff --stat HEAD~1`). A task can also carry reviewer auto-fix `[fix]` commits — code written *after* the dial fired, where only the flagging reviewer re-ran. So the accumulated diff is **not** identical to what the dial saw, and in a direct-mode single-task run nothing reviews the difference. Accepted, as the smallest scope with the least behind it; revisit when telemetry can price it.
      **Everything else gets the pass**, including a single-task *phase* — a phase is chain-dispatched, never a direct-mode run.
      A run that closes **no** scope (a task mid-queue, a hotfix) defers the backstop to the run that does close it — the accumulated diff is reviewed once, at the boundary, whoever gets there.

   e. If the implementation diverged from the design, document why in the feature-level `.ndf/active/<slug>/decisions.md`. A divergence that changes a part's contract reaches its page at step f-ter.
   f. Update `.ndf/active/<slug>/current-state.md` (feature-local) with the post-feature distillation: what was built, key decisions, locked interfaces, lessons learned, and conventions established. If the file already has a surface-stability snapshot from mid-feature, update it — don't append a second version. Other features read locked interfaces from the system description (step f-ter), not from this file.
   f-bis. **Decision-code reconciliation.** For each entry in this feature's `.ndf/active/<slug>/decisions.md` that declares a convention, pattern, or interface contract, confirm the shipped code matches what was declared. For each entry this ship added — on an amendment ship, the entries added since the amendment's branch was cut — that is confirmed or amended and fixes a contract or invariant of a part, the part's page (or its map entry) must state the fact with a `Decided:` line naming the entry: add that page to step f-ter's due pages. A project-wide coding or team convention such an entry fixes is stated in `.ndf/project/conventions.md` with the same line, now. Three outcomes per entry:
      - **Confirmed.** Code matches the decision. No action; the decision stands as written.
      - **Drifted — amend.** Code diverged in a way that's the current intent. Append a follow-up entry at the top of the same `decisions.md` referencing the original (`**Amends:** [<orig-date>] — <orig title>`) and describing the actual shipped behaviour. The original entry stays in active (it's not superseded — it's amended). Future readers see both.
      - **Declared but unexercised.** No code in this feature actually uses the pattern. Append a one-line note to the entry: `**Status:** Declared but unexercised as of feature-<slug> close.` Future planners reading this entry know it isn't load-bearing — they should re-validate before relying on it.

      This step pairs with the Stage 2 cross-feature surface check in /planning. Amendments and "declared but unexercised" notes go in `decisions.md` itself — the surface-stability update in `current-state.md` (step f) should reflect the amended state, not the original declaration.
   f-ter. **System description.** The close brings the system map (`.ndf/project/architecture.md`) and its pages (`.ndf/project/architecture/<name>.md`) to the shipped state (formats, rules and the other writers: /planning's *System map format*, *Page format* and *Who writes the map and the pages*). On an amendment ship the diff is the amendment's; on a regular ship of a phased feature it is the integration branch's whole diff, after each phase-close ran this step for its own phase. With no map (`.ndf/project/architecture.md` absent), skip this step and say so in the close summary — the next `/planning` writes the map.

      **The description halt.** The map stays within 200 lines. When this close cannot keep it there — the map was over 200 lines when the close began and an edit would touch it, or the moves in sub-step 3 cannot bring it back within 200 — stop. Restore every file this Step 12 changed to its committed state (`git restore -- <path>`) and delete every file it created, so the branch is as its last task left it. Then **■ Halt**: *"The system map (`.ndf/project/architecture.md`) <is|would be> `<n>` lines — over its 200-line limit — and finishing this feature needs to change it, so the finish stopped. Your code and task commits are untouched; only the edits this finish made to the description and the feature's records were undone. To fix the map, on `<main>`, run `/planning write the system description from the code` — a docs-only feature that brings the map within 200 lines and moves the detail into one page per part — finish it with `/implement`, and merge it into `<main>`. Then <merge-down>, and run `/implement` on `<branch>` again."* When the map *is* over the limit, read `<main>`'s map as *The system map's limit, at entry* does; when that read selects the merge notice, the halt's last two sentences are instead: *"`<main>` already has a map within the limit (`<m>` lines) that this branch has not merged yet. To take it in, <merge-down> — if a merge stops on a conflict in the map, keep the version being merged in — and run `/implement` on `<branch>` again."* — `<m>` the count that read printed for `<ref>`'s map, and `<ref>` in place of `<main>` as the first branch `<merge-down>` merges. `<main>` is the branch features merge into (main, or the project's integration branch), whatever this close's own merge target is. Write *is* when the map was over the limit before this close began, *would be* when this close's edits took it over. Fill `<branch>` with this branch's name, `<main>` with that branch's name, and `<merge-down>` with the merges, in plain words: *merge `<main>` into `<branch>`* — or, on a phase branch, *merge `<main>` into `feature/<slug>/integration`, then `feature/<slug>/integration` into `<branch>`* — or, on an amendment opened in place, *merge `<main>` into `<the branch it was cut from>`, then that branch into `<branch>`*. The restore leaves this branch with only its task commits, so switching away is safe.
      1. **Base and due pages.** `<base>` is `git merge-base HEAD <target>`, where `<target>` is the branch 12j will offer to merge into (main, or the base recorded in the feature's `decisions.md`). The due pages are: the pages named in `## Description` (the feature's `design.md`, or the one-line `Description:` in `spec.md` where an S-size design lives there; on a phased feature, `cross-phase.md` and every phase's `design.md`; on an amendment, the amendment's `design.md`); the pages step f-bis added; every page a docs-only description feature wrote, and the map when it wrote the map; and the files `sh .claude/ndf/architecture-check.sh --due --base <base>` prints — every page, and the map, with a citation into a path the diff touches, plus the map when the diff touches a top-level unit nothing cites. When nothing is due, skip sub-steps 2–4 and say so in the close summary.
      2. **Bring each due page to the shipped state, from the code.** Edit the sections the change affects, moving and minimally editing the existing language; never append a ship narrative — that stays in the feature's `current-state.md`. Re-point a citation whose path or symbol moved to where it now lives. State each contract or invariant this feature's decisions fixed, with its `Decided:` line. Give a new part its map entry; give a part its own page, linked from the map, once what there is to say about it reaches 15 lines — a part `## Description` marks `(new)` with less than that stays a map entry, and the close summary says so.
      3. **Keep each due page in shape**, and name every move in the close summary; a move re-points the map and every page's link to the moved page:
         - over 150 lines → split it along its own `## ` sections into pages, each linked from the map;
         - under 15 lines → fold it into its map entry and delete the page;
         - the check reports it changed together with another page in each of their last five closes → merge the smaller into the larger and re-point the map, when the result stays within 150 lines; otherwise name the pair in the close summary;
         - the map over 200 lines after this close's edits (it was within 200 when the close began) → move the detail of entries into their parts' pages, creating a page once its content reaches 15 lines, or grouping several small parts' detail into one cross-cutting page; if that cannot bring it within 200, the description halt.
         These moves keep the existing language. Redrawing the decomposition beyond them is a docs-only feature (/planning, *Building or redrawing the description*), not a close step.
      4. **Verify against the code.** Dispatch `acceptance-verifier` in its description mode, naming every due page, every page sub-step 3 created, and — when the map is due — the map entries to check: those that differ from `<base>` and those whose citations the diff touches. On a page it checks the whole page. When many pages are due, split them across several dispatches with the same brief. It re-opens the code behind each citation, checks each stated contract, shape and invariant against it, and returns `VERDICT: PASS|FAIL|CANNOT-RUN` with one gap per wrong claim. A round is one dispatch, or the set of split dispatches, over the pages it names; at most three rounds. On FAIL, first correct every plain gap from the code — the gap line names the page, the statement and what the code shows, and the correction is to state that; a behaviour that depends on a setting is stated as that dependence, naming the setting; an `ambiguous:` line with one cited reading is a plain gap corrected to that reading. Then, for each gap that is an `ambiguous:` line carrying two cited readings, or that falls on a line this close rewrote in answer to an earlier round's gap and names the opposite of what that earlier gap said the code shows, put one Decision-request to the human (per `.claude/ndf/ask-formats.md`: one statement per request, no recommended option, the options the readings phrased as the page would state them, the implication what the page will state, the citations below the options); record the answer as an entry in the feature's `decisions.md` with the human as `**Author:**`, write the chosen reading on the page with that entry's `Decided:` line, and continue with the rounds left — the page edits stay uncommitted on the branch meanwhile. A later round re-dispatches only the pages a gap named, each checked whole — for the map, the entries a gap named — and names the answered statements as settled, which the verifier skips; a gap on an answered line is dropped, and a round whose gaps were all answered ends the check. Plain gaps left after the third round are corrected from the code and recorded, one line per statement, as one `[OPEN]` entry in the feature's `open-questions.md` in the standard entry format, `**Author:**` line included, titled *Description statements corrected on the last check, not re-checked* and tagged `[affects: feature-<slug>]` (`[affects: phase-<phase-slug>]` at a phase close); the close summary cites it (Step 12k), and a later close whose check covers those statements moves the entry to `open-questions-resolved.md` with `**Resolved by:**` or replaces it with its own. CANNOT-RUN names a page that does not exist: correct the list you dispatched (create the page, or drop one sub-step 3 folded) and dispatch that list once more within the same round; a second CANNOT-RUN on the same list halts for the human as d-ter's does.
      5. **Run the check last:** `sh .claude/ndf/architecture-check.sh --base <base>`. Exit 1 lists FAIL lines on what this close touched — fix them and run it again; the close commits only on exit 0. A FAIL on the map's ceiling is the description halt. Exit 2 means `<base>` is wrong — re-derive it. Print the final output verbatim in the close summary; notes on files this close did not touch are reported there and left.
   g. **Status-partition sweep.** Scan the feature-level `decisions.md` and `open-questions.md` files under `.ndf/active/<slug>/` for entries whose body indicates supersession or resolution but haven't been moved:
      - Any entry in `decisions.md` containing `**Superseded by:**` should already be in `decisions-archive.md`. If found in active, move the entry block now (the move is committed with the close at step 12j).
      - Any entry in `open-questions.md` containing `**Resolved by:**` should already be in `open-questions-resolved.md`. If found in open, move now.
      - **Parked-findings sweep.** Read the `## Parked findings (planning-quality)` section at the bottom of `open-questions.md` — the MEDIUM and LOW findings parked during this feature instead of being looped on. Walk it once. A line whose subject no longer exists, or which a later rewrite already made true, is deleted. A line that still describes a real inconsistency is fixed now, in this sweep, and committed with the rest of the close at step 12j. Delete the section when it empties. This sweep is what makes parking safe rather than a quiet drop, so do not skip it because the list is long — but it is also the only pass these findings get: anything genuinely too large to fix here becomes an `[OPEN]` entry in `open-questions.md` or a follow-up task, named in the close summary. Nothing leaves this section silently.
      - Grep the feature's task list(s) for `Verification: moved — task` (skip a phase whose entry reads `dropped`: its tasks never ran, and checks moved to them were settled when it was dropped). For each hit, confirm the named task — **in the same task list as the hit; a move never crosses one** — reads COMPLETE and carries the moved criterion; any that does not is a moved check that never ran — surface it as a ▸ Surface-note at the close summary naming the alternative (run the check now, or open a follow-up task), never a silent pass.

      Mechanical operation — grep for the marker, move the entry; step 12j commits it — **except the parked-findings sweep above**, which is a judgement pass: deciding whether a parked finding is now stale or still real cannot be done by grep, and it is the only pass those findings ever get. Do not skim it because the bullets around it are mechanical. Empty result = clean partition; nothing to do.
   h. No field-note pass at close. Framework friction is filed at the moment it happens, under CLAUDE.md's Methodology-awareness bar; feature close does not recall the feature for more.

   12-tier1. **Tier-1 changelog-append (amendment ship only — skip on regular feature ship).** When this run is closing an amendment (branch `feature/<slug>-amendment-<NN>`, last task COMPLETE in `amendments/a<NN>-<slug>/tasks.md`), fire the tier-1 changelog-append BEFORE step 12i. Procedure:
      1. Read the amendment's `spec.md`, `design.md`, `tasks.md` (including completed Status content under each task).
      2. Draft a **1-3 sentence factual summary** of what the amendment changed (added, modified, removed) — bounded, factual; not a synthesis of the entire spec.
      3. Open the parent feature's spec artifact. For a flat feature, that's `.ndf/active/<slug>/spec.md`. For a phased feature, that's `.ndf/active/<slug>/cross-phase.md` (the changelog appends inside the `## Spec` section's existing `### Changes since v1.0` subsection; on pre-migration phased features the umbrella may still be split as feature-root `spec.md` — append there in that case). If a `## Changes since v1.0` section (flat) or `### Changes since v1.0` subsection (phased, inside `## Spec`) does NOT exist at the bottom, create one (this is the first amendment). The main spec body — everything ABOVE the `Changes since v1.0` heading — is NOT modified.
      4. **Idempotency guard — read before write.** Before appending, read the existing `## Changes since v1.0` section (flat features) or the existing `### Changes since v1.0` subsection inside `## Spec` (phased features, v4.6+; pre-migration phased features on stale branches still use `## Changes since v1.0` in `spec.md`). If a bullet already exists for this `(YYYY-MM-DD, a<NN>, <amendment-slug>)` triple — or, more loosely, if the last bullet in the section already matches the amendment about to be summarized (same date, same `a<NN>`, same `<amendment-slug>`) — SKIP the append. It landed on a prior crashed run.
      5. Append ONE bullet to the `## Changes since v1.0` section (flat features) or the `### Changes since v1.0` subsection inside `## Spec` (phased features) in the format:
         `- YYYY-MM-DD (a<NN>) — <amendment-slug>: <1-3 sentence summary>.`
      6. The append is **async** — it is committed with the rest of this close's writes in the `[<slug>][meta] amendment-<NN>-close` commit at step 12j. No separate decision-request gate; review happens via `git log`.

   i. **Archive move.** Move the folder using `git mv` (verbatim move; no LLM-mediated copy — see "Inspect over execute" / "Verbatim text moves use bash CLI" guidance):
      On a project's first close `.ndf/archive/` does not exist yet, and `git mv` into a missing parent fails: run `mkdir -p .ndf/archive` first whenever this step moves the folder.
      - **Regular feature ship:** `git mv .ndf/active/<slug>/ .ndf/archive/<slug>/`
      - **Amendment ship — read the parent feature's `meta.yml` `status` first.**
        - **`amending` or `shipped`, and the folder has been in the archive on this line** (`git log -1 --format=%h -- .ndf/archive/<slug>/` prints a commit) — the feature shipped before; `/planning` Mode 1 moved it out of the archive for this amendment (`shipped` here means an earlier run already flipped it — see the recovery case above): `git mv .ndf/active/<slug>/ .ndf/archive/<slug>/` (the entire feature folder, including the now-shipped amendment subfolder, moves back), unless the folder is already under `.ndf/archive/`.
        - **Otherwise** — the feature has not shipped, and Mode 1 opened the amendment in place (a never-shipped feature can read `amending`): **no move.** The folder stays in `.ndf/active/<slug>/`.

      Then update the feature's `meta.yml` (under `.ndf/archive/<slug>/meta.yml` after a move):
      - **Regular feature ship:** set `status: shipped`, `shipped_at: <ISO date>`. Preserve all other fields (including `created`, `owner`, and the `phases:` array — every entry already at `status: shipped` or `dropped` per the feature-close precondition above) via in-place Edit; full rewrite would drop fields silently. If the feature's `shipped_at` is already set when this step fires (subsequent ship event after re-opening), overwrite with the new date.
      - **Amendment ship, opened in place (the second case above):** update only the amendment folder's own `meta.yml` (at `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/meta.yml`) — `status: shipped`, `shipped_at: <ISO date>`, as an in-place Edit preserving every other field. Do not touch the parent's `meta.yml`: its `status`, `shipped_at` and `phases:` stay as they are.
      - **Amendment ship, the feature shipped before (the first case above):** set `status: shipped`, `last_amendment_at: <ISO date>` on the parent feature's meta.yml — preserving `created`, `owner`, `shipped_at` (the original ship date from initial feature ship; do NOT overwrite — amendments preserve the parent's first-ship date), and the `phases:` array if the parent feature was phased. Also update the amendment folder's own `meta.yml` (at `.ndf/archive/<slug>/amendments/a<NN>-<amendment-slug>/meta.yml`): set `status: shipped`, `shipped_at: <ISO date>`, preserving the other fields written by /planning Mode 1 (`created`, `parent_feature`, `amendment_number`, `amendment_slug`). Implement as an in-place Edit, not a full rewrite, so all other fields are preserved. The two writes happen in lockstep so the parent feature and the amendment subfolder agree on shipped state — a later close's open-amendment check reads them to tell a shipped amendment from an in-flight one. Snake_case is the single naming convention for every meta.yml field, so the same field name reads identically regardless of which writer produced the file.

      **Phase-branch cleanup (phased features, only when this step moved
      the folder).** After the archive move and meta.yml update, delete the
      per-phase branches
      (`feature/<slug>/phase-*` — the glob matches both slug-only and
      legacy M-prefixed phase branches) locally and on origin: for
      each phase entry in the now-shipped meta.yml's `phases:` array that has
      a `branch:` (a dropped phase has none), read it verbatim (slug-only OR
      legacy shape) and, after `git fetch --prune origin` (skip with no
      `origin`), run `git branch -D <branch>` where `git branch --list
      <branch>` prints it and `git push origin --delete <branch>` where
      `git rev-parse --verify --quiet refs/remotes/origin/<branch>` finds it;
      a refused remote delete is said and handed to the human as that exact
      command. The
      phase commits remain reachable from the feature branch via the merge
      commits and from the `feature-<slug>-phase-<phase-slug>-complete`
      tags (legacy: `feature-<slug>-phase-M-complete`).

   j. **Commit the close first.** Before the options below are presented,
      commit every write Step 12 made — the record updates and sweep moves
      from 12a through 12g, the tier-1 changelog append on amendment ship,
      and 12i's archive move and `meta.yml` updates — as **one** commit,
      with exactly this subject:
      - **Regular feature ship:** `[<slug>][meta] feature-close`
      - **Amendment ship:** `[<slug>][meta] amendment-<NN>-close` — the
        parent feature's `<slug>`, as on every commit of an amendment, and
        `<NN>` as in the branch name.

      Legacy features substitute `<NNN>-<slug>` for `<slug>` (the `$FEAT`
      rule). `git add` only what this close touched — the feature's folder
      where 12i left it (`.ndf/archive/<slug>/`, or `.ndf/active/<slug>/`
      for an amendment opened in place) and any `.ndf/project/`
      file — staging and committing as two separate Bash calls (per the
      close-out commit's two-call rule at Step 10). It is not a task commit:
      per-task squashing collapses a task's own commits at that task's
      close, and this commit lands after the last of them.

      **Then finish the feature branch — present options to the human:**
      - **Merge locally** to main (the default for solo work). An amendment
        opened in place on a feature that has not shipped merges instead into
        the branch it was cut from — the line that holds the feature's
        folder: name that branch in the option so the human can correct it,
        and merge with `--no-ff` (a fast-forward would put the amendment's
        `[<slug>][task-N]` commits on that line's first-parent history, where
        the "already committed?" search would take them for the feature's own
        task N). A phased feature whose integration branch was created from
        a base other than `main` (its phases were merged straight into that
        base) merges back into that base — the feature's `decisions.md`
        records which branch it was created from; name it in the option.
        When 12i moved the folder into `.ndf/archive/` and the target still
        holds a planning-time copy under `.ndf/active/<slug>/`, a conflict on
        the folder is resolved by keeping the archive side: take the files
        under `.ndf/archive/<slug>/` and delete the `.ndf/active/<slug>/`
        paths. This does not apply to an amendment opened in place — nothing
        was archived; resolve its conflicts file by file.
      - **Push and create a Pull Request** (when team review is needed before merge).
      - **Keep the branch as-is** (when the human wants to handle it later).
      - **Discard** (when the feature was exploratory or superseded — requires typed
        confirmation: "Type 'discard' to confirm deletion of branch and all commits").
        When discarding: add a decisions.md entry at the feature level
        (`.ndf/active/<slug>/decisions.md`) explaining why the feature was
        abandoned.
      When you work in a worktree, merge and delete from the primary checkout
      (`git -C <path>`, the first line of `git worktree list`). After a local
      merge, push the branch you merged into: `git push origin main` (or that
      branch's name; skip with no `origin`). The push-guard hook
      (`.claude/hooks/push-guard.sh`) allows this — it only blocks
      `--force`-flavoured pushes that touch main/master. If that push is refused
      (a base that takes changes only through merge requests), stop here: delete
      nothing while the merge exists only in this clone, and hand the human the
      push and the steps below as commands. Otherwise delete the merged branch —
      `<branch>` is its actual name (`feature/<slug>`,
      `feature/<slug>-amendment-<NN>`, `feature/<slug>/integration`) — one
      command per step so a refusal names its step:
      1. `git fetch --prune origin` (skip with no `origin`).
      2. Where `git rev-parse --verify --quiet refs/remotes/origin/<branch>`
         finds a copy on origin, `git merge-base --is-ancestor
         refs/remotes/origin/<branch> <branch>` must hold. If it fails, origin
         holds commits this clone never merged: leave origin's copy, say so,
         and skip step 5.
      3. A worktree other than your own that has the branch checked out:
         `git worktree remove --force <path>` (the close commit has landed;
         what remains there is runtime output). When the branch is checked out
         in the worktree you work in, step 4 and that removal go to the human —
         12k's handoff names them: `git worktree remove --force <path>`, then
         `git branch -D <branch>`.
      4. `git branch -D <branch>` (the merge you just made is the proof it
         merged; `-d` measures against the branch's upstream, which a close
         commit that was never pushed fails).
      5. Where step 2 found a copy on origin and held: `git push origin
         --delete <branch>`, which the push-guard hook allows.
      When a worktree removal or the remote delete is refused, say so and hand
      the human that exact command. On the PR path, whoever merges the pull
      request deletes the branch on origin (or the host's delete-on-merge
      setting does), and each developer deletes their local copy afterwards;
      every other clone runs `git fetch --prune`. After PR creation, clean up
      any worktrees other than your own. After discard, clean up worktrees and
      delete the branch.

   k. **Artifact summary in chat.** After all feature-close updates land (current-state.md distillation, decisions.md amendments, the system description — pages written, created, split, folded or merged, the check's output verbatim, and the `[OPEN]` entry of statements corrected on the last check and not re-checked when there is one — sweep results, the archive move if 12i made one, tier-1 changelog-append on amendment ship), post a summary in chat for the human covering the close, **in the session-ending shape** (`.claude/ndf/ask-formats.md`): *what you need from them* is nothing — the merge/PR choice was answered at 12j — the facts below are the content of *what happens next* (on the local-merge path, 12l tags the feature right after this turn — a silent mechanical step with no chat turn of its own, so this summary stays the last thing the human reads); the handoff names the feature, the branch — on the local-merge path the branch merged into, plus the worktree removal and local delete 12j left to the human when you worked in one — and what to run next. On the PR and keep-as-is paths nothing is tagged; say so in one line. Regular feature ship: *"Not tagged yet: `feature-<slug>-complete` is placed once this branch is merged — by you on the merge commit, or by `/planning` the next time it amends this feature from the branch it was merged into. Until then, `/planning` on `<branch>` reopens this work rather than starting a new amendment. Once it has merged, the branch is deleted: whoever merges it deletes it on origin (or the host's delete-on-merge setting does); you delete your local copy."* Amendment ship: *"Not tagged yet: once this branch is merged, tag the merge — `git tag feature-<slug>-amendment-<NN>-complete <merge commit>` and push it. Until then, `/planning` on `<branch>` reopens this amendment. Once it has merged, the branch is deleted the same way: on origin by whoever merges it (or the host's delete-on-merge setting), locally by you."* On discard: *"Discarded — nothing is tagged."* Re-read the modified files before summarizing — summarize from what's persisted, not from memory. Cover what was built, key decisions made, lessons captured, sweep results if any entries moved. Length adapts to feature scope (soft cap ~300 words / ~10 bullets). One summary covers the whole feature close. **Proportionality carry:** if any ≥5-file task in this run was judged to diverge from its Stage-4 Proportionality claim (Step 10's Proportionality check), also post the aggregated **▸ Surface-note** here as a standalone note — it is carried in your context (the check writes no record), so it is exempt from the summarize-from-persisted rule above; with no divergences, nothing is posted.
   l. **Tag the feature — local merge only.** Only when 12j merged locally, tag the merge result on the branch you merged into. On the PR and keep-as-is paths nothing is tagged here (12k's line says when it is); a discard is never tagged.
      - **Regular feature ship:** `git tag feature-<slug>-complete && git push origin feature-<slug>-complete`
      - **Amendment ship:** `git tag feature-<slug>-amendment-<NN>-complete && git push origin feature-<slug>-amendment-<NN>-complete`
      - With no `origin`, skip the push; the tag stays local.
      - **Phased feature (inside a regular feature ship):** the phase-completion tags `feature-<slug>-phase-<phase-slug>-complete` (legacy: `feature-<slug>-phase-M-complete`) were pushed at each phase's merge commit during step 12-phase (one tag per phase, at the merge into the feature branch); the final feature-complete tag fires here at the end.

      Legacy `<NNN>-<slug>` features tag with the legacy identifier in
      place of `<slug>` — `feature-<NNN>-<slug>-complete` etc. The
      `$FEAT` rule applies: use the branch's second segment verbatim.

      git push does NOT propagate tags by default; without the explicit push the tag exists only on the local clone and other developers / CI never see it.

## If the plan turns out to be wrong — or even just suspect

This will happen. Implementation is where plan weaknesses become visible — an
edge case the design didn't anticipate, two components that don't compose as
assumed, an approach that seemed clean on paper but creates coupling problems
in practice.

**You do not need to know the plan is wrong to stop. Suspecting it is enough.** When in doubt, stop.

**This taxonomy is the main agent's.** A dispatched `task-implementer` has one
move — halt `plan-suspect`, early (see its contract) — because it cannot write
planning artifacts and its dispatch dies either way. Classification and
correction happen here, at the orchestration layer, on the implementer's report
or on what you found yourself.

Classify the correction, then act. **K0–K3 are exhaustive**; each names the
smallest response that is honest about what is actually wrong. When two rungs
both look plausible, take the higher one.

**K0 — you cannot classify it yet.** Something feels off and you can't pinpoint
it. *Suspecting is enough.* Stop. Log the concern in the feature-level
`open-questions.md` under `.ndf/active/<slug>/` (including phase-cross-cutting
concerns on a per-phase branch, since there is no per-phase
`open-questions.md`). If the question genuinely spans features, it goes to
`.ndf/project/project.md`'s `## Open questions (cross-feature)` section
(/planning, *Decisions that bind beyond this feature*). Use the format defined in the /planning command's
Document formats section. Bring it to the human. Do not continue implementing
until the question is resolved.

**K1 — the plan's *description of reality* is wrong; the intent is unchanged.**
The plan says the cache is write-through and it is write-back; a `file:line`
citation has drifted; a named symbol is spelled differently. Nobody's intent
changes — the plan just describes the world incorrectly. Edit the artifact in
place yourself — and when the corrected fact is stated in other places too,
correct them in the same pass, per Step 10's *Sweep every carrier before you
re-gate* — append the audit entry to the feature's `decisions.md`, dispatch
planning-quality **on the delta** (not the whole artifact), post a **▸
Surface-note**, commit the correction (*Commit a correction before any code
that follows it*, below), and continue the loop. No halt, no `/planning` trip.

**What that dispatch returns is graded by the same ladder as every other
one** — it is one of the pq dispatch points the *Planning-quality gate*
paragraph at the top of this file names. A CRITICAL or HIGH holds the correction: resolve it before
the Surface-note and the loop. MEDIUM and LOW park per /planning's *Parked
findings* (a `(surface — do not park)` tag goes into the Surface-note instead).
A DECISION-CONFLICT halts for the human — a correction that reopens a decision
is not a K1 at all, and that verdict is the evidence it was misclassified.

The test is sharp and it matters: **would anyone have decided differently if the
plan had said the true thing?** No → K1. Yes → K2 at least. If you find yourself
arguing that the intent "basically" survives, that is a K2.

**K2 — the correction changes something that was decided.** Two shapes:

- **Contract-shaped** (an acceptance criterion, a locked facet, an interface
  detail): surface an **inline Decision-request**, apply what the human chooses
  — with its sweep (Step 10's *Sweep every carrier before you re-gate*) and its
  audit entry — dispatch planning-quality on the delta, graded by the ladder,
  commit it (below), and resume the loop. No `/planning` trip. **Spec-level scope additionally carries
  the cascading impact check first** — does this change affect other features'
  specs, designs, or task lists, or the system description (the map and its
  pages); on a per-phase branch, does it cross phase boundaries (touching
  the feature-level `cross-phase.md` umbrella rather than just the per-phase
  `spec.md`)? Then offer the three options with effort/risk for each: **(a)
  adjust in place** — update the relevant spec artifact (flat feature at
  `.ndf/active/<slug>/spec.md`, phased-feature cross-phase umbrella at
  `.ndf/active/<slug>/cross-phase.md` under its `## Spec` section, per-phase at
  `.ndf/active/<slug>/phase-<phase-slug>/spec.md` — legacy
  `phase-M-<phase-slug>/spec.md` — or the amendment subfolder for amendment
  runs), propagating to the corresponding `design.md` / `tasks.md` and any
  cross-feature artifacts in `.ndf/project/` other than the system map and its
  pages (name a changed page in the design's `## Description`; the close
  writes it); **(b) rollback** — revert to the
  last clean commit and re-plan from the point of divergence; **(c) reduce
  scope** — cut the part that's wrong and deliver what still holds. Don't just
  "update the spec" — make the scope of the change visible.
- **Design-shaped** (a reshape of an existing component): update the relevant
  design artifact — for a flat feature `.ndf/active/<slug>/design.md`; on a
  per-phase branch the change scope dictates the file, with phase-internal
  tweaks in `.ndf/active/<slug>/phase-<phase-slug>/design.md` (legacy
  `phase-M-<phase-slug>/design.md`) and shared cross-phase interface changes in
  the feature-level `.ndf/active/<slug>/cross-phase.md` under its `## Design`
  section (on pre-migration features this may still be a feature-root
  `design.md`), the latter requiring a sister-phase sweep to surface downstream
  impact; on an amendment run, the amendment subfolder's `design.md`. Then
  write the correction's audit entry, dispatch simplicity-challenger,
  plan-guardian and planning-quality on the **delta** as one fan-out, answer it
  in one fix pass and re-check per /planning's *One fan-out per correction*,
  commit the correction (below), and **proceed** — Ask only on a CONCERN from simplicity-challenger or
  plan-guardian not tagged LOW, or a TENSION; planning-quality's findings
  follow the ladder. The fix pass's sweep brings the audit entry up to date:
  the owner's rulings, what the pass changed, and any LOW. Listing a LOW is a
  transcription and calls for no re-check of its own. A clean delta review is not a reason to
  stop the loop and wait.

**K3 — the correction needs work the plan does not contain.** New tasks, scope
expansion, or a reshape reaching beyond the existing components. This is a real
`/planning` trip via **Mode 4** (`scope-correction`, widened to cover in-flight
features — see /planning). Package a brief: what you were doing, what you found,
what you believe needs to change, and **which task to resume at**. The reshaped
design gets its sc+pg delta review *there*, not here. Do not invoke `/planning`
yourself — slash-command chaining isn't supported in this direction, and the
human's own invocation is what authorises the correction; surface the brief and
let the human invoke it. Resume at the named task when the human tells you to.

**Every correction's audit entry is titled so it can be found.** K1 and K2 write theirs here; give it the H2 title `## [YYYY-MM-DD][<seq>] — <K1|K2> correction: <artifact> — <one line>`, keeping the `[<seq>]` slot the decisions.md entry format requires to disambiguate same-date entries (corrections are unbounded per day). A K3's entry is written by `/planning` Mode 4, not here. The rung is in the title because plan-guardian back-checks these entries and must locate them by `Grep`, not by reading every decision in the file and judging which were corrections — a judgment this framework does not license anywhere else, and would not start here.

**Commit a correction before any code that follows it.** Two corrections are Step 10's writes and ride its close-out commit instead: a verification-move (Step 9.5), and a correction Step 10 itself writes. Every other correction — Step 1's, Step 9's, or one on an implementer's halt, Step 9.5's fix cycle included — is committed on its own: once the delta review its rung names is answered, stage every file the correction and its sweep wrote and commit them, staging and committing in two separate Bash calls. A correction that calls for a rollback is written after it: roll back first. Step 1's pre-dispatch writes are one such commit for all its checks. The subject depends on whether this task's code commit is on the branch (reachable from HEAD):
- **Not on the branch** (none yet, or a reset took it off; a `git revert` leaves it on): `[plan][correction] <slug>`.
- **On the branch**: the code commit's own bracketed task prefix as its subject carries it — `git log -1 --format=%s <code-commit-sha>`, or, where you hold no sha, the prefix Step 7 gives a code commit — followed by `[meta] correction`: `[<slug>][task-N][meta] correction`, phased `[<slug>/<phase-slug>][task-N][meta] correction`, legacy forms included. It is one of this task's commits, so with squashing on Step 10 folds it into the task's single commit.

A K3 correction is committed by `/planning` as `[plan][correction] <slug>`; when it lands after this task's code commit, Step 10 leaves this task's commits separate.

**Grounding disciplines bind K1 and K2 writes.** Cite any internal-data claim to
its authoritative source, ground any claim about what was decided, deferred,
deliberately removed, already rejected, or what a guard exists for in the `.ndf/`
records (see `.claude/ndf/investigating.md`), and treat a carried-forward source-code citation as
**stale until re-opened**, writing it back as a durable handle rather than a line
number — line numbers drift, and a correction that pins a drifted citation is a
new K1 waiting to happen. A value a correction states about a supplied reference
(a colour, a size, a wording in an annotation or a criterion) is read off the
reference — an image's colour or size with a tool that reports the pixel
values, not by viewing it, and stated as what the sample shows (a colour
family, an approximate size) with the sample as evidence; left to the source
only when it cannot be read. A value
that differs from the reference cites the `decisions.md` entry where the owner
ruled on it; with no such ruling, it is a K2. A size, colour, spacing or position a
correction states about something on one of the project's own pages is a runtime
question (*Inspect over execute*):
probe it; where you cannot get the reading here, ask the owner to measure it — a K1
included — and cite the reading; never take it from the code that produces it. If
the owner cannot measure it either, record it as an open question rather than state
a value.

**Corrections proceed under any permission mode; a contract-shaped K2 still asks.**
A K1 proceeds and writes the corrected artifact in place, asking only for an owner
measurement the grounding disciplines above require. **A contract-shaped K2
requires a bounded Ask, regardless of artifact path** — this rule is
prose-enforced: no hook enforces it (acceptance criteria live in `tasks.md`,
which nothing gates), and plan-guardian's back-check is the catch. One narrow
exception: the **verification-move** (Step 9.5) — relocating an AC's check,
unchanged, to the later task that builds its substrate — announces and
proceeds without an Ask. What licenses it is not that only position changes;
it is that an existing step **re-enforces the moved obligation at its
destination** (the receiving task cannot close without running the check).
That re-enforcement is the test: a correction the framework does not re-check
at its destination is not this exception, and nothing else inherits it.
Everything outside Step 9.5's bounds asks or goes K3, and plan-guardian
weighs each move's audit entry like a K1 (it met no human). **No deferred sync,
ever** — do not write the code now and reconcile the artifact later.
Plan-before-code holds: code proceeds only after the artifact is corrected.

**Every correction is audited and pq-gated**, and plan-guardian back-checks at
its next pass whether a correction **rewrote intent to match the code** rather
than correcting a description — the failure mode this taxonomy is most exposed
to, since K1 is the cheap rung and everything is tempting to call K1.

If code was already written against the old plan and the plan change makes it
incorrect, revert to the last clean commit. It is faster to revert and rebuild
correctly than to patch code written against a wrong plan.

Every plan update gets a decisions.md entry.

## Session management during implementation

- Chained runs: one task per `task-implementer` dispatch, and the loop does
  not pause between tasks (see *One task per implementer dispatch*). A
  direct, isolated `/implement` call is one task; the
  human `/clear`s after it. A stop the human asks for between chained tasks
  lands at L8, after Step 10 has finished, its squash included.
- Delegate exploration to subagents — do not load files you don't need.
- If you are uncertain about the current state, read the relevant `.ndf/`
  artifacts (active feature folder, project-level docs, archive on the rare
  occasion you need history) — not the conversation history.
- Context usage is human-monitored via the statusline; the human says when
  to /clear. Never self-stop on a guessed threshold.

## Recovering from an interrupted session

If a session was interrupted (crash, timeout, end of day):
1. Check `git log` — find the last clean commit.
2. Check `git status` — is there uncommitted work? If so, assess whether
   it is complete enough to commit or should be discarded.
3. Read the task file — identify which task was in progress.
4. If the task was committed but reviews were not run: run the appropriate
   review agents on the committed code, then Step 9.7, before moving to the
   next task. If the reviews ran but the task did not close, run Step 9.7 —
   except when the task's last commit is a `[fix] full verification:` commit
   whose sha has no `full-verification fix <sha>:` line in the task's
   reviewer-set log: resume Step 9.7's fix round at its review (item 3); the
   round is spent, so a failure after it halts.
5. If the task was partially implemented: decide whether to finish it from
   the current state or revert and restart the task cleanly.
6. Continue with /implement as normal.

## Hotfix protocol

The full lifecycle is non-negotiable for normal work. This protocol exists only
for genuine production emergencies — not for skipping planning because it feels
slow. If the issue is not production-impacting, use the normal S-size collapse
path — it takes under 5 minutes.

**When this is allowed — and only then:**
- A production-impacting bug is confirmed (not suspected, not "it would be nice
  to fix").
- The fix is scoped to the root cause — no "while I'm here" additions.
- The developer explicitly declares hotfix mode by creating a decisions.md entry
  BEFORE starting the fix, stating: what's broken, why this qualifies as a
  hotfix, and the expected fix scope.

**Abbreviated path:**
- Skip /planning. Create a hotfix folder at `.ndf/active/hotfix-<slug>/` (folder
  slug = branch slug; NOT date-stamped) with a single `tasks.md` containing one
  task entry (one-line summary, Files affected, Acceptance criteria, Test plan). A single-file
  hotfix folder is acceptable — `spec.md` and `design.md` are NOT required for
  hotfix work. The plan-check hook (`.claude/hooks/plan-check.sh`) matches this
  exact folder shape.
- Follow /implement's red-green-refactor cycle and verification rules — these
  are NOT optional under time pressure. The hotfix task passes through
  Step 9.7 like any task; that is its full verification before the merge.
- Run test-quality-gate and security-reviewer (if touching auth/data). Skip
  simplicity-challenger and plan-guardian.
- Commit format: `[hotfix] <description>` (not `[<slug>][task-N]`).
- Branch: `hotfix/<slug>` — merge to main after verification.

**Mandatory retroactive planning — 24-hour deadline:**
Within 24 hours of the hotfix shipping, complete the full planning documentation:
- Update the decisions.md entry in the hotfix folder
  (`.ndf/active/hotfix-<slug>/decisions.md`) with root cause analysis,
  what was changed, why.
- Write a retrospective spec (impact analysis of what the fix touched) in the
  hotfix folder's `spec.md`.
- Bring the system description to the shipped state for this fix — a hotfix
  reaches no feature close, so this is where its description edit happens.
  On a branch cut from the hotfix commit — merged into main with the
  retroactive planning artifacts — run
  `sh .claude/ndf/architecture-check.sh --due --base <the commit the hotfix
  branched from>`, bring each file it prints to the shipped state from the
  code, then run the check with the same base until it reports no FAIL. If
  the FAIL is the map's 200-line limit, discard the description edit
  (`git restore` the files it changed), say so in the retrospective spec, and
  name `/planning write the system description from the code` as the
  follow-up.
- If the fix affects an in-progress feature, update those artifacts under
  `.ndf/active/<slug>/`.
- **If Setup was incomplete at hotfix entry** (the precondition was bypassed by the hotfix carve-out): run `/planning` and walk the missing Setup Steps. Without this, the next non-hotfix /implement invocation will halt at the Setup precondition and the team will be locked out of feature work until Setup is established.

If the 24-hour deadline passes without retroactive documentation, the hotfix
owner must complete the documentation before starting their next /implement
task — it is a hard blocker, not deferrable debt. No new *feature* /planning
invocation may begin while hotfix retroactive documentation is pending — but
the Setup-recovery /planning call (the Setup-recovery bullet above)
is *part of* the retroactive documentation, not a new feature invocation;
run it as needed to complete the retroactive list. Using the hotfix protocol to avoid planning is
a process violation, not a pragmatic choice.
