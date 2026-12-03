---
name: planning
description: >
  MUST BE USED before any implementation work — no exceptions except the
  hotfix protocol and /fast-lane. Covers the full pre-implementation lifecycle: setup
  (project setup, one-time at first invocation), clarify, spec, research, design, and task breakdown.
---

This command is mandatory before any implementation work begins. There is no
ad-hoc planning path — all planning goes through /planning. If the user asks
for implementation work and no approved plan exists, run /planning first.
Do not start coding and retroactively plan.

**Parallel planning.** If another feature is currently implementing, this /planning
invocation can run in parallel in a separate session. Read the implementing
feature's branch for context (see METHODOLOGY's "Working with features" section). The pre-Tasks
checkpoint in Stage 5 is the safety gate — it verifies your assumptions still
hold before finalizing tasks.

**Any permission mode works for `/planning`.** Auto Mode does not skip the human here. The harness surfaces every Question and Decision-request the stages raise regardless of permission mode, and it is the interactive stage gates, the planning-quality gates, and the blocking Stage 5 final review — not the permission mode — that keep the human in the loop. Auto Mode's only effect is to auto-approve routine tool calls, which removes per-write permission prompts; it never compresses a stage gate or the final review. So pace the stages normally whatever mode the human is in — or, on a clear goal the human confirms, run them through (the Stage 1 pacing fork). Do not treat Auto Mode as licence to batch the stages' questions: the pacing discipline in this file applies in every mode.

Work through the stages in order — skip a stage only if the artifact already
exists and has been approved.

**Scale-adaptive.** The stages below always apply, but their **artifact depth**
scales with work size. For S-size work (under 10 min AND 1-2 files — see Document formats below for the canonical sizing rule): Clarify is one
exchange, Specify is a 3-line delta (Problem, Requirement, Success criterion),
Design is one sentence in the spec ("Approach: direct implementation of X") plus a one-line `Description:` naming the system-description pages it changes, or "None — <reason>",
Research is collapsed into Design, Tasks is one entry. The stages still happen — they just collapse to their minimum for small work. Never skip stages; collapse them.

Size scales *depth*; it does not scale *scrutiny*. **Effort scales with risk, not size** — a small task that touches an authentication path or moves an interface gets the same review as a large one, and a large task that trips nothing gets no more than a small one. Reviewer dispatch keys on facts about the diff and the task's declared profile, never on how big the task is (see the trigger table in `/implement` Step 8.1).

**Methodology awareness.** Per CLAUDE.md, if you notice planning-stage friction (a stage that doesn't fit, a format that fights you, a gate that feels like ceremony) that clears its bar — a framework change could have prevented or eased it, and it would hit other projects too — run `/field-note` and post the ▸ Notify — file it then. Planning-stage friction that fails the bar, or unsure → one ▸ Notify line (once per observation per session), no note.

**Planning-quality gate.** After any write to `.ndf/project/`, `.ndf/active/<slug>/` (including its `amendments/a<NN>-<slug>/` and `phase-<phase-slug>/` subfolders for phased features, or legacy `phase-M-<phase-slug>/` for features whose phases were created under v4.0–v4.5.0), `CLAUDE.project.md`, `.ndf/project/conventions.md`, or `.ndf/project/testing.md` — whether creating
a new artifact or revising an existing one — immediately invoke the
planning-quality agent before continuing the conversation or presenting
anything for human review; when the write also goes to other reviewers, that
invocation is their fan-out (*One fan-out per correction*, below). No "this
was just a small change." A correction
that touches several places counts as one write: finish it — its sweep included
(*Sweep every carrier* below) — and then invoke the agent once. The single
exception is a write that touches only the parked-findings section — see
*Parked findings* below.
The agent reads all planning artifacts plus the foundation documents (CLAUDE.project.md, conventions.md, testing.md) and checks for cross-artifact
consistency, intra-document consistency after surgical edits, completeness,
and drift. If it returns DECISION-CONFLICT, surface it to the human. This
rule applies in every stage.

**While a reviewer is running, edit nothing.** While planning-quality — or any
other reviewer you dispatched — is still running, edit nothing and commit
nothing. A reviewer reads the files for itself; a verdict on text you have
since changed tells you nothing.

**One fan-out per correction.** When a write also goes to other reviewers —
Stage 4's design reviewers, the delta reviewers a Mode 4 correction draws (the
K3 design review and the security screen), or `/implement`'s design-shaped
K2 — planning-quality goes out in that same message, as one fan-out. When all
of it has returned, ask any Ask the reviewers' rules at that site call for;
then one fix pass answers every finding that is to be acted on —
planning-quality's by the ladder below, the other reviewers' by their own rule
and the owner's answers — with its sweep. The re-check is one fan-out too:
planning-quality, plus each reviewer whose finding the fix pass changed text
to answer, run on the fix and sent that finding verbatim and, where the owner
ruled on it, the ruling as settled. A re-checked reviewer other than
planning-quality that still flags above LOW is not re-checked again: its
finding goes to the human with the site's ask, as Step 9's re-flag does in
`/implement`. planning-quality's findings on the re-check follow the ladder
below. A reviewer whose findings
the fix pass left as they were — a PASS, a LOW that is listed rather than
fixed, a finding the owner chose to keep — is not re-run: a fix round is not a
second review round. The exception is a reviewer whose sign-off the fix pass
changed beyond answering a finding; it goes in the re-check too. A later
re-gate on planning-quality's own CRITICAL or HIGH is planning-quality alone,
under the same exception.

**On CONCERNS, the severity decides — the agent's ladder is binding here.**
The dispatch above does not depend on severity; the *response* does.

- **CRITICAL or HIGH** — blocks. Resolve before continuing. The gate has no
  round limit: fix, sweep and re-gate until none remains. The only bounds are
  the two `/implement` states, at its Step 9 re-run and its Step 10 close-out.
- **MEDIUM** — does not block. Park it and proceed — unless the very passage a
  blocking fix is rewriting carries it (the paragraph, list item or table row,
  not the file or the section around it), or, in a pass that is resolving a
  blocking finding, it names a place that pass's correction missed; then fix it
  in this pass. A parked MEDIUM about a task is dealt with — fixed, or named to
  the human — before that task is built; see *Parked findings*.
- **LOW** — park it and proceed. Never fix a LOW in its own pass.

Parking is not deferral-by-neglect: the parked list is swept at feature
close, and at every amendment ship, and a parked MEDIUM about a task is read
when that task opens. Blocking on a MEDIUM costs a fix round on text nobody is blocked by, and
that round's own edits supply the next round's findings — which is why the
ladder is binding rather than advisory.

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

**What "PASS" means at every gate below.** Where a stage or step in this file
says to proceed after a planning-quality PASS, a **CONCERNS whose highest
severity is MEDIUM** satisfies it too, once the findings are parked. Only
CRITICAL, HIGH, and DECISION-CONFLICT hold a gate shut.

**Parked findings.** Park to a `## Parked findings (planning-quality)` section
at the **bottom** of the feature-level `.ndf/active/<slug>/open-questions.md`
(create it on first use), one line each:

```
- [YYYY-MM-DD] <MEDIUM|LOW> — <the finding, one line> (<artifact it names>)
```

When any place the finding names is a task's entry, the line names that task
by the task list's path as written plus the task number — for example
`(.ndf/active/<slug>/phase-<phase-slug>/tasks.md, Task 3)` — and every such
task if there are several, alongside the finding's other places. The line is
then found when that task opens, and never confused with a task 3 in another
task list. A line parked before the task list exists names no task; Stage 5
adds each task whose entry restates what the line is about (*Carry parked
lines into the tasks that restate them*, Stage 5).

Both severities park here and both are written with their tag, so the
sweep can tell them apart. Never re-grade a finding to make it fit somewhere else.

**Exception — a finding tagged `(surface — do not park)`.** `planning-quality`'s
Stage-4 cross-impact warnings (CROSS-FEATURE-TOUCH, CROSS-PHASE-TOUCH,
UNFILLED-PHASE) describe a sibling feature or phase rather than this one. Carry
them into the Stage-4 artifact summary, where the human reads them while the
sibling's planning window is still open. Do not write them to the parked list —
there they would wait for a close that answers the wrong feature. If one of the
three is ever returned outside a Stage-4 planning run — `/implement` can dispatch
`planning-quality` on a design-artifact delta — the same rule holds with the
destination adapted: it goes into whatever artifact summary that run posts, and
still not the parked list.

**A parked MEDIUM about a task is dealt with before that task is built.**
`/implement` reads the MEDIUM lines naming a task once, as it opens that task
(its Step 1): it fixes what it can fix without a decision and names the rest to
the human, without stopping. A LOW naming a task stays parked for the sweep,
like any other LOW.

These are not `[OPEN]` entries: no Author line, no `[affects:]` tag, no body.
`planning-quality` scopes **every** one of its checks out of this section — it is
that agent's own parked output, not an authored record — so a parked line never
becomes the next round's finding. **Before adding, read the section: if the
finding is already parked, do not duplicate it.**
`/implement` sweeps the section at its Step 12g — at feature close, and at every
amendment ship. Phased and
amendment features park to the same feature-level file — there is no per-phase
or per-amendment parked list, exactly as there is no per-phase
`open-questions.md`.

**A write that touches only this section does not fire the gate** — adding a
parked line, or changing or removing one. `planning-quality` scopes the section
out of every check, so a run fired by such a write would have nothing to review.
A write that touches anything else in `open-questions.md` fires the gate as
usual.

**Two scopes have nowhere to park, and both resolve inline instead.** Parking is
only safe where a sweep follows it; where none does, restraint would be a
*removal* rather than a deferral.

- **Setup (Steps 1–5).** No feature folder exists yet. Resolve **CRITICAL, HIGH
  and MEDIUM** before the Step's commit, and note LOW in the Step's artifact
  summary. The cost is bounded — Setup runs once per project — and these are the
  project-lifetime foundation documents every later feature is judged against.
- **Hotfix runs.** A hotfix folder (`.ndf/active/hotfix-<slug>/`) carries no
  `open-questions.md` and never reaches a Step-12 feature close. Resolve MEDIUM
  and LOW inline before the hotfix's commit.

**Commit checkpoints.** Planning artifacts get committed at every successful stage or Setup step — same posture as `/implement`'s per-task commit discipline, applied to planning. For Setup, each Step's commit fires after the user confirms the drafted artifact. For Stages 2, 3 (whenever this Research run wrote anything), 4, and 5: after planning-quality PASS for the stage and before human review or stage transition, commit the stage's writes:

- `[plan][foundation] project` after Step 1 — scope: `.ndf/project/project.md`
- `[plan][foundation] project-md` after Step 2 — scope: `CLAUDE.project.md`
- `[plan][foundation] conventions` after Step 3 — scope: `.ndf/project/conventions.md`
- `[plan][foundation] testing` after Step 4 — scope: `.ndf/project/testing.md`
- `[plan][foundation] architecture` after Step 5 — scope: `.ndf/project/architecture.md`, plus `.claude/hooks/hooks.config.sh` when Step 5 recorded the source roots
- `[plan][specify] <slug>` after Stage 2 PASS — scope: `.ndf/active/<slug>/ docs/references/`, plus `.claude/hooks/hooks.config.sh` when a description build recorded the source roots (for amendments: `.ndf/active/<slug>/amendments/a<NN>-<slug>/ docs/references/` and the commit subject becomes `[plan][specify] <slug>/amendment-<NN>`)
- `[plan][research] <slug>` after Stage 3 whenever this Research run wrote the spec's `## Research findings`, or the feature-level `decisions.md` or `open-questions.md` — the subject is exactly this prefix, with any description in the commit body — scope: `.ndf/active/<slug>/ docs/references/` (amendment variant: `[plan][research] <slug>/amendment-<NN>` with scope `.ndf/active/<slug>/amendments/a<NN>-<slug>/ docs/references/`)
- `[plan][design] <slug>` after Stage 4 reviewer PASS — scope: `.ndf/active/<slug>/ docs/references/` (amendment variant: `[plan][design] <slug>/amendment-<NN>` with scope `.ndf/active/<slug>/amendments/a<NN>-<slug>/ docs/references/`)
- `[plan][tasks] <slug>` after Stage 5 PASS — scope: `.ndf/active/<slug>/ docs/references/`, plus `.ndf/project/roadmap.md` when Stage 5 relabelled it (amendment variant: `[plan][tasks] <slug>/amendment-<NN>` with scope `.ndf/active/<slug>/amendments/a<NN>-<slug>/ docs/references/`)

When a stage or a Mode 4 correction parked a finding or changed a parked line, its commit also stages the feature-level `.ndf/active/<slug>/open-questions.md` — on an amendment or a per-phase stage too, whose parked list lives outside their folder. Likewise, when Research wrote the feature-level `.ndf/active/<slug>/decisions.md` or `.ndf/active/<slug>/open-questions.md`, the `[plan][research]` commit stages that file on an amendment or a per-phase stage too. And when a stage or a correction superseded or resolved an entry (*Move on supersession*), its commit stages every record file that move wrote, the file the entry left included.

The Setup-step commit prefixes (`[plan][foundation] <step-name>`) are stable — they apply unchanged regardless of where the foundation docs sit under `.ndf/project/`. Decisions and open questions surfaced during a feature's Stages 4 or 5 land in the feature-level `.ndf/active/<slug>/decisions.md` and `.ndf/active/<slug>/open-questions.md`. A stage that also writes under `.ndf/project/` — the system map at Stage 4 on a project with no code yet, `conventions.md`, or a cross-feature open question in `project.md` (*Decisions that bind beyond this feature*, Stage 4) — adds that path to the stage's `git add`.

**The `<slug>` token in feature-stage commit prefixes** resolves to the feature folder name on disk — bare slug for new v4.5.0+ features (e.g., `[plan][specify] billing`), the legacy `<NNN>-<slug>` form for v4.0–v4.4 features (e.g., `[plan][specify] 004-billing`). The framework reads the folder name from the current branch's second segment, matching `/implement`'s `$FEAT` extraction rule and preserving each feature's existing commit-prefix shape across its lifetime.

Use `git add` with the explicit scope per step or stage — never `git add .`. **Stage and commit as two separate Bash calls** — `git add <scope>` in one call, `git commit` in the next. Never chain them into one command (`git add … && git commit …`), and never let the commit stage its own content (`git commit -a`, or a pathspec after the message). A commit command that stages its own content runs the project's commit script even when everything in it is planning output. The commit is mechanical; no human prompt. Revisions surfaced during human review produce additional commits at the same prefix when planning-quality re-PASSes (or, for Setup steps, when the user requests another edit pass); multiple commits per stage on the revise path is correct. **One commit per stage, regardless of artifact size.** Never batch multiple stage prefixes into a single commit (e.g., do not write one commit whose message body stacks `[plan][specify]` / `[plan][design]` / `[plan][tasks]` as separate subject lines). The per-stage cadence holds even when amendment artifacts are short (15–25 lines each is typical) — short artifacts are NOT a reason to collapse stages into one commit. If `git commit` fails, surface via the decision-request format (per `.claude/ndf/ask-formats.md`) — never silently skip. For failure shapes related to the pre-commit hook's `pre-commit-tests.sh` script (unconfigured placeholder, empty-test-suite exit codes, merge conflicts, signing failures, etc.), surface the literal error and ask the user how to proceed; the pre-commit-hook configuration check at Setup entry handles the placeholder case proactively.

**Cross-setup coherence fix-up.** When planning-quality's CONCERNS span two foundation documents and require edits in both (e.g., Key rules in `CLAUDE.project.md` contradict conventions in `.ndf/project/conventions.md`), do NOT stage them under one of the single-file setup-step prefixes. Use a dedicated coherence-fix commit: `[plan][foundation] coherence-fix` with scope `git add <list of touched foundation paths>`. This rule overrides the single-file scope on the revise path only.

**Entry checkpoint.** Fires exactly once per `/planning` invocation, conditional on whether Setup walks. If Setup will run any Step this invocation, the checkpoint fires at Setup entry — after the hotfix-branch guard and multi-developer sister-branch coordination check resolve, before Setup Step 1 begins. If Setup is a silent no-op (every Step's artifact already established), the checkpoint defers to Stage 1 (Clarify) entry — see the *Entry checkpoint (Stage 1 re-fire)* paragraph in Stage 1. Either way, the check itself is the same: if `.ndf/`, `docs/references/`, or `CLAUDE.project.md` already contains uncommitted changes, commit them as `[plan] checkpoint at entry — <slug>` (scopes to those paths only — leaves the rest of the working tree untouched). If all are clean, skip silently. The Setup entry sequence is: Hotfix-branch guard → Multi-developer sister-branch coordination → Pre-commit-hook configuration check → System map limit check → (if Setup walks) Entry checkpoint → Setup Steps 1-5. If Setup is a silent no-op, the sequence ends after the system map limit check and Stage 1 takes over with its deferred Entry checkpoint.

**Artifact summary in chat.** After writing or substantially editing a planning artifact (`.ndf/project/project.md`, `.ndf/project/roadmap.md`, `.ndf/project/architecture.md` (the system map), `.ndf/active/<slug>/feature.md`, `.ndf/active/<slug>/spec.md`, `.ndf/active/<slug>/design.md`, `.ndf/active/<slug>/cross-phase.md`, `.ndf/active/<slug>/tasks.md`, `.ndf/active/<slug>/decisions.md`, `.ndf/active/<slug>/open-questions.md`, `.ndf/active/<slug>/current-state.md` (these three are feature-level only — there is no per-phase or per-amendment copy), or the spec / design / tasks artifacts under `amendments/a<NN>-<slug>/` or under `phase-<phase-slug>/` for phased features — legacy `phase-M-<phase-slug>/` for features whose phases were created under v4.0–v4.5.0) and after the planning-quality gate passes, post a summary in chat as the human's entry point.

1. **Re-read the artifact file you just wrote/edited.** Summarize from what's actually persisted, not from memory of what you intended.
2. **Cover:** what the artifact is, what changed in this edit, key concepts or decisions captured, what to verify if the human wants to dig deeper.
3. **Length adapts to content.** Short artifacts → short summaries; complex artifacts → more. Don't pad. Soft cap: ~300 words / ~10 bullets.
4. **Scope per stage, not per file.** A stage that writes multiple files (e.g., Stage 5 writing tasks.md with multiple task entries) → one summary covers the stage.
5. **Stage 5 final summary — Planning retrospective + closing announcement, in that order.** The Stage 5 final summary is followed by the *Planning retrospective* check (a brief friction-capture check per the *Planning retrospective* section near the end of this file). After the retrospective resolves (with a `/field-note` invocation, a one-line "not filed as a field note", or nothing to capture — proceed silently), end with the closing announcement, in the session-ending shape (`.claude/ndf/ask-formats.md`) — the three blocks, then the closing line:

   > **What I need from you:** your go-ahead on the plan — reply with any change you want, or say go.
   >
   > **What happens next:** I stop here. On your go-ahead, `/implement` picks up task 1 in a fresh session and stops only if it needs you. If you want changes first, say so and I revise the plan here before closing.
   >
   > **Handoff:**
   > - Feature: `<slug>`
   > - Branch / worktree: `<branch>` — `<path, if a worktree>`
   > - Next: `/implement`
   >
   > **Tasks are ready for /implement.** `/planning` is closing now.

   **The first block is a go-ahead request, not a courtesy — and this turn *is* the Stage 5 final review.** That review is blocking in both the interactive and run-through paths (see *Stage 5*); this closing turn is where its approval is asked for, not a second ask after it. It is therefore a **? Ask** with no options — a go-ahead question, carried in the session-ending three blocks rather than the two-line Question template — and its printed text governs. It ends the turn and waits. It carries no `Decision needed.` marker, because it is not a Decision-request and must not be dressed as one; and the cold read does not fire on it, because that trigger is positive-listed to Approve and Decision-request. Writing "nothing needed" here would tell the human to stand down at the one gate that waits for them.

   **On a phased feature's feature-level close, substitute the phased variant** — there is no `tasks.md` and `/implement` is not next:

   > **What I need from you:** your go-ahead on the phase breakdown — reply with any change, or say go.
   >
   > **What happens next:** I stop here. The `phases:` array in `meta.yml` now lists the phases; if you want changes first, say so and I revise it here before closing. On your go-ahead you plan and build the phases one at a time, in the order listed below: `/planning` for the first phase (naming it — that run creates its folder), then `/implement` for it, then the next phase's `/planning`, and so on — each phase's planning reads the shipped phases before it.
   >
   > **Handoff:**
   > - Feature: `<slug>`
   > - Branch / worktree: `<branch>` — `<path, if a worktree>`
   > - Phases: `<phase-slug>`, `<phase-slug>`, … (in order)
   > - Next: `/planning phase-<first-phase-slug>`
   >
   > **The phase breakdown is ready.** `/planning` is closing now.

   A **per-phase** close uses the flat block above, with the phase slug added to the handoff and `Next: /implement`.

   Fill every placeholder before sending — an unresolved `<slug>` is the defect this block exists to prevent. This is the handover the developer starts their next session from, so it carries the strings rather than assuming they have them. The order matters: the retrospective fires while `/planning` is still active so the friction observation stays in scope; the closing announcement fires last, so that when the user reads its closing line `/planning` has finished its work. What follows the reply is one of three things: a go-ahead, after which the next act is a fresh `/implement` session; a change request, after which the plan is revised here — a name the revision brings in is looked up first (*Names that join later are looked up before their review*, Stage 2) — and this closing turn re-fires; or a later re-invocation of `/planning`. That line holds on the go-ahead branch, which is the one the block is addressed to.

The artifact stays the source of truth; the summary is the entry point.

## Document formats

Five document templates produced during /planning. The per-feature documents (feature.md, spec, design, tasks) live inside the feature folder at `.ndf/active/<slug>/` (or `.ndf/active/<slug>/amendments/a<NN>-<slug>/` for amendments); the fifth (roadmap.md) lives at `.ndf/project/roadmap.md` as the cross-feature forward look. The feature.md captures the feature's identity and exit criteria; spec / design / tasks capture the feature's *what / how / work*. The system map and page formats come after the Task format.

**Two authoring rules bind every `.ndf/` record** — the templates below, plus decisions, open questions, and current-state, and the same rules apply when `/implement` writes at close-out.

**Cite durable handles, never `<path>:<line>` and never the sha of one of this feature's own commits.** Reference code, documents, and tests by symbol name, heading, or verbatim test title. A line number stops being true the next time anyone edits the file it points into, and the correction it then needs costs a round that says nothing about the work. Reference one of this feature's commits by its task handle — `[<slug>][task-N]`, or `[<slug>/<phase-slug>][task-N]` inside a phased feature (legacy `[<slug>/phase-M][task-N]`), whose phases each number their tasks from 1. **On an amendment, write the amendment in front — `a02 [<slug>][task-1]`, never the bare prefix:** an amendment's commits share the parent feature's prefix, so the bare form also names the parent's and every other amendment's task. Add `[fix]` or `[meta]` only where those commits stay separate (per-task squashing off). Cite a commit that belongs to no task, a hotfix commit included, by its subject line. A rewritten history drops a cited sha from the branch: per-task squashing does it at task close, and a squash or rebase on the way to the shared branch does it again. Records already on disk keep their citations — there is no sweep, and `planning-quality` raises a new line citation only at LOW.

**Claim a mechanism only where you measured it.** A sentence asserting *why* or *how* something behaves — a cause, a performance property, a failure mode, a "because X does Y" — names the measurement that established it this session: the test that ran, the probe, the diff read. With no measurement, write the intent ("we want X"), the instruction ("do X"), or a pointer to where the answer lives; all three stay true, and an unmeasured mechanism claim does not. The bar is at authoring time because nothing downstream can restore evidence that was never gathered. The same bar binds a claim that something is **checked or tracked elsewhere**. A claim that it is checked — "rides the manual check", "verified at task 5" — names what runs or ran the check: a test in the suite; an acceptance criterion or `Verification:` line on a task that ran it or will; or the close-level `**Verification:**` annotation, when the item is one of the success criteria it verifies. A claim that it is tracked names the `[OPEN]` entry; an `[OPEN]` entry records a gap and is never coverage. Where nothing holds it, add the carrier to a task still to run (a test only through a task), or write the gap as an `[OPEN]` entry; a coverage claim with no carrier reads as coverage to everyone after you.

### feature.md format (`.ndf/active/<slug>/feature.md`)

`feature.md` is the per-feature identity card. One file per feature folder, created when the feature is opened (Stage 1 Clarify) and updated as the feature progresses. It captures what the feature is, what it depends on, and what "done" looks like — scoped to one feature instead of bundled in a project-wide roadmap.

```markdown
# Feature <slug>: <one-line title>

**Status:** NOT STARTED | IN PROGRESS | COMPLETE | AMENDING | DISCARDED
**Slug:** <kebab-case slug; matches the feature folder name>
**Owner:** <git config user.name of the feature owner; update at every handoff>
**Migrated from:** <prior phase identifier if applicable; otherwise omit>
**Depends on:** <prior feature slug with surface-stable status | none>

**What this feature is:** <one sentence describing the meaningful, independently-testable capability this feature ships>

**Entry criteria:**
- <concrete precondition that must hold before this feature starts>

**Exit criteria:**
- <concrete, measurable criterion — passes when the feature is done>
- <each criterion testable without reference to another in-progress feature>

**Out of scope:**
- <what this feature deliberately doesn't deliver, even though it could>
```

Sizing rule: a feature is well-sized if its exit criteria don't reference another in-progress feature's work. If they do, split into siblings (per the Stage 5 phasing decision tree).

### Roadmap entry format (`.ndf/project/roadmap.md`)

`roadmap.md` is the cross-feature forward look — the features planned but not yet opened, in intended delivery order. One file for the whole project. It holds no in-flight or shipped list: those are read from the feature folders (below), so opening, shipping, or discarding a feature never writes this file. Write it only when the human changes the forward look — adding, reordering, or dropping a planned feature.

```markdown
# Roadmap

## Upcoming

- **<slug>** — <one-line title> (planned; not yet opened)
```

**Feature status is read from the feature folders, not from this file:**
- **Opened, not yet shipped:** each folder under `.ndf/active/` on the branch you are on. Its `meta.yml` `status` says where it stands (`not-started`, `in-progress`, `amending`, or `complete` for one closed out but not yet archived); `owner` names the owner — on a phased feature, each phase's `owner` in `phases:` names who works it. A `hotfix-<slug>` folder is a hotfix awaiting its retroactive planning.
- **Shipped:** each folder under `.ndf/archive/` on a shared branch; its `feature-<slug>-complete` tag is placed when it is merged. On the feature's own branch, an archived folder with no tag is closed but not merged yet (see *Closed but not merged — resume* under Stage 1).
- **Features still on their own branches** are not in your checkout: list them with `git branch -r --list 'origin/feature/*'`. A folder reaches a shared branch only when it is merged there.

`roadmap.md` may not exist — it is created the first time the human sets a forward look. An `## Upcoming` entry whose slug already has a folder under `.ndf/active/` or `.ndf/archive/` has been opened; it is not future work. Leave it, and drop it the next time the human changes the forward look.

**Older roadmaps.** If `roadmap.md` still carries a `## Active` or `## Shipped` heading, those sections are no longer maintained. Stage 5 renames them in place — exactly `## Frozen: former Active list (live: .ndf/active/)` and `## Frozen: former Shipped list (live: .ndf/archive/)` — and leaves their rows as they are. Use the exact text: two features renaming at once then make the same change, which merges without a conflict.

### Spec format (`.ndf/active/<slug>/spec.md`)

Created or refined in Stage 2 (Specify); Stage 3 (Research) adds its `## Research findings`. Captures the *what* and the *why* — never the *how*. For amendments, the spec lives at `.ndf/active/<slug>/amendments/a<NN>-<slug>/spec.md` and records the delta relative to the feature's main spec.md.

For phased features (per-phase folder model — see Stage 5), the feature-level umbrella is `.ndf/active/<slug>/cross-phase.md` (not `spec.md` / `design.md`) — see *Cross-phase format* below. The cross-phase contract (whole-feature scope, acceptance criteria, success criteria, out of scope, assumptions, the feature-level research findings, and the `### Changes since v1.0` changelog) lives in `cross-phase.md`'s `## Spec` section; per-phase scope and acceptance criteria live in each phase's own `.ndf/active/<slug>/phase-<phase-slug>/spec.md` (legacy: `.ndf/active/<slug>/phase-M-<phase-slug>/spec.md` for features whose phases were created under v4.0–v4.5.0), produced by per-phase `/planning` sub-invocations (see *Per-phase planning sub-flow* below).

```markdown
# Spec: <feature-slug>
<!-- For amendments: `# Spec: <feature-slug> — amendment a<NN>: <amendment-slug>` -->

## Problem
<one-paragraph description of what the user/system can't do today and the consequence of that gap>

## Requirements (P1)
<numbered list of must-have requirements; each one testable, no ambiguity>
1. <requirement>
2. <requirement>

## Requirements (P2 — nice-to-have)
<optional; same shape as P1; explicitly out of scope for this feature if listed>

## Out of scope
<bulleted list of things explicitly NOT being built in this feature, even if they came up during Clarify>

## Success criteria
<bulleted list of measurable / observable signals that the requirements are met; one per requirement minimum>

**Verification:** <end-to-end method> — <reference>

## Open questions (linked from open-questions.md)
<reference to specific entries; the spec doesn't restate them. Open questions live at the feature level — link to `.ndf/active/<slug>/open-questions.md`. Cross-feature open questions (the rare case that genuinely spans features) live in `.ndf/project/project.md`'s `## Open questions (cross-feature)` section (*Decisions that bind beyond this feature*, Stage 4).>

## Assumptions (M+ only)
<load-bearing assumptions surfaced during Clarify — what would change the approach if proven wrong; populated per Stage 1's load-bearing-assumptions step>

## Research findings (when Research ran)
<written only by Stage 3 (Research) — Stage 2 leaves this heading out. What Research measured, observed, read or was told that Design will rely on, one bullet each, with its source: a measured value and how it was measured, a probe's observed output, a reading of installed source (package, version, symbol), an owner's answer to a question, a subagent's factual conclusion and what it examined. Approach comparisons and recommendations go to the design's Approach options, not here. `None — <what was checked>` when Research found nothing Design relies on; absent when Research collapsed.>

## Impact analysis (brownfield only)
<existing files/modules affected and why; existing tests covering the affected code; documentation/configuration references; gaps in existing coverage that the task list will need to fill before modifying behaviour; `Names searched:` and the feature's decisions and open questions that name them, each by file and heading with what this plan does with it — or `None` (Stage 2, *Look up the feature's records for the same names*)>

## Brownfield notes (only when modifying an existing system)
<bulleted list of existing patterns / interfaces / constraints the new work must respect, beyond the impact analysis>

## Changes since v1.0
<populated only after the first amendment ships (tier-1 changelog-append). One bullet per amendment, factual 1-3 sentence summary. The main spec body above this section stays literally untouched after the original feature ships.>
```

S-sized work collapses to a 3-line delta: `Problem`, `Requirement`, `Success criterion`. Mark uncertain assumptions with `[NEEDS CLARIFICATION]` — max 3; more than 3 means the spec is under-specified and Clarify must continue.

The `**Verification:**` line beneath `## Success criteria` is the **close-altitude carrier** — it declares ONE end-to-end method (from the verification-method menu) plus its ground-truth reference for verifying the *assembled* unit's success criteria, **only** when there's a ground truth the per-task checks don't already cover. It is **linear**: exactly one declared method per unit, no fan-out. `**Verification:** none — <reason>` is valid. **Absent → the phase/feature closes exactly as today.** This block-level carrier is distinct from the per-AC `Verification:` sub-bullet in the Task format (that one is per-criterion, on individual acceptance criteria; this one is per-unit, on the Success-criteria block as a whole). The same `**Verification:**` line applies identically wherever this Spec format is used by reference — the flat-feature `spec.md`, each per-phase `spec.md`, and the demoted `### Success criteria` inside `cross-phase.md`'s `## Spec`.

### Design format (`.ndf/active/<slug>/design.md`)

Created or refined in Stage 4 (Design). Captures the *how*. For amendments, the design lives at `.ndf/active/<slug>/amendments/a<NN>-<slug>/design.md`.

For phased features (per-phase folder model — see Stage 5), the feature-level umbrella is `.ndf/active/<slug>/cross-phase.md` (not `spec.md` / `design.md`) — see *Cross-phase format* below. The cross-phase contract (system architecture, cross-phase module decomposition, shared interfaces and contracts, integration approach, cross-phase data model) lives in `cross-phase.md`'s `## Design` section. Per-phase implementation, contracts, and module-level work live in each phase's own `.ndf/active/<slug>/phase-<phase-slug>/design.md` (legacy: `phase-M-<phase-slug>/design.md` for features whose phases were created under v4.0–v4.5.0), produced by per-phase `/planning` sub-invocations.

```markdown
# Design: <feature-slug>
<!-- For amendments: `# Design: <feature-slug> — amendment a<NN>: <amendment-slug>` -->

## Approach options considered (M+ only)
<2-3 candidate approaches with a one-paragraph trade-off summary each. Include the chosen approach and at least one genuine alternative (not a strawman). For each rejected approach, one sentence explaining why not. S-sized work collapses to "Chose X because Y." — populated per Stage 4's Approach alternatives step>

## Approach
<one-paragraph summary of the chosen approach>

## Module decomposition (M+ required; S collapses to one sentence)
- **Modules:** <new vs. modified — list each>
- **Abstraction layers:** <which layer each module belongs to — domain / service / adapter / API / persistence>
- **Module contracts:** <for each new or substantially-modified module: what it exports, what it depends on>
- **Data flows:** <how data moves between modules>

## Proportionality (every design)
- **Surface area shipped:** <approximate file count / components / line count>
- **Failure mode prevented:** <the specific scenario this design defends against — name the concrete failure case, not "general robustness">
- **Cost-vs-value justification:** <one paragraph (M+) or one sentence (S)>

## Description (every design)
<the system-description pages this feature changes, one line each: `architecture/<name>.md` (or `architecture.md`, the map) — what changes on it; mark a page this feature creates `(new)`. Write "None — <reason>" when the feature changes no part's contracts, invariants or layout. Name any departure from *Which page a file or fact belongs to* here; none named means the default.>

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->
<bulleted list of new or modified components with the contracts they expose>

## Data model
<schemas, message shapes, persistence layout if applicable>

## External-system contracts (only when integrating new external systems)
<doc URL / Context7 query / spec section ref / executed probe result for each external API or system the design depends on>

## Failure modes
<bulleted list of failure modes the design considers + the strategy for each>

## Open questions (linked from open-questions.md)
```

For flat features, the `design.md` template above is the actual file produced. For phased features, the feature-level umbrella is the consolidated `cross-phase.md` — see *Cross-phase format* below. Per-phase design content lives under each phase's folder (`phase-<phase-slug>/design.md`; legacy: `phase-M-<phase-slug>/design.md` for features whose phases were created under v4.0–v4.5.0); see *Per-phase planning sub-flow* and Stage 5's phased-feature outputs below.

### Cross-phase format (`.ndf/active/<slug>/cross-phase.md`)

For phased features only. Created or refined in Stage 5 (Tasks) when option (A) phased is chosen — consolidates the cross-phase Spec and Design content that Stages 2 and 4 produced into a single feature-level umbrella. Flat features do not use this format; they keep `spec.md` + `design.md` + `tasks.md` at feature root as actual artifacts.

The file's opening paragraph describes its purpose for any reader picking it up cold: it holds the cross-phase contract — whole-feature scope, acceptance criteria, shared interfaces, and architectural decisions that govern multiple phases. Per-phase scope and design detail live under each phase's subfolder (`spec.md` and `design.md`); tasks live at the phase's `tasks.md`. There is no feature-level `tasks.md` for phased features.

```markdown
# Cross-phase: <feature-slug>

<opening paragraph as above>

## Spec
<H3 sections from the Spec format above — Problem, Requirements (P1), Requirements (P2), Out of scope, Success criteria, Open questions, Assumptions, Research findings, Impact analysis, Brownfield notes, Changes since v1.0 — preserved in order, demoted from H2 to H3>

## Design
<H3 sections from the Design format above — Approach options considered, Approach, Module decomposition, Proportionality, Description, Components and interfaces, Data model, External-system contracts, Failure modes, Open questions — preserved in order, demoted from H2 to H3>
```

The H3 demotion is the only structural change relative to the flat-feature spec.md / design.md templates above; section content rules carry forward unchanged (S vs M+ collapse rules apply per section). See Stage 5's *Stage 5 outputs when phased (option A)* for the full template that fires when phased is selected.

### Task format (`.ndf/active/<slug>/tasks.md`)

Created in Stage 5 (Tasks). One file per feature for FLAT features; multiple task entries per file. For amendments, the tasks file lives at `.ndf/active/<slug>/amendments/a<NN>-<slug>/tasks.md`.

**Phased features have NO feature-level `tasks.md`.** Tasks live exclusively per-phase at `.ndf/active/<slug>/phase-<phase-slug>/tasks.md` (legacy: `.ndf/active/<slug>/phase-M-<phase-slug>/tasks.md` for features whose phases were created under v4.0–v4.5.0) — one tasks file per phase folder. Each per-phase tasks.md uses the same Task format below; task numbering restarts at 1 within each phase (structural — each phase has its own tasks.md file, so no cross-phase numbering question to resolve). The `[<slug>/<phase-slug>][task-N]` commit prefix (legacy: `[<slug>/phase-M][task-N]`) stays unambiguous because phase-slug + task-N together identify the task across the feature's lifetime. Per-phase tasks.md files are produced by per-phase `/planning` sub-invocations (see *Per-phase planning sub-flow* below), not at the feature-level Stage 5.

```markdown
# Tasks: <feature-slug>
<!-- For amendments: `# Tasks: <feature-slug> — amendment a<NN>: <amendment-slug>` -->

## Backward-traceability tables (M+ only)
**Coverage map: spec P1 requirements → tasks**
| Requirement | Task(s) |
|---|---|
| <P1 #1> | <task IDs> |

**Design-stage verification map: V-fixtures → tasks**
| V-fixture | Task |
|---|---|
| <V-fixture name> | <task IDs> |

**Design-component → tasks (optional, L-only)**
| Component | Task(s) |
|---|---|
| <component> | <task IDs> |

---

## Task N: <one-line summary>

**Status:** NOT STARTED
**Class:** C1 | C2 | C3 (append ` +security` when security review is declared)
**Reviewers (declared):** [tqg][, pg][, sc][, sr]   <!-- a task touching only planning artifacts declares none -->
**Files affected:**
- `<path>` (new | modified | deleted)
- `<path>` (...)

**Acceptance criteria:**
- <criterion the unit test fully captures — no sub-bullet>
- <criterion judged against an external ground truth>
  - Verification: <method> — <reference>
- <criterion that references a ground truth but legitimately needs no separate check>
  - Verification: none — <one-line reason>

**Test plan:**
- <unit / integration / smoke test description, including any external-API mocks with their cite source>

<!-- No Cost: line here. /implement adds one at close-out; Stage 5 never writes it. -->

---

## Task N+1: ...
```

**Per-AC verification carrier.** Add a `Verification:` sub-bullet to any acceptance criterion whose correctness is judged against a ground truth the automated test cannot capture — a visual reference/mockup, a live system's behaviour, or an external contract. The sub-bullet names one method from the menu plus the concrete ground-truth reference: `Verification: <method> — <reference>`. A criterion that states a value about that reference (a colour, a size, a wording) follows Stage 4's *Verification ground truth* rule for such values. The method is one of `automated test`, `state assertion`, `golden-output diff`, `rendered-output check`, `real-system exercise`, `human judgement`. An AC the unit test fully captures gets **no** sub-bullet — the test is the method. `Verification: none — <one-line reason>` is a valid first-class answer for an AC that references a ground truth but legitimately needs no separate check (e.g. the mockup was superseded, see the relevant `decisions.md` entry). Leave the `**Test plan:**` field as-is — it is a separate, always-present field; `Verification:` is the optional per-AC carrier, not a rename of it. One carrier value is never authored here: `Verification: moved — task <N> (decisions.md […])` is written only by `/implement` (its Step 9.5) when a check relocated to the task that builds its substrate. A planner re-opening a task list that carries one leaves it — and its paired `(moved from task <M> — …)` criterion on task <N> — intact; undoing a move means removing both halves, not repairing one.

**Canonical sizing rule.** A unit of work — a feature, a phase, or a task — is **M or larger** if it crosses **10 minutes** of estimated work OR touches **3 or more files**; otherwise it is **S**. **L** is work the planner already knows needs decomposition. Sizing is a pure time-and-scope measure and it governs **artifact depth only**: which sections a spec or design carries, and how far a stage collapses. It does **not** govern reviewer dispatch — **effort scales with risk, not size** (see *Class and declared reviewers* below, and the trigger table in `/implement` Step 8.1). A **task** that reaches L is a planning error rather than a record: decompose it at Stage 5 instead of writing it as one entry. That is why the task entry carries no size field.

**Class and declared reviewers.** `Reviewers (declared)` is the plan's forecast of which reviewers this task will trip, authored at Stage 5 against the trigger table in `/implement` Step 8.1. `tqg` is declared for any task touching a code or test path.

**The declared set is a floor, not a ceiling.** At implementation the dial dispatches the **union** of what the plan declared and what the diff trips (`/implement` Step 8.1). So the declaration only ever *adds*: a reviewer the plan missed is promoted onto the set from the diff (Step 8.2), and a reviewer the plan declared is dispatched **even if the diff does not independently trip it** — the planner may have seen a contract or interface touch the diff's shape does not show. The only subtraction anywhere is the audited waiver below. Declaring generously costs a review; declaring thinly costs nothing at implement (the diff still rules) but misleads the human reading the forecast, which is the one thing the forecast is for.

`Class` is a **label rendered from the declared set** — a one-word effort forecast so the queue reads as a cost profile at plan review:

| Class | Rendered when the declared set |
|---|---|
| **C1** mechanical | contains **neither `pg` nor `sc`** — e.g. `tqg` alone, `tqg, sr`, or (a task touching only planning artifacts) nothing at all |
| **C2** behavioral | contains **`pg` but not `sc`** — a contract or interface moves, no new abstraction |
| **C3** architectural | contains **`sc`** — a new public symbol, module, dependency, or pattern file |

The three rows are **total over the four declarable reviewers** (`tqg`, `pg`, `sc`, `sr` — the set the field admits): every combination renders to exactly one class. Read them in order and take the first that matches. `pq` and `scr` are never declared here — `pq` fires from its own path rule and `scr` only at Stage 4, so neither is a task's forecast to make.

Append ` +security` whenever `sr` is declared. Security is a **flag, not a level** — it is orthogonal to C1/C2/C3, and `C1 +security` is a real and common rendering, not a contradiction: a one-line change to a redirect target declares `tqg, sr` and is mechanical in shape while carrying the release's most serious risk. A class that could not render that would be lying about the framework's own headline case.

The class is deliberately **lossy** and carries **no safety weight**: nothing in the framework branches on it, and no reviewer is dispatched or skipped because of the word. The declared set is the real state; the class is what the human reads. When they disagree, the set wins and the label is wrong.

**Cost line.** `/implement` writes one `**Cost:**` line into the task's entry at close-out (Step 10). Literal shape, in this field order:

```
**Cost:** class=<C1|C2|C3>[+security] · reviewers=<comma-list|none> · promotions=<N> · waivers=<N> · dispatches=<N> · runtime=<duration|n/a>
```

`dispatches=` counts the `Task` tool calls made for this task: the implementer (when one was dispatched) plus every reviewer dispatch, including re-reviews and any acceptance-verifier. The Step-10 planning-quality dispatch is **excluded** — it fires after this line is written. `dispatches=n/a` when you genuinely did not track it; never invent a plausible integer to fill the field.

Actuals only — never an estimate. **Every field describes what happened, including `class=`**: re-render it from the **dispatched** set using the table above, not from the forecast the entry's `Class:` field carries. A task declared `C1` that had `pg` promoted onto it closes `class=C2` — and the two lines disagreeing is the record working, not drift. `reviewers=` records what was actually dispatched (post-promotion, post-waiver), which is what the phase-close aggregate and the scope-close backstop read. `runtime=n/a` when the harness does not report it; the counts still stand.

**Status field.** Tracks `NOT STARTED` and `COMPLETE`. Resumability after a crashed run is signalled by the absence of a `[<slug>][task-M]` commit on the branch (or `[<slug>/<phase-slug>][task-N]` inside a phased feature, legacy: `[<slug>/phase-M][task-N]`), not by an intermediate field value.

**Task numbering.** Sequential within a scope, never re-numbered. Even if earlier tasks are deleted or reordered, the numbers stay — commits reference tasks by `[<slug>][task-N]` (or `[<slug>/<phase-slug>][task-N]` inside a phased feature, legacy: `[<slug>/phase-M][task-N]`) and renumbering breaks git history readability. For flat features, the scope is the feature's `tasks.md`. For phased features, the scope is the phase's own `tasks.md` (each phase has its own file under `phase-<phase-slug>/`, or legacy `phase-M-<phase-slug>/`), so numbering restarts at 1 in each phase as a structural property; the `[<slug>/<phase-slug>][task-N]` prefix (legacy: `[<slug>/phase-M][task-N]`) stays unambiguous because phase-slug + task-N together identify the task.

### System map format (`.ndf/project/architecture.md`)

The document a reader opens first to understand the system: what it is made of, how the parts connect, where state lives, how it is deployed, and what it deliberately lacks. Present tense, the shipped state, at most 200 lines. Who writes it: *Who writes the map and the pages*, below.

```markdown
# Architecture: <project-name>

## What it is
<two or three sentences: what the system does, and for whom>

## Parts
- **<Part>** — <what it does, one line>. `<path/>` → architecture/<name>.md
- **<Part without a page>** — <what it does>. `<path/>`
  <its contracts and invariants, in a few lines, until they outgrow the entry>

## How the parts connect
<the main flows between parts, one line each>

## Where state lives
<each store: what it holds, which part owns it>

## Deployment
<what runs where>

## Deliberately absent
<what the system does not have, on purpose — one line each>

## Not described
<path prefixes the description deliberately omits — generated, vendored, fixtures — one code span each>
```

### Page format (`.ndf/project/architecture/<name>.md`)

One page per part of the project's own decomposition, or per cross-cutting concern (data isolation, error handling, observability, …). A part gets a page once what there is to say about it reaches 15 lines — below that it stays in its map entry — and a page stays at or under 150 lines.

```markdown
# <Part>
<what it does, one line>

## Responsibilities
<what this part does, and what it leaves to others>

## Contracts
- <what this part offers — a signature, a shape, a protocol — with its citation; a contract it relies on is a link to the page that states it>
  Decided: feature-<slug> [YYYY-MM-DD] <decision title>

## Invariants
- <what always holds here>

## Code
- `<path>` — <what lives there>
```

**Rules for the map and the pages.**
- **The shipped state, in present tense.** No ship narrative and no history; those stay in the feature's own records.
- **Citations.** A code pointer is an inline code span holding a repository-relative path whose first segment is a top-level entry of the repository other than `.ndf/` (records are referred to by name, not cited), optionally ending in `#symbol`: `` `src/pkg/module.py` ``, `` `src/pkg/module.py#build_graph` ``, `` `src/pkg/` `` (a directory cites everything under it). A root-level file is written `` `./Makefile` ``. Never cite a line number. Keep other slashed text out of code spans.
- **Why-pointers.** A contract or invariant that a feature decided carries, on the next line, `Decided: feature-<slug> [YYYY-MM-DD] <decision title>` — the feature's folder name (legacy `feature-<NNN>-<slug>`) and the decision's heading in its `decisions.md`, where the rationale stays. A fact read off the code with no decision on record carries no pointer.
- **Why-pointers to migrated decisions.** A decision that lives only in `.ndf/project/history/v5-lifted-legacy.md` (present on projects migrated from v4) is pointed at as `Decided: history/v5-lifted-legacy.md [YYYY-MM-DD] <decision title>`.
- **Coverage.** Every top-level unit is cited by the map or a page, or listed under `## Not described`. A top-level unit is each directory or file one level under a source root (`NDF_SOURCE_ROOTS` in `.claude/hooks/hooks.config.sh`) — or, where a root holds a single directory and nothing else (a `src/<package>/` layout), one level under that directory. Cover a root of loose files (a flat `tests/`) with one directory citation. Every page is linked from the map, and every page the map links exists.
- **Which page a file or fact belongs to.** A file belongs to the page whose `## Code` section, or the map entry, cites it most specifically by path — a directory citation covers what is under it, a file citation the file, a `#symbol` citation that symbol only; a citation under `## Contracts` (what a part offers or relies on) claims nothing. Two citations of equal specificity for different parts — two pages' `## Code`, or a map entry and a page — are a defect the writer resolves: one keeps the file, the other links the page. A contract or invariant is stated once, on the page or map entry of the part whose code enforces it; one enforced in more than one part goes on the cross-cutting page for that concern, or, when there is none, under the map's `## How the parts connect` until it reaches a page's 15 lines and becomes the concern's page. A page that relies on it links it rather than restating it, as `architecture/<name>.md` — or `architecture.md` and the part's name for a map entry — and in a description build the task that writes the later page adds that link to the earlier page and names that page in its `Files affected`. A design departs from this only by naming the departure in `## Description`; a departure that outlives the build is recorded as a decision in the feature's `decisions.md` and stated, with that entry's `Decided:` line, on the page or map entry it affects. Coverage stays per top-level unit, and a design need not assign every file.
- `.claude/ndf/architecture-check.sh` checks citations, coverage, map links, `Decided:` targets and the line budgets mechanically; where a file or fact belongs is the writer's call and the reviewers'.

**Who writes the map and the pages.** Feature closes keep them current (`/implement` Step 12). Besides a close, only these write them, each followed by the check: Setup Step 5 and a first Stage 4 (the map), a docs-only description feature's tasks, a Mode 4 correction, and a hotfix's retroactive planning. A planning design declares pages in `## Description`; it never writes them.

**Building or redrawing the description.** Writing the full description of an existing codebase, or redrawing its decomposition, is a docs-only feature: the spec maps old pages to new ones, or lists the pages to write from the code. Its first task rewrites the map in the System map format within 200 lines — keeping what is still true, citing every top-level unit, linking no page that does not exist yet — unless Setup Step 5 drafted the map earlier in this same `/planning` invocation, in which case there is no map task and the tasks start with the pages; each later task writes one page, adds its link to the map, and adds the links from earlier pages that rely on its contracts, naming those pages in its `Files affected`. When the map still holds lifted sections, the map task moves each entry not already in `.ndf/project/history/v5-lifted-legacy.md` to that file's end, verbatim, and removes the sections; that file joins the task's allowed paths. A lifted section is what the v5.0 migration moves: a `## Lifted decisions (cross-feature)` or `## Lifted resolved questions (cross-feature)` heading and every line after it up to the next level-1 or level-2 heading that is neither of those nor an entry heading — a heading whose text starts with `[` — where a `#` line inside a fenced block is not a heading; an entry runs from its entry heading to the next one or the section's end. Each section moves as one block, its heading and any lines before its first entry included, in their order, and the task creates the file when it is absent. An entry byte-identical to one in that file or in a numbered `v5-lifted-legacy-<n>.md` beside it is left out of the block; an entry whose heading such a file holds with other text is a question for the owner, with both texts shown, and the task writes what they decide. The map task's test adds: the map holds no lifted section, the legacy file's earlier lines are unchanged, and every line removed from the map is in the appended block except the lines of entries left out as identical or by the owner's answer. Before its tasks are written, run Setup Step 5's source-roots check (unless Step 5 ran it in this invocation) and, when it names directories, ask the same question and record the answer in `.claude/hooks/hooks.config.sh`, committed with `[plan][specify]` — the coverage check only sees units under the roots. Its success criterion is `sh .claude/ndf/architecture-check.sh` run without `--base` reporting nothing — `0 FAIL, 0 noted`: without `--base` the check reports every finding as a note, so a criterion that names only FAIL can never fail, and with `--base` an uncited unit the diff does not touch is only a note, and a docs-only diff touches none. When foundation documents (`CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`, `.ndf/project/project.md`) or `README.md` point at content the migration moved to `history/`, or at map sections or pages the redraw removes or renames, the feature's last task (in a phased feature, the last phase's) repoints those lines — pointer lines only, no new prose; a pointer with no single new target names each page or is removed, and the task records which. Its test: every pointer line in those documents that names a description file, a section or heading of one, or a `history/` entry resolves — the file exists and any heading it names is present. Pointers in other documents are a normal feature's work. A task of this feature whose files are the map, pages, those pointer lines or the map task's legacy file runs in the main agent in `/implement` rather than through an implementer; a task naming any other file is a plan defect, and code work is a normal feature. Its close checks every page it wrote. Plan it from the branch other features merge into, so every feature branch can take the new description in with a merge.

---

## Setup

The project's setup — what we're building (`.ndf/project/project.md`), the technical posture (`CLAUDE.project.md`), the conventions we follow (`.ndf/project/conventions.md`), the testing approach (`.ndf/project/testing.md`), and, on an existing codebase, the map of the system (`.ndf/project/architecture.md`) — must be established before any feature work. Each step's cognitive output flows into the next: project conception primes the Key rules; the technical posture primes the conventions; the conventions and posture prime the testing approach.

**When Setup fires.** On every `/planning` invocation, Setup walks Steps 1 → 5 in order. Each step is a no-op if its target artifact is established — "established" means the per-Step Detect rule passes (substantiveness: at least half of its `## ` sections substantive, modulo Step 2's named-section rule, Step 4's mandatory-section requirement and Step 5's no-code rule). If every Step is a no-op, Setup is a silent no-op — no announcement — and Stage 1 (Clarify) takes over. On a fresh project, Setup runs Steps 1–4 end-to-end, and Step 5 too when there is code to map (an upfront setup conversation). On retrofit (existing project with some foundation docs), Setup runs only the missing steps.

**Hotfix-branch guard — first action of Setup entry, before all other checks.** Run `git -C "$CLAUDE_PROJECT_DIR" branch --show-current`. If the result matches `^hotfix/`, the user is on a hotfix branch where `/planning` does not normally run. Surface a Decision-request:

> **Decision needed.** You're on a hotfix branch (`<branch>`); `/planning` does not normally run here.
>
> **Options:**
> - **(A)** Switch to a non-hotfix branch (e.g., `feature/<slug>`, `feature/<slug>-amendment-<NN>`, or `main`) and re-invoke `/planning`. ← Recommended.
> - **(B)** Continue retroactive planning here on the hotfix branch (only valid if you're inside the 24-hour retroactive window for THIS hotfix).
>
> **Why (A):** Planning artifacts produced by Stages 2-5 are scoped to the branch they're written on; landing them on a feature or main branch keeps the hotfix branch focused on the production fix.
>
> **Implications:**
> - **(A):** I exit `/planning`; you switch branches; you re-invoke `/planning`. The multi-developer sister-branch coordination check still fires on the new branch.
> - **(B):** I proceed with full `/planning` stages on the hotfix branch. Planning artifacts will land at `.ndf/active/hotfix-<slug>/{spec,design,tasks}.md` on this hotfix branch and merge to main as part of the hotfix merge — couple this with the hotfix's PR description so reviewers see the retroactive plan landing alongside the production fix.
>
> **Context.** The hotfix protocol (per CLAUDE.md) bypasses `/planning` so production can ship; retroactive planning happens within the 24-hour window. Where the retroactive-planning artifacts live is a team choice, but the framework's default expectation is a non-hotfix branch (Option A) so artifacts merge into main on their own cadence rather than coupled to the hotfix merge.

Wait for the human's response. If (A), exit `/planning` silently. If (B), proceed with the rest of Setup (Multi-developer sister-branch coordination check fires next). `/planning` keeps the human in the loop regardless of permission mode — pace the stages interactively, or, on a clear goal the human confirms, run them through (the Stage 1 pacing fork).

**Multi-developer coordination (sister branches active) — fires at Setup entry on every /planning invocation, before the Entry checkpoint.** foundation documents (`.ndf/project/project.md`, `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`) are project-wide, not feature-scoped — two developers running Setup on sister branches simultaneously will produce conflicting versions that collide at merge. The check fires on every invocation (not just when Setup will run) because main may have moved between sessions; usually finds nothing on established projects. Procedure:
1. `git fetch origin main` and check whether the four foundation files exist on main. If they do, treat Steps 1–4 as established; pull main into your branch and skip them (Step 5 still runs its Detect, and its own sister-branch check).
2. If they don't exist on main, list ALL active remote branches (not just feature-prefixed) with `git branch -r` minus the current branch. For each, check whether the branch has `[plan][foundation]` commits: `git log <sister> --oneline | grep -F '[plan][foundation]'`. If any sister branch already has setup commits, pause: that branch is mid-Setup. Coordinate with the sister-branch owner — one developer completes Setup, merges to main, then others pull. Setup is a one-time, one-developer operation. The check catches sister branches that have already pushed Setup commits; if multiple developers may start Setup simultaneously, coordinate verbally before invoking `/planning`.

This check fires BEFORE the top-of-file Entry checkpoint (which commits any uncommitted Setup-path changes on the current branch as `[plan] checkpoint at entry — <slug>`). The ordering matters: surface the race first so you don't pollute your branch when a sister is mid-Setup.

**Pre-commit-hook configuration check — fires at Setup entry on every /planning invocation, after the Multi-developer coordination check, before the (conditional) Entry checkpoint.** Fires unconditionally — runs even on silent-Setup invocations (an established project may have had the hook script removed or replaced with the placeholder again). The framework ships `.claude/hooks/pre-commit-tests.sh` as an unconfigured placeholder that exits with `ERROR: .claude/hooks/pre-commit-tests.sh has not been configured.` Until the project replaces the placeholder body with its actual test command, every `git commit` (including this invocation's Setup Step commits in 1-4) will be blocked by the framework's commit gate (`.claude/hooks/commit-gate.sh`).

Procedure: Read `.claude/hooks/pre-commit-tests.sh`. If the file contains the literal substring `has not been configured`, ask with this printed Decision-request, shown in the conversation's language — printed text with nothing to fill (`CLAUDE.md` *Shapes*):

> **Decision needed.** `.claude/hooks/pre-commit-tests.sh` is still the unconfigured placeholder shipped by `ndf init`. The framework's pre-commit hook calls this script on every commit, so every commit in this project will fail at the hook until the script is configured — including this invocation's Setup Step commits.
>
> **Options:**
> - **(A)** Pause `/planning` now so you can edit `.claude/hooks/pre-commit-tests.sh` and replace the placeholder body with the command for your fast tests — the ones cheap enough to run on every commit, such as unit tests only (e.g., `npm run test:unit --silent`, `cargo test --lib --quiet`, `go test -short ./...`); `/implement` runs your full verification itself once per task. Re-invoke `/planning` after saving. Re-invoking re-runs this same check; you'll see this Decision-request again until the script no longer contains the placeholder. ← Recommended.
> - **(B)** Provide the command for your fast tests here. I'll also ask whether your project has a populated test suite yet — if it doesn't (or you're not sure), I'll wrap the command with a Setup-era tolerance guard so the empty-test-suite case during Setup Step commits doesn't block progress (a runner's "no tests collected" exit code is treated as success during Setup). I'll write `.claude/hooks/pre-commit-tests.sh` accordingly, then continue with Setup entry.
>
> **Why (A):** The hook is project-specific by design — only you know which command runs your fast tests and with which flags. Editing yourself keeps the hook fully under your control and takes one minute.
>
> **Implications:**
> - **(A):** /planning exits silently after this question. You configure the hook, then re-invoke /planning to resume.
> - **(B):** I write the hook with the fast-test command you provide (plus the tolerance guard if you asked for it), then proceed to Entry checkpoint and Setup Steps.

Wait for the human's response. If (A), exit silently. If (B), prompt for the fast-test command and the empty-test-suite-tolerance preference, replace the placeholder body in `.claude/hooks/pre-commit-tests.sh` accordingly (with tolerance: `<fast-test-cmd>; rc=$?; [ $rc -eq <the runner's no-tests exit code> ] && exit 0; exit $rc`), then proceed. If the script does not contain the placeholder substring, skip this check silently and proceed to the Entry checkpoint. The pre-existing commit-failure fallbacks (above, at *"two common failure shapes to recognize"*) still cover edge cases where the configured script fails for other reasons during Setup commits.

**System map limit check — fires at Setup entry on every /planning invocation, after the pre-commit-hook configuration check, before the (conditional) Entry checkpoint.** Run `wc -l < .ndf/project/architecture.md`. If the file exists, is over 200 lines, and the request is not itself the docs-only build of the system description, read the map on `<main>`, the branch features merge into (main, or the project's integration branch). With an `origin`, run `git fetch origin +refs/heads/<main>:refs/remotes/origin/<main>`; `<ref>` is `origin/<main>` when the fetch succeeds, or when it fails and `git rev-parse --verify -q refs/remotes/origin/<main>` finds that ref; otherwise — or with no `origin` — `<ref>` is the local `<main>`. On a branch under `feature/`, the *merge notice* below applies when all three hold: `git cat-file -e <ref>:.ndf/project/architecture.md` succeeds; `git show <ref>:.ndf/project/architecture.md | wc -l` prints 200 or less; and `git merge-base HEAD <ref>` prints a commit `<c>` where `git show <c>:.ndf/project/architecture.md | wc -l` prints more than 200. Otherwise the *rebuild notice* applies. The next text you print after this check starts with that ▸ Notify, sentence for sentence (`CLAUDE.md` *Shapes*), before anything else that text says — every time, in every mode, a run-through included — and planning continues. The rebuild notice: *"▸ The system map (`.ndf/project/architecture.md`) is `<n>` lines, over its 200-line limit. If this feature changes the map, finishing it will stop until the map is fixed. To fix it first, interrupt this run, and on `<main>`, run `/planning write the system description from the code` — a docs-only feature that brings the map within 200 lines and moves the detail into one page per part — finish it with `/implement`, and merge it into `<main>`; then run `/planning` again for this feature. Otherwise this planning carries on."* The merge notice: *"▸ The system map (`.ndf/project/architecture.md`) is `<n>` lines on this branch, over its 200-line limit, and `<main>` already has a map within the limit (`<m>` lines) that this branch has not merged yet. If this feature changes the map, finishing it will stop until this branch has that map. To take it in first, interrupt this run, <merge-down> — if a merge stops on a conflict in the map, keep the version being merged in — then run `/planning` again for this feature. Otherwise this planning carries on."* Fill `<m>` with the count `git show <ref>:.ndf/project/architecture.md | wc -l` printed and `<merge-down>` with the merges, in plain words: *merge `<ref>` into `<branch>`* — or, on a phase branch, *merge `<ref>` into `feature/<slug>/integration`, then `feature/<slug>/integration` into `<branch>`* — or, on an amendment opened in place, *merge `<ref>` into `<the branch it was cut from>`, then that branch into `<branch>`* — where `<branch>` is the current branch.
If the map is within 200 lines or absent, skip this check silently.

**Upfront announcement.** Before running any non-skipped Step, do a quick detect pass on all five Setup artifacts (mechanical — silent, no commits, no questions). Then:

- **Fresh project (Steps 1–4 will run):** Announce upfront before Step 1:
  > "Setup will run before this feature's planning. It's one-time project setup — `.ndf/project/project.md`, `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`<, and the system map `.ndf/project/architecture.md` when Step 5 will run> — an upfront setup conversation with several short decisions. After Setup, this /planning invocation proceeds to Stage 1 (Clarify) for the feature you came in for. Once Setup is established, subsequent /planning invocations skip it silently."

- **Partial retrofit (some Steps will run, not Steps 1–4 all together):** Announce upfront before the first non-skipped Step, naming only the missing artifacts:
  > "Setup will run before this feature's planning. Missing: \<list the artifacts\>. The other Setup documents are already established and will be skipped silently. After this, /planning proceeds to Stage 1 (Clarify) for the feature you came in for."

- **Every Step established:** No announcement. Setup is a silent no-op (modulo the Entry checkpoint and the sister-branch coordination check, which may still produce a commit or surface a decision-request — see the top-of-file Entry checkpoint rule).

This sets accurate expectation about how much setup will run, not surprise overhead in the middle of a feature. Do not quote a wall-clock duration — per CLAUDE.md's no-wall-clock-estimates rule, framework-meta-duration estimates are unreliable and shouldn't be volunteered.

**Step 1.0: Brownfield vs greenfield detection (pre-Step-1, runs before Step structure dispatch).** Before Step 1's Detect phase fires, classify the repo as brownfield or greenfield. The classification controls which interview path Steps 1.1, 1.3, and 1.4 take. Run this detection once at Setup entry (after the announcement, before the first non-skipped Step), record the result for the rest of the invocation, and surface the classification to the user before any Step interview begins.

Detection criteria (any one triggers brownfield):
- Presence of a non-empty `src/`, `lib/`, `app/`, or equivalent code directory (more than 5 files, excluding `.ndf/` and framework-shipped scaffolding).
- Presence of `package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` / `composer.json` / `Gemfile` / `mix.exs` with declared dependencies (the file has a non-empty dependencies / requires / packages section).
- `git -C "$CLAUDE_PROJECT_DIR" log --oneline | wc -l` returns >20 commits.

If none of the criteria hold → **greenfield**: Steps 1.1-1.4 run the full interview path described in each Step below.

If any one criterion holds → **brownfield**: Steps 1.1 (project.md), 1.3 (conventions.md), and 1.4 (testing.md) run the **scan-and-confirm-interview hybrid** path described below. Step 1.2 (CLAUDE.project.md) runs as a lightweight one-question interview — confirm the Stack section and the three named sections (Stack, Key rules, Verification commands) by inference from package metadata, with a single Decision-request asking for sign-off rather than the full multi-section interview.

**Scan-and-confirm-interview hybrid (brownfield only).** For each brownfield-applicable Step (1.1, 1.3, 1.4), the Step's Draft phase is replaced by a scan-and-draft pass:

1. **Scan.** Read package files (`package.json`, `pyproject.toml`, etc.), test scripts, lint configs, README, and common code structure for the patterns the Step's artifact needs to capture.
2. **Draft a candidate artifact** from observed patterns:
   - Step 1.1 → one-paragraph `.ndf/project/project.md` drafted from README + package metadata.
   - Step 1.3 → candidate `.ndf/project/conventions.md` drafted from observed patterns (naming, error handling, data access, branch shapes inferred from `git log`).
   - Step 1.4 → candidate `.ndf/project/testing.md` drafted from observed test commands and framework usage.
   - `.ndf/project/architecture.md` (the system map) is drafted at Step 5 from the code's own top-level units, with the same per-section confirm.
3. **Per-section confirm-interview.** The interview gate is preserved per-section. For each `## ` section of the drafted artifact, walk it with the user via Decision-request:
   > **Decision needed.** I inferred the following for the `<section name>` section of `<artifact path>` from observed patterns: `<short summary of what was inferred>`. Is this right for your project?
   >
   > **Options:**
   > - **(A)** Accept as drafted. ← Recommended if the inference matches the team's intent.
   > - **(B)** Override — tell me what's actually true. I'll replace the inferred content with what you provide.
   > - **(C)** Skip this section. The section is left as a `[TODO: populate during next /planning]` marker and re-prompted next /planning invocation.
   >
   > **Why (A):** The inference is consistent with the observed patterns in `<files scanned>`. Picking (A) accepts the current state of the codebase as the going-forward convention.
   >
   > **Implications:**
   > - **(A):** The drafted section is written as-is to the artifact.
   > - **(B):** I rewrite the section from your input and re-show before write.
   > - **(C):** The artifact is written with the section flagged `[TODO]`. Step's Detect rule next /planning will re-run this Step.
   >
   > **Context.** The scan-derived value may be precisely what the team wants to *replace* on a legacy codebase — overrides are first-class, not exceptions. Section content drives reviewer behaviour: `conventions.md` informs `simplicity-challenger` and `task-implementer`; `testing.md`'s Framework-trust list scopes `test-quality-gate`. If unsure, prefer (B) over (A) — the framework defaults to maximalist coverage when sections are under-specified.

Override paths are first-class. The inferred value is a starting point, not a final answer.

4. **Write, commit, summarize.** Per the Step's normal Gate (write, planning-quality, commit with the Step's prefix, Artifact summary).

The brownfield path completes faster than the greenfield interview while preserving the per-section interview gate that catches "the legacy pattern is not what the team wants going forward."

**Step structure (greenfield path; brownfield Steps 1.1 / 1.3 / 1.4 follow the scan-and-confirm-interview shape above).** Each step follows the same shape:
1. **Detect** — is the artifact established? If yes, announce-and-skip; if no, continue.
2. **Inspect** (silent) — read project files relevant to this step's artifact.
3. **Draft** — compose the artifact with inferred content + `<NEEDS YOUR INPUT>` markers.
4. **Ask and confirm** — present using the Decision-request format (per `.claude/ndf/ask-formats.md`), loop until the user confirms proceed.
5. **Write, commit, summarize** — write the artifact, commit per Commit checkpoints (top of file), post an Artifact summary in chat.

If the user explicitly declines a Step's interview ("skip this, I'll fill it in later"), warn them first with the decision-request format:

> **Decision needed.** Declining Setup Step <N> will write a stub `<doc>` with `[TODO]` markers. This has consequences: every subsequent /planning invocation will re-run the interview (until completed), and `/implement` will halt at entry on the stub. Reviewer agents tolerate stubs (reduced precision, not blocking), but `/implement` does not. The hotfix protocol is the only path that bypasses the precondition.
>
> **Options:**
> - **(A)** Complete the interview now. ← Recommended unless you have a real reason to defer.
> - **(B)** Decline and write the stub. You will be locked out of `/implement` until you re-run this Step (every subsequent `/planning` invocation will re-prompt you with this same decision-request). Choose this only if (b1) you're doing docs-only work that won't invoke `/implement`, or (b2) you're on an exploratory branch where you don't yet need feature implementation. There is no third option that suppresses re-prompting — completing the interview is the only way to silence Setup Step \<N\>.

If the user confirms (B), write a stub artifact with the canonical structure but `[TODO: populate during next /planning]` markers in every `<NEEDS YOUR INPUT>` section, commit as `[plan][foundation] <step-name> stub`, and continue to the next step. The next `/planning` invocation's Setup detects the stub (fewer than half sections substantive, or missing mandatory sections) and re-runs the interview.

### Step 1: Project conception (`.ndf/project/project.md`)

The project's purpose, scope, and principles. Drives every downstream judgment — what's worth testing, what counts as out-of-scope creep, what the framework-trust list should exclude.

**Detect.** If `.ndf/project/project.md` does not exist, or fewer than half of its `## ` sections are substantive (substantive = body present with no `<...>` markers, no `[TODO: ...]`, not template scaffold) → run the interview. Otherwise skip silently and proceed to Step 2.

**Inspect.** Read `CLAUDE.project.md` (if substantive), `README.md`, package-config files. Detect: project name.

**Draft (greenfield path).** Compose `project.md` with these mandatory H2 sections (in order): `## Project description`, `## Principles`, `## Scope`, `## Out of scope`. Pre-fill project name from inference (as the document's H1). Mark every other section body `<NEEDS YOUR INPUT>`.

*Brownfield path.* If Step 1.0 classified the repo as brownfield, the Draft phase is replaced by the scan-and-confirm-interview hybrid described above: draft a one-paragraph `.ndf/project/project.md` from README + package metadata, then walk each `## ` section via per-section Decision-request. The interview items below are the candidate-content prompts the scan tries to answer; on brownfield, they surface as inferred drafts the user confirms, overrides, or skips.

**Ask and confirm (greenfield path).** Present using the Decision-request format (per `.claude/ndf/ask-formats.md`):
> "Here's the initial `.ndf/project/project.md` for this project. The Principles and Scope sections need your input — these can't be inferred. Confirm or edit each."

Items to ask:
- **Project description.** "In one paragraph: what is this project, who uses it, and why does it exist?"
- **Principles.** "Up to 5 non-negotiable principles for this project. Examples: 'all data access must be tenant-scoped', 'no synchronous external calls in request path', 'every decision must be reproducible from source files.' Principles drive Key rules in Step 2 — be specific."
- **Scope.** "What capabilities will this project deliver in its lifetime? (Not just this feature — the whole project.) Bullet list."
- **Out of scope.** "What's explicitly NOT being built, even if it came up in early discussions?"

**Gate.** Write `.ndf/project/project.md`. Invoke `planning-quality` on the new artifact per the Planning-quality gate rule (project.md is in `.ndf/project/`, so the rule fires). On PASS, commit per the Commit checkpoints rule with prefix `[plan][foundation] project` and explicit scope `git add .ndf/project/project.md`. Post an Artifact summary in chat. Proceed to Step 2.

### Step 2: Technical posture (`CLAUDE.project.md`)

The stack, Key rules, and verification commands that every session loads. Drives reviewer grounding — `planning-quality`, `simplicity-challenger`, `stack-canon-reviewer`, `test-quality-gate` all rely on Stack to know what conventions to apply. Drives Key rules — testable statements of the Principles from Step 1.

**Detect.** If `CLAUDE.project.md` does not exist (unusual — `ndf init` ships a stub), or if its **Stack**, **Key rules**, or **Verification commands** sections are not substantive (empty body, `<...>` markers, `[TODO: ...]`, or template scaffold) → run the interview. Otherwise skip silently and proceed to Step 3.

**Inspect.** Read package-config files (`package.json`, `pyproject.toml`, `composer.json`, `Gemfile`, `Cargo.toml`, `mix.exs`, etc.), Makefile, `.github/workflows/`, `.mcp.json`. Detect: language and version, framework, primary dependencies, test/lint/typecheck commands, MCP servers in scope.

*Brownfield path.* If Step 1.0 classified the repo as brownfield, Step 2 runs a **lightweight one-question interview** instead of the multi-section walkthrough. Inference covers Stack (from package files), Verification commands (from test scripts), and Required tooling (from `.mcp.json`); Key rules are drafted from the Step 1 Principles. Surface a single Decision-request showing the inferred values for all three named sections and asking the user to confirm, override, or skip per-section. Skip the multi-question dialog below.

**foundation-doc routing — where does which content live?** `CLAUDE.project.md` is loaded into the system prompt of every LLM call — every line ships in every call. Use this routing table as the guide for both Draft (below) and the Pre-Ask routing review (after Draft): content that doesn't earn a slot in the per-call file routes to a load-on-demand foundation doc instead.

| Content | Belongs in | Why |
|---|---|---|
| Stack identification (language, framework, DB, dependency cache path) | `CLAUDE.project.md` | Every reviewer + implementer needs it on every call |
| Non-negotiable, testable constraints (Key rules) | `CLAUDE.project.md` | The agent must detect violations on every task |
| Verification commands (test / lint / typecheck) | `CLAUDE.project.md` | `/implement` runs them in full once per task; the test command is the whole suite |
| Required tooling (MCP servers, framework-recommended tools) | `CLAUDE.project.md` | Surfaced at session entry |
| Codebase patterns, naming, error handling, data access style | `.ndf/project/conventions.md` | Load-on-demand by reviewers / task-implementer; consistency over time, not constitutional |
| Test taxonomy, Framework-trust list, coverage targets | `.ndf/project/testing.md` | Consumed by `test-quality-gate` on demand |
| Project purpose, scope, out-of-scope, principles | `.ndf/project/project.md` | Read at Stage entry / feature boundaries, not per call |
| Architecture — parts, contracts, data flow, deployment | The system map `.ndf/project/architecture.md` and its pages under `.ndf/project/architecture/` | The map read at every Stage 1, a page when its part is touched; kept current by every feature close |

The per-call test for any line in `CLAUDE.project.md`: *would removing it cause an agent in `/implement` to make a real mistake on every task?* Aspirational guidelines, coding patterns, test-strategy narratives, project-context narratives, and architectural descriptions typically fail this test — keep them out of the draft and surface them later if the user proposes them.

**Draft.** Replace placeholders in `CLAUDE.project.md` with inferred values, applying the routing table as you draft (only content that earns a slot in the per-call file goes in):
- **Stack:** language + version, framework, database, dependency cache path, other critical dependencies.
- **Verification commands:** `<test cmd>`, `<lint cmd>`, `<type cmd>` from package config / Makefile.
- **Required tooling:** MCP servers from `.mcp.json` + recommended `context7` (used for stack documentation lookups; web-search fallback is documented when absent).
- **Key rules:** draft from Step 1 Principles, formatted as testable statements. (Principle "all data access must be tenant-scoped" → Key rule "no query may execute without an explicit `tenant_id` constraint; the agent must add it before sending the query.")

**Pre-Ask routing review.** Before presenting the draft for confirmation, re-read it once and apply the per-call test to each section. If any content drifted into the draft that would route better to a load-on-demand foundation doc per the table above, prepare it as a relocation proposal to surface in the Ask step. The user makes ONE decision that covers section content + any proposed relocations — do not present a second confirmation after this one.

**Ask and confirm (greenfield path).** Present using the Decision-request format. If the Pre-Ask routing review surfaced relocations, include them as part of the same Decision-request — do not split into two confirmations.

> "Drafted `CLAUDE.project.md` from inspection of <files>. Key rules were derived from your Step 1 Principles. Confirm or edit each section. <If relocations: 'I've identified content that fits better in other foundation docs — see Proposed relocations below.'>"

Items to ask:
- **Stack.** "Detected [Language X / Framework Y / DB Z]. Confirm or edit."
- **Verification commands.** "Detected [test: ..., lint: ..., typecheck: ...]. The test command should run your whole suite — `/implement` runs it once per task. Confirm or edit."
- **Key rules.** "Drafted from your Principles as testable statements: <list>. Edit, add, or remove. Key rules must be concrete enough that an agent can detect a violation — not aspirational. Softer patterns belong in `.ndf/project/conventions.md`."
- **Required tooling.** "Detected MCP servers <list>. Context7 is recommended for stack documentation lookups (the framework falls back to web search if absent). Confirm or add."
- **Proposed relocations (only if any).** "I'd leave <section / content> out of `CLAUDE.project.md` and route it to <foundation-doc> instead, because <one-line reason from the per-call test>. Confirm, edit, or override each. Relocated content will surface again during Step <3 or 4>'s interview, where it belongs."

**Gate.** Write `CLAUDE.project.md`. Invoke `planning-quality` on the foundation document per the extended Planning-quality gate (foundation documents are in scope per planning-quality's agent prompt). On PASS, commit per the Commit checkpoints rule with prefix `[plan][foundation] project-md` and explicit scope `git add CLAUDE.project.md`. Post an Artifact summary. Proceed to Step 3.

### Step 3: Coding and team conventions (`.ndf/project/conventions.md`)

Codebase-level and team-level conventions for both agents and human developers. Boundary with `CLAUDE.project.md`'s Key rules: Key rules are non-negotiable constitutional constraints ("violate this → project breaks"); conventions are softer ("violate this → codebase inconsistency over time"). The two files have different consequences and different loading patterns.

**Detect.** If `.ndf/project/conventions.md` does not exist, or fewer than half of its `## ` sections are substantive → run the interview. Otherwise skip silently and proceed to Step 4.

**Inspect.** *Brownfield* (Step 1.0 classified this repo as brownfield): spawn a subagent (if the codebase is non-trivial) to map folder structure, naming patterns (file / function / variable / class), error handling patterns (exceptions vs Result types vs error returns), data access patterns (ORM / direct SQL / repository), test directory structure and test file naming. Read pre-commit hooks, `.editorconfig`, linter configs for style baselines. Read recent commit messages (last 20-30 commits) for commit-message format. *Greenfield*: skip codebase inspection; the interview starts from stack-norm defaults for the detected stack.

**Draft (greenfield path).** Compose `.ndf/project/conventions.md` with these mandatory H2 sections (in order): `## Codebase conventions`, `## Commit and branch conventions`, `## Team workflow` (with subsections for Code review, Dependency management, Toolchain), `## Project-specific patterns`. Auto-fill from inspection where applicable; leave `<NEEDS YOUR INPUT>` for sections requiring user judgment.

*Brownfield path.* If Step 1.0 classified the repo as brownfield, the Draft phase is replaced by the scan-and-confirm-interview hybrid described in the Step 1.0 section: draft a candidate `.ndf/project/conventions.md` from observed patterns (naming, error handling, data access, branch shapes from `git log`), then walk each `## ` section via per-section Decision-request. The interview items below are the candidate-content prompts; on brownfield, they surface as inferred drafts the user confirms, overrides, or skips.

**Ask and confirm (greenfield path).** Present using the Decision-request format:
> "Drafted conventions.md from <inspection of existing code | stack-norm defaults for <stack>>. Sections requiring your input are flagged."

Items to ask:
- **Codebase conventions.** Brownfield: "For each detected pattern, confirm or edit." Greenfield: "Proposing stack-norm defaults for <stack>. Confirm or edit."
- **Documentation / comments.** "Docstring and in-code comment policy for <stack>. Default steer: comments explain non-obvious *local* behavior; design rationale and decisions live in the `.ndf/` records — the source of truth for *why* — not transcribed into comments or cited by record-ID / doc line-number in code (those go stale when records move). Confirm the steer, then set the stack-specific style (docstring convention, comment density)."
- **Commit message format.** "Detected from recent commits: <format>. Confirm or set explicitly (e.g., Conventional Commits, semantic prefixes, free-form)."
- **Branch naming patterns.** "NDF uses `feature/<slug>` for new feature work, `feature/<slug>/phase-<phase-slug>` for per-phase work inside a phased feature (legacy: `feature/<slug>/phase-M-<phase-slug>` for features whose phases were created under v4.0–v4.5.0), `feature/<slug>/integration` for a phased feature's integration branch, `feature/<slug>-amendment-<NN>` for amendments (usually post-ship), `hotfix/<slug>` for production emergencies, and `fix/<slug>` for `/fast-lane` (writes there need no task file, so do not use `fix/` for other work). If the team already names other branches `fix/…`, say that writes on those branches would pass the plan gate without a task file, and agree on another prefix for that work. (Legacy features created under v4.0–v4.4 keep `feature/<NNN>-<slug>` and its variants — both shapes coexist.) What about other branch shapes the team uses — `experiment/<slug>`, `setup/<slug>`, etc.? Confirm or edit."
- **PR requirements.** "Reviews required? Automated checks blocking? Merge strategy (squash / merge / rebase)?"
- **Code review expectations.** "What should reviewers look for? Depth — line-by-line or architectural?"
- **Dependency management.** "Package manager, version pinning policy, update cadence?"
- **Toolchain.** "Required developer tools and version pins (e.g., Node 20, Python 3.12, specific linters / formatters). Configuration files that pin them (`.nvmrc`, `.python-version`, `pyproject.toml`, etc.). What does a fresh-checkout developer need to install before the project runs?"
- **Project-specific patterns.** "What patterns has the team converged on that aren't obvious from the code? What anti-patterns has the team burned on?"

**Gate.** Write `.ndf/project/conventions.md`. Invoke `planning-quality` on the foundation document. On PASS, commit per the Commit checkpoints rule with prefix `[plan][foundation] conventions` and explicit scope `git add .ndf/project/conventions.md`. Post an Artifact summary. Proceed to Step 4.

### Step 4: Testing approach (`.ndf/project/testing.md`)

How the project tests, what's worth testing, what's framework-owned and trusted. Scopes `test-quality-gate` (which defaults to maximalist coverage demands in the absence of testing.md) and primes `task-implementer`'s test-writing with project-specific factory and mocking patterns.

**Detect.** Run the interview if any of the following holds:
- `.ndf/project/testing.md` does not exist.
- Fewer than half of its `## ` sections are substantive.
- It is missing any of the **mandatory canonical sections**: Test taxonomy, Framework-trust. Detection: exact H2 match on `## Test taxonomy` / `## Framework-trust` (case-insensitive, hyphen / underscore / space equivalent) passes; if the project uses different wording, accept any H2 whose body declares the relevant content (the test-family taxonomy / the framework-owned-and-out-of-scope list). If you're not sure the heading qualifies, treat it as missing and re-run. Missing either → re-run. (Coverage targets live as the `Target` column inside the Test taxonomy table per the canonical template — not as a standalone H2.)

Otherwise skip silently and proceed to Step 5.

**`## Verification recipes` is mandatory for new projects, optional/guided for existing ones.** It is part of the greenfield Draft list below, so a fresh project gets it at Setup. It is **not** in the mandatory-Detect set above — an established `testing.md` that predates it does not re-run Setup on its account. For an existing project, surface it as a **soft prompt at the next `/planning`** ("`testing.md` has no `## Verification recipes` section; add one to declare how acceptance criteria get verified against ground truth?") or via a **Setup re-fire that only *adds* the section**, leaving the rest of `testing.md` untouched. Likewise, if the section exists but its recipes carry no preconditions or `proven`/`unproven` markers, surface the same soft prompt to add them — never rewriting existing recipe bodies. Never rewrite an established `testing.md` to force the section in.

**`## Suite execution` is mandatory for new projects, optional/guided for existing ones.** Same shape as `## Verification recipes` above, for the same reason: it is in the greenfield Draft list so a fresh project gets it at Setup, it is **not** in the mandatory-Detect set, and an established `testing.md` that predates it does not re-run Setup on its account. For an existing project, surface a **soft prompt at the next `/planning`** ("`testing.md` has no `## Suite execution` section; add one to declare which suites run when?") or a **Setup re-fire that only *adds* the section**, leaving the rest untouched. Never rewrite an established `testing.md` to force it in.

The section declares **how this project's suites are run cheaply** — the project defines the content, and `/implement` uses its entries for running chosen tests. Four things belong in it:

- **A fast/full distinction the project defines.** Which tests are cheap enough to run on every commit (the fast tier), and which make up the full suite (the full tier: the test command in `CLAUDE.project.md`'s *Verification commands*, which `/implement` runs once per task on the task's final code). **The developer wires the fast tier into their own `.claude/hooks/pre-commit-tests.sh`**; the framework keys no other behaviour on the tiers.
- **How to run chosen tests.** The form that runs a chosen set of test files (for example `<test-cmd> <files>`), and, when the project has one, a command that lists the test files related to given source files (for example `jest --listTests --findRelatedTests <files>`, or your runner's equivalent). `/implement` selects and runs the tests a task touches with these; without them it narrows the test command from `CLAUDE.project.md`'s *Verification commands* itself.
- **Batch browser/E2E suites once per task — never per fix-iteration.** A reviewer fix round is not a reason to re-boot a browser. Run the heavy suite once, at the task boundary.
- **Never run the unit suite concurrently with the browser suite on shared test infrastructure.** A concurrent run against one shared database produces collision failures that read as defects and are not. If they share a substrate, they are one suite that happens to be spelled as two.

**Inspect.** Read `CLAUDE.project.md` (Stack), package-config (test runner, factory/mock library imports), existing `tests/` or `__tests__/` (taxonomy structure, file naming), CI config (test commands, parallelization), first 3-5 test files for import patterns. Identify test families in scope from imports:
- Backend unit / integration (pytest, JUnit, PHPUnit, Vitest-node)
- Frontend component (`@testing-library/react`, `@vue/test-utils`)
- E2E browser (Playwright, Cypress, Selenium)
- Visual regression (Chromatic, Percy, `@storybook/test-runner`)
- AI/LLM evals (LangSmith, Braintrust, promptfoo)
- Data pipeline (dbt tests, Great Expectations)
- Performance (k6, JMeter, Locust)

**Draft (greenfield path).** Compose `.ndf/project/testing.md` with these mandatory H2 sections (in order): `## Test taxonomy` (a table with columns Family / Tool / Location / Target), `## Test infrastructure setup`, `## Test data conventions`, `## Mocking conventions`, `## Framework-trust` (a list of what NOT to cover because the framework's own tests handle it; see security carve-out below), `## Quality evaluation criteria`, `## Verification recipes`, `## Suite execution`, `## Known testing gaps`. Pre-fill detected test families in the taxonomy table with stack-norm defaults in the `Target` column (e.g., unit 80%, integration 60%, e2e critical-paths-only); mark family-specific sections `<NEEDS YOUR INPUT>` only for families confirmed in scope.

The `## Verification recipes` section captures, **per test family**, how an acceptance criterion is verified against a ground truth the unit test cannot capture (it is the home for the capture mechanism the design's `Verification:` carriers reference). For each family record: the verification **method** + the **ground-truth reference** (the source artifact the result is judged against — the mockup/design source, a golden artifact, the observed substrate response). Point the reference at the **source material itself, re-opened at verify time** — the developer's **binding-vs-incidental annotation** (for a visual reference, an element checklist; for other developer-supplied material, the what-to-reproduce / what-to-ignore list) scopes *which* parts are binding and records intended divergences, but the **source stays the precision ground truth**: observed values are diffed against the source's declared values, and an approximate or merely-annotation-satisfied match is not a pass. Where a unit's result must stay consistent with **sister surfaces** (a sibling screen, a shared component reused elsewhere), name them in the recipe so the verifier checks shared elements against them. For a **heavy** recipe (one that renders output or exercises a real substrate), record the **linear shape**: a single declared method, no fan-out into multiple sub-checks. Pin the cost and secrets rules so a verification run is cheap and safe: **reuse a running server** rather than booting a fresh one where one is already up; **cap the recipe to a single run** (no retry loops, no sweeps); and **project secrets / `.env` access requires a human** — a recipe that needs them states so and stops rather than guessing. Any concrete recipe MUST be a **commented illustration only** — never a baked, authoritative tool or command (the project fills in its real capture mechanism). **Also record, per recipe, its preconditions and whether it is proven.** The preconditions are what the method needs to actually run — a provisioned harness or credential (e.g. a mintable test token), a reachable live substrate, a deploy target. Mark each recipe `proven` (actually run and passed on this project) or `unproven` (declared but not yet exercised — state that edge honestly rather than implying uniform validation); a recipe earns `proven` by being run — promoted from a real run at implement or a planning probe — never by being written. Where a task's `Verification:` method matches no recipe, establish one (author it, having run the method once) or flag the gap as a `VERIFY-AT-IMPLEMENT`-class verification-risk — a method no recipe covers is not a silent assumption. Example shape (illustrative, commented — replace with your stack):
> ```
> ## Verification recipes
> <!-- rendered-output check (heavy, linear):
>      method: render the component to a static artifact, then diff it against the RE-OPENED source reference (fresh eyes). The design.md element checklist is the scope/divergence map; the source material is the precision ground truth — diff observed values against the source's declared values, an approximate match is not a pass. Honour divergences recorded in design.md/decisions.md; an unrecorded divergence is itself a finding. If the spec names sister surfaces, check shared elements against them too.
>      ground-truth reference: the source material the result must match (e.g. the mockup/design source); the feature's design.md element checklist (the visual form of the binding-vs-incidental annotation) scopes what is binding and records intended divergences
>      cost/secrets: reuse an already-running dev server if present; one render only; no project secrets needed -->
> <!-- real-system exercise (heavy, linear):
>      method: drive the real substrate once and read the observable response/state
>      ground-truth reference: the observable behaviour named in design.md
>      cost/secrets: reuse a running instance; single run; live-credential access needs a human -->
> ```

*Brownfield path.* If Step 1.0 classified the repo as brownfield, the Draft phase is replaced by the scan-and-confirm-interview hybrid described in the Step 1.0 section: draft a candidate `.ndf/project/testing.md` from observed test commands and framework usage, then walk each `## ` section via per-section Decision-request. The Framework-trust section is special — the framework-trust security carve-out below MUST be surfaced explicitly in the per-section Decision-request, even if no scan-inferred candidates exist for that section.

**Ask and confirm (greenfield path).** Present using the Decision-request format:
> "Drafted testing.md from inspection. Detected test families: <list>. Confirm families and answer the items below."

Items to ask:
- **Confirm test families.** "Detected: <list>. Add any missing (e.g., performance, accessibility, security), remove any not actually in scope. The interview only asks about confirmed families from here."
- **Coverage targets** (per family, in the Test taxonomy table's `Target` column). "Suggested: unit 80%, integration 60%, e2e critical-paths-only. Confirm or edit each row's Target."
- **Test infrastructure setup.** "What services need to be running for tests to work? How does a fresh contributor bring the test environment up?"
- **Test data conventions** (per family). Backend: "Detected `<factory library or 'none'>`. Fixture location, lifecycle reset pattern (transactions / truncation / per-test)?" Frontend: "Storybook stories as fixtures? Mock data files? Where?"
- **Mocking conventions** (per family). Backend: "Detected `<mock library>`. Mock fixtures recorded against real services and refreshed, or hand-written?" Frontend: "MSW handlers? Storybook context? Both?"
- **Framework-trust list.** "Detected `<framework>`. Stack-norm starter list of things to NOT cover (the framework's own tests handle them): <list per family — e.g., for Laravel: Schema builder behaviour, FK rule generation, column placement via `->after()`; for React: React's rendering, hooks lifecycle, router internals; for LangGraph: state graph execution, message routing, checkpoint serialization>. Confirm, add, or remove. **Security carve-out — non-negotiable:** do not add anything where silent failure would be a security incident — common shapes include auth/authz logic, input validation / sanitization, cryptographic operations, data-boundary access control, rate-limiting / quotas, and audit-trail integrity, but the carve-out is not limited to those. The project's configuration and use of any such primitives stays in test scope. If the user proposes adding such an item, push back and route it into the project-suite taxonomy instead."
- **Quality evaluation criteria.** "Beyond 'tests pass', what does 'good output' look like for this project?"
- **Known gaps.** "What's hard to test, and what compensates?"

**Gate.** Write `.ndf/project/testing.md`. Invoke `planning-quality` on the foundation document — it will check that Test taxonomy and Framework-trust are present and substantive, that the Test taxonomy table's `Target` column carries per-family coverage targets, and that Framework-trust does not contain entries falling under the security carve-out. On PASS, commit per the Commit checkpoints rule with prefix `[plan][foundation] testing` and explicit scope `git add .ndf/project/testing.md`. Post an Artifact summary. Proceed to Step 5.

### Step 5: System map (`.ndf/project/architecture.md`)

The map every later feature reads first (*System map format*, in Document formats). No pages are written here: a part gets its page at the feature close that first gives it more to say than its map entry holds.

**Detect.** Skip silently and proceed to Stage 1 when either holds:
- the repository holds no code yet — no tracked file outside `.ndf/`, `docs/`, `migrations/`, dot-directories (`.claude/`, `.github/`, …) and the files at the repository root — and the first feature's Stage 4 writes the map from its module decomposition;
- `.ndf/project/architecture.md` has at least one `## ` section besides `## Not described`, and at least half of those sections are substantive.

Otherwise run this Step, on the scan-and-confirm path of Step 1.0 whatever the classification — on the branch other features merge into. On a feature, phase, amendment or hotfix branch, skip it with one ▸ Notify instead: *"▸ This project has no system map yet. To create it, run `/planning` on `<the branch features merge into>`; carrying on here without it."*

**Before drafting, check for a sister branch doing the same.** List remote branches (`git branch -r`, minus the current one) and look for a `[plan][foundation] architecture` commit on any of them (`git log <sister> --oneline | grep -F '[plan][foundation] architecture'`). If one has it, pause and coordinate exactly as the multi-developer check at Setup entry does: one developer drafts the map and merges it, the others pull.

**Inspect.** Read `NDF_SOURCE_ROOTS` from `.claude/hooks/hooks.config.sh` (the framework default when it is absent). List the top-level units, per the *Coverage* rule in Document formats: what `git ls-files <root>` holds one level under each root that exists, or under the single directory such a root holds. If a top-level directory other than `.ndf/`, `docs/`, `migrations/` and the dot-directories holds tracked files and is not a configured source root, make the first Decision-request ask which top-level directories hold the source — naming those directories, and saying that the same answer decides which directories can only be edited on a planned feature branch — and record the answer as `NDF_SOURCE_ROOTS` in `.claude/hooks/hooks.config.sh`. An answer of "no source yet" ends this Step: the first feature's Stage 4 writes the map. Read the README, package metadata and deployment configuration (container files, CI, infrastructure code) for *What it is*, *Where state lives* and *Deployment*. If `architecture.md` exists, read what it says.

**Draft.** Compose the map in the System map format: one `## Parts` entry per top-level unit with its citation, and generated, vendored and fixture paths under `## Not described`. Keep what an existing `architecture.md` says that is still true, placed in these sections. Stay within 200 lines.

**Confirm.** Walk each `## ` section with Step 1.0's per-section Decision-request. The decomposition is the project's own: the human may merge units into one part, split one, or rename it.

**Gate.** Write `.ndf/project/architecture.md`. Run `sh .claude/ndf/architecture-check.sh` and fix every finding on the map. Invoke `planning-quality`. On PASS, commit per the Commit checkpoints rule with prefix `[plan][foundation] architecture` and explicit scope `git add .ndf/project/architecture.md` (plus `.claude/hooks/hooks.config.sh` when this Step recorded the source roots). Post an Artifact summary. Announce *"Setup complete — proceeding to Stage 1 (Clarify)"*. Proceed to Stage 1.

---

## Per-phase planning sub-flow

This section covers the per-phase `/planning` sub-invocation that fills the per-phase `spec.md` / `design.md` / `tasks.md` inside a heavyweight phased feature (Stage 5 option (A)). Feature-level `/planning` produces only the umbrella plus the `phases:` array — no per-phase folders on disk yet; this sub-flow is what materializes each per-phase folder, just-in-time when the developer reaches that phase. The per-phase folder is created implicitly by this sub-flow's Stage 2 first write to `phase-<phase-slug>/spec.md` (legacy: `phase-M-<phase-slug>/spec.md` for features whose phases were created under v4.0–v4.5.0; the sub-flow detects the prevailing shape — see the *Phase-shape gate* step below). The sub-flow dispatches *before* the Stage 1 mode-classification table below so the cadence is decided at /planning entry rather than mid-stage.

**Entry detection.** Fires when the developer invokes `/planning` AND **both** of the following hold:

1. The current branch resolves to a feature folder under `.ndf/active/<slug>/` (or legacy `.ndf/active/<NNN>-<slug>/`) whose `meta.yml` has `phased: true` and a populated `phases:` array.
2. At least one entry in that `phases:` array has `status: planned` (i.e., some per-phase planning work remains).

The current branch may be the feature's integration branch `feature/<slug>/integration` (or `feature/<slug>` until `/implement` first runs on the feature and renames it), where per-phase planning happens when the developer is preparing the next phase; or an already-cut per-phase branch `feature/<slug>/phase-<phase-slug>` (or legacy `feature/<slug>/phase-M-<phase-slug>` for features whose phases were created under v4.0–v4.5.0), where per-phase planning happens on the phase whose name the branch carries. Any of these shapes satisfies the entry detection. (Legacy features keep `feature/<NNN>-<slug>` and the corresponding per-phase variants — all shapes coexist; the framework recognises them side-by-side.)

**Phase resolution.** Determine which phase this sub-flow targets:

- If the named phase's entry reads `dropped`, **Halt**: *"Phase `<phase-slug>` was dropped from this feature's plan (see `decisions.md`). Plan the work as a new phase or a new feature."*
- If the developer's invocation names a phase explicitly by slug (e.g., "/planning phase-storage-adapter" or, on a legacy M-prefixed feature, "/planning phase-2-storage-adapter"), validate that the named slug appears in `meta.yml`'s `phases:` array; if it does, use that slug as the target. If the named slug is not present in the array, halt with a Decision-request listing the array's existing slug values and asking whether the developer (a) meant one of the existing slugs (typo recovery) or (b) wants to add a new phase entry to the array first via a feature-level `/planning` re-invocation. Do not silently materialize a phase folder for a slug that has no `phases:` entry — the per-phase folder would be orphaned (no array entry to update at sub-flow close, no canonical ordering).
- If the developer's invocation names a phase by ordinal (e.g., "/planning phase 2"), resolve the ordinal at invocation time: "phase N" → `meta.yml.phases[N-1].slug`, where `meta.yml`'s `phases:` array is the canonical phase ordering. The ordinal is never written into artifacts — folder names, branch names, commit prefixes, tags, and `[affects:]` tags all carry the slug. If the `phases:` array is reordered between invocations, "phase 2" resolves to a different phase before and after the reorder.
- If the current branch is a per-phase branch `feature/<slug>/phase-<phase-slug>` (or legacy `feature/<slug>/phase-M-<phase-slug>`, or legacy-feature variants `feature/<NNN>-<slug>/phase-M-<phase-slug>`), that branch's phase slug is the implied target.
- If neither holds, scan the `phases:` array for `planned` entries whose `depends_on` are all satisfied (`status: shipped`). If exactly one such entry exists, select it and announce the choice to the developer before starting: *"Per-phase /planning for phase `<phase-slug>` (the next unblocked planned phase). Confirm or specify a different phase."*
- If multiple unblocked planned phases exist (or zero — `depends_on` not yet satisfied on any), surface a Decision-request asking the developer which phase to plan; do not auto-select.

**Phase slug uniqueness check.** The primary uniqueness gate fires earlier at feature-level Stage 5 array population (see *Stage 5 outputs when phased* below); this check catches drift introduced by direct yml edits after Stage 5 closed. **Trigger condition**: any slug value in `meta.yml`'s `phases:` array appears in more than one entry (not necessarily the current sub-flow's target slug — a duplicate anywhere in the array must be resolved before any folder materialization). **Procedure**: scan the `phases:` array and count occurrences of each `slug` value (the `slug` field always carries the bare kebab-case phase slug regardless of the feature's phase shape — the M-prefix lives only in folder/branch/commit-prefix/tag derivation at materialization time, never in the `slug` field itself). If any slug appears in more than one entry, surface a Decision-request naming the duplicated slug and asking the developer to rename one of the colliding phases; do not proceed with folder materialization until the array is unique. Scope is per-feature, not per-project — two different features within the same project may each have a phase slug `storage` (cross-feature qualification by the feature slug keeps these unambiguous in all surfaces). The check fires before the Phase-shape gate below.

**Phase-shape gate (fires at Stage 2 of the sub-flow, immediately before the first per-phase folder write).** The gate runs at the moment Stage 2 (Specify) is about to write `spec.md` to the per-phase folder — that first write is what materializes the folder on disk. Before creating the per-phase folder, list existing phase folders under `.ndf/active/<feature-slug>/` (e.g., via `ls .ndf/active/<feature-slug>/ | grep '^phase-'`). If any existing phase folder name matches the regex `phase-[0-9]+-` (one or more digits immediately after `phase-`, followed by a dash), this feature is on the M-prefixed shape; create the new phase folder as `phase-M-<phase-slug>/` (next M = max existing M + 1, preserving the feature's existing M-prefixed shape). Otherwise (no existing phase folders, OR all existing folders' names begin with `phase-<letter>` rather than `phase-<digit>`), create the new phase folder as `phase-<phase-slug>/` (slug-only shape). The gate applies to all downstream artifact surfaces produced by the sub-flow (branch name, commit prefix, tag, `[affects:]` tag) — once the folder shape is fixed, the per-phase branch and commit shapes follow.

**What it produces.** The sub-flow runs Stages 1-5 against the phase's scope only, producing three files inside `.ndf/active/<slug>/phase-<phase-slug>/` (or legacy `.ndf/active/<slug>/phase-M-<phase-slug>/` for features whose phases were created under v4.0–v4.5.0; the Phase-shape gate above picks which):

- `spec.md` — the phase's scope, AC, OOS, and success criteria. Phase-scoped only — cross-phase concerns stay in the feature-level `cross-phase.md` (under its `## Spec` section). Format mirrors the Spec format from Document formats, scoped to the phase.
- `design.md` — the phase's implementation design. Opens with a `**Depends on:**` line declaring cross-phase dependencies and the interface contracts the phase consumes — phase identifier plus the specific feature-level spec section / design surface that pins the contract. Use `**Depends on:** none` when the phase has no cross-phase dependencies (explicit `none` distinguishes "verified no dependencies" from "forgot to declare"). Format mirrors the Design format from Document formats, scoped to the phase.
- `tasks.md` — the phase's atomic task queue. Task numbering starts at 1 in each phase as a structural property. Format mirrors the Task format from Document formats. The Backward-traceability tables (M+ features) apply at phase scope: coverage map maps the phase-level spec's P1 requirements to phase tasks.

**Inputs the sub-flow reads.** Before any Stage in the sub-flow runs:

1. The feature-level `cross-phase.md` (cross-phase context — whole-feature scope, AC, shared interfaces, cross-phase architecture; both Spec and Design sections). On legacy phased features migrated mid-flight, the umbrella may still be split as feature-root `spec.md` + `design.md` — read both in that case.
2. The feature-level `meta.yml` (read the `phases:` array; identify the target phase's `depends_on`).
3. Upstream phases' shipped artifacts. For each phase named in the target phase's `depends_on`, read that phase's `phase-<phase-slug>/spec.md` / `design.md` / `tasks.md` (or legacy `phase-M-<phase-slug>/spec.md` etc. — the framework recognises both shapes side-by-side) and its shipped implementation under the project's source tree where relevant, for surface stability — what interfaces this phase consumes. Shipped amendments are read with these artifacts: for each `Changes since v1.0` bullet in the umbrella read at input 1 that changes a shipped phase's behaviour or interface, or the cross-phase scope, criteria or interfaces this phase plans against, also read that amendment's `spec.md` and `design.md` in full, at `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/`; an amendment does not rewrite a phase's own files or the rest of the umbrella, so where they and an amendment disagree, the one written later describes the current state (a bullet carries its amendment's ship date), and the shipped code is what exists.
4. The feature-level `decisions.md` / `open-questions.md` / `current-state.md` for cross-phase decisions, open questions, and locked state.

Decisions discipline: decisions and open questions live at the feature level only (`.ndf/active/<slug>/decisions.md`, `.ndf/active/<slug>/open-questions.md`). There is no per-phase `decisions.md` / `open-questions.md` / `current-state.md` — decisions surfacing during the phase land in the feature-level files (with `[affects: phase-<phase-slug>]` tagging on cross-phase entries; legacy: `[affects: phase-M]` for cross-phase entries on features whose phases were created under v4.0–v4.5.0). A decision that binds beyond this feature is handled as *Decisions that bind beyond this feature* (Stage 4) says.

**Stages 1-5 inside the sub-flow.**

- **Stage 1 (Clarify):** Scoped to the phase. The mode-classification table below does NOT re-run inside the sub-flow — the sub-flow is an implicit mode that takes precedence when detected. Clarify questions, load-bearing assumptions, existing-codebase orientation, cite-or-suppress for cross-phase / cross-feature dependency claims, cite-or-suppress for internal data-structure claims, and source-code citation freshness all apply at phase scope. The Stage 1 pacing fork applies here too — on a clear phase goal the human confirms, the phase's Stages 2-5 run through (the same run-through offered at the feature level). Sister-branch awareness extends to scan sibling per-phase branches (`origin/feature/<slug>/phase-*`) for `[affects: phase-<phase-slug>]` entries (or legacy `[affects: phase-M]` entries on features whose phases were created under v4.0–v4.5.0) targeting this phase.
- **Stage 2 (Specify):** Produces `.ndf/active/<slug>/phase-<phase-slug>/spec.md` (or legacy `phase-M-<phase-slug>/spec.md` per the Phase-shape gate). The Planning-quality gate fires after the write (gated path: the per-phase folder just written).
- **Stage 3 (Research):** Same rules as feature-level Stage 3, scoped to the phase: read `cross-phase.md`'s `### Research findings` first, check them as *Reusing findings* (Stage 3) says, and research only what they leave open for this phase. The phase's `spec.md` `## Research findings` holds this phase's new findings and any cross-phase finding it corrected, marked as corrected; `cross-phase.md` stays as it is. An owner's ruling goes to the feature-level `decisions.md`, reusable references to `docs/references/` per the existing convention.
- **Stage 4 (Design):** Produces `.ndf/active/<slug>/phase-<phase-slug>/design.md` (or legacy `phase-M-<phase-slug>/design.md` per the Phase-shape gate). planning-quality goes out with the reviewer dispatch (*One fan-out per correction*, in the Planning-quality gate rule). The reviewer dispatch fires here with phase scope — **the feature-level Stage 4 reviewer set, whatever it currently is** (see *Stage 4: Design*; do not re-enumerate it here, or the two lists drift and the phase silently loses whichever reviewer the feature level gained). Includes a cross-phase-impact-check sub-step: a path-and-symbol grep across sibling phase folders' `spec.md` files within the same feature (dropped phases excluded), surfacing touch-points as soft warnings (LOW severity) — analogous to the feature-level cross-feature-impact-check, scoped one level down. The `**Depends on:**` line gets captured here from the developer's input during Clarify/Design; the same dependency information feeds the `meta.yml` `phases:` entry update at Stage 5 close.
- **Stage 5 (Tasks):** Produces `.ndf/active/<slug>/phase-<phase-slug>/tasks.md` (or legacy `phase-M-<phase-slug>/tasks.md` per the Phase-shape gate). Task numbering starts at 1. The Planning-quality gate fires after the write; check #6 (backward traceability) runs at phase scope — every phase-level P1 requirement has a task, every phase-design component has a task, every phase-level interface has both implementation and test tasks.

**`meta.yml` updates at sub-flow close.** When the sub-flow's Stage 5 completes (planning-quality PASS on the phase's tasks.md), update the target phase's entry in `meta.yml`'s `phases:` array:

- `depends_on:` populates from the `**Depends on:**` declaration in the phase's design.md (the developer captured these during Clarify/Design — convert phase identifiers to phase slugs; `[]` if `none`).
- `status:` stays `planned`. The `planned → in-progress` transition fires later, in `/implement`'s phase-start commit (`[<slug>/<phase-slug>][meta] phase-start`; legacy: `[<slug>/phase-M][meta] phase-start` for features whose phases were created under v4.0–v4.5.0); per-phase `/planning` does NOT flip the status.
- `branch:` stays `null`. Populated by `/implement` at phase-start commit.
- `owner:` stays `null` unless the developer running per-phase `/planning` is the intended phase owner AND explicitly accepts assignment — in that case, populate from `git config user.name`. Otherwise leave `null` (the implement-time owner is the authoritative signal).

**Commit checkpoints for the sub-flow.** One commit per stage, scoped to the per-phase folder. The `<phase-slug>` token resolves to the phase's slug; on features whose phases were created under v4.0–v4.5.0 (M-prefixed shape per the Phase-shape gate), the prefix carries `phase-M` in place of `<phase-slug>` (legacy form). Examples below show the slug-only form as primary with the legacy form parenthetical:

- `[plan][specify] <slug>/<phase-slug>` after Stage 2 (legacy: `[plan][specify] <slug>/phase-M`) — scope: the per-phase folder just written + `docs/references/`
- `[plan][research] <slug>/<phase-slug>` after Stage 3 (legacy: `[plan][research] <slug>/phase-M`), whenever this Research run wrote the phase spec's `## Research findings`, or the feature-level `decisions.md` or `open-questions.md` — same scope, plus the feature-level `decisions.md` or `open-questions.md` when Research wrote it
- `[plan][design] <slug>/<phase-slug>` after Stage 4 (legacy: `[plan][design] <slug>/phase-M`) — same scope (add `.ndf/active/<slug>/meta.yml` if the `depends_on` entry was prepared during Design)
- `[plan][tasks] <slug>/<phase-slug>` after Stage 5 (legacy: `[plan][tasks] <slug>/phase-M`) — scope: the per-phase folder + `.ndf/active/<slug>/meta.yml` + `docs/references/`, plus `.ndf/project/roadmap.md` when Stage 5 relabelled it (meta.yml is in scope because the `depends_on` field updates here)

Cross-phase decisions written during a phase's Stage 4 or Stage 5 land in the feature-level `decisions.md` at `.ndf/active/<slug>/decisions.md` (with `[affects: phase-<phase-slug>]` tagging). A decision that binds beyond this feature is handled as *Decisions that bind beyond this feature* (Stage 4) says. Include any feature-level or `.ndf/project/` writes in the per-phase stage commit's scope by adding the path to the `git add` invocation for that stage.

The `<slug>` token in these per-phase commit prefixes resolves per the top-of-file Commit-checkpoints rule — branch's second segment verbatim; bare slug for v4.5.0+ features, legacy `<NNN>-<slug>` form for v4.0–v4.4 features. Concrete examples: a v4.5.1+ phased feature with feature slug `billing` and a phase slug `storage-adapter` produces `[plan][specify] billing/storage-adapter`; the same feature on the M-prefixed legacy shape (phases created under v4.0–v4.5.0) produces `[plan][specify] billing/phase-2` for phase 2; a fully-legacy v4.0–v4.4 feature `004-billing` on M-prefixed shape produces `[plan][specify] 004-billing/phase-2` for phase 2. Both M-prefixed legacy variants — slug-only-feature + M-prefixed-phase (`<slug>/phase-<M>`) and fully-legacy (`<NNN>-<slug>/phase-<M>`) — carry phase position only, not the phase slug.

**Planning-quality gate** fires at the same gates as feature-level planning (after each Stage 2 / 3 / 4 / 5 write — Stage 3's on each write to the spec or the feature-level records), scoped to the phase folder. Findings semantics unchanged.

**Sister-branch awareness for per-phase planning.** Extend the multi-feature sister-branch awareness (see Stage 1) one level down: when running per-phase `/planning`, also scan sister per-phase branches `origin/feature/<slug>/phase-*` (the glob matches both slug-only `phase-<phase-slug>` and legacy `phase-M-<phase-slug>` shapes) for `[affects: phase-<phase-slug>]` entries (or legacy `[affects: phase-M]` entries) targeting this phase. If any are found, surface them as Clarify-stage context — the implementer of a sister phase may have logged a cross-phase touch-point that reframes this phase's plan.

After the sub-flow completes its Stage 5 (and the meta.yml `depends_on` update), `/planning` closes with the standard Planning retrospective + closing announcement. The developer can then invoke `/implement` against the phase's tasks file. Further phases are planned by re-invoking `/planning phase-<phase-slug>`, naming the next phase — bare `/planning` re-fires this sub-flow too, but with several phases still `planned` and unblocked it asks which one rather than picking (see *Phase resolution*).

---

## Stage 1: Clarify

**Mode classification — first mode-resolution action of Stage 1, before any Clarify question.** (The Stage 1 Entry checkpoint re-fire described below precedes mode classification on silent-Setup runs — checkpoint is a baseline-snapshot action, mode classification is the first work-shape action.) Classify the work into one of six modes. Detection is mostly mechanical (file-state + request-shape checks). When classification is ambiguous, default to `structural-restructure` and ask the human if they want a lighter path. Announce the chosen mode at the start of the invocation so the human knows which path is running: say in plain words what this run will do, and name the chosen mode with a gloss (*Plain language and length*, `.claude/ndf/ask-formats.md`); mention another mode only to offer it, as the ambiguous case above does. Where a mode below prints its announcement, use that text.

**Per-phase sub-flow takes precedence over the modes below.** Before evaluating the six modes, run the *Per-phase planning sub-flow* entry detection (see the *Per-phase planning sub-flow* section above). If the entry conditions hold (current branch resolves to a phased feature folder with at least one `status: planned` phase in `meta.yml`'s `phases:` array), dispatch to that sub-flow instead of the six-mode classification. The sub-flow is structurally implicit; it does not appear in the six-mode list, but it always wins when its entry conditions are met. Exception: if the developer's invocation explicitly signals a feature-level action (e.g., asking for an amendment via Mode 1 — of this feature or another — or asking to drop a phase or to take an in-progress phase's unstarted tasks out, Mode 4), honor the explicit intent and fall through to the modes below.

**Closed but not merged — resume (checked before Modes 1 and 2).** A feature or amendment that was closed on its own branch and not merged is resumed there, not amended. This check concerns only the feature or amendment the request names or implies (read as Mode 2 reads it); a request about other work falls through to the modes below, whatever branch you are on. If `origin` exists, run `git fetch --prune --tags origin` first; with no `origin`, or a failed fetch, read what is here and say so in the announcement. Then read only where you stand — the folder's location on this branch, the branch's name, the completion tag, and the feature's branch read with `git show <ref>:<path>` — never ancestry.

*The completion tag* means `feature-<slug>-complete`, with `<slug>` the folder's name. For a legacy `<NNN>-<slug>` feature, the pre-v4.5 `feature-<NNN>-complete` also counts. An amendment's tag is `feature-<slug>-amendment-<NN>-complete`. Mode 2 and the missing-tag rule below read the same forms.

- **A feature** is closed when its folder is under `.ndf/archive/<slug>/`. Its own branches are `feature/<slug>`, `feature/<slug>/integration` and `feature/<slug>/phase-*`. It is closed and not merged when its completion tag does not exist and either:
  - you are on one of its own branches and the folder is archived here; or
  - the folder has never been archived on this branch's line (`git log -1 --format=%h -- .ndf/archive/<slug>/` prints nothing), but its own branch carries it archived. Check `feature/<slug>/integration`, then `feature/<slug>`, each local and on `origin/`; `git show <ref>:.ndf/archive/<slug>/meta.yml` succeeds on the one that does. This applies whatever this branch holds under `.ndf/active/`. **First, if this branch has an upstream, run the same history read on it** (`git log -1 --format=%h @{u} -- .ndf/archive/<slug>/`). If it prints a commit, the feature was merged there and this branch is behind: **Halt** — *"`<branch>` is behind `origin` — `<slug>` was merged there. Pull it, then run `/planning` again."*
- **An amendment** is closed when its `meta.yml` reads `shipped`. It is not merged when you are on its branch `feature/<slug>-amendment-<NN>` and its tag does not exist. From any other branch a request names the parent feature, not an earlier amendment, so this applies only on the amendment's own branch.
- **The requested feature's slug under both `.ndf/active/` and `.ndf/archive/` on this branch** comes from a merge that kept both copies.
  - *Off the feature's and its amendments' own branches* (the base's planning-time copy beside the closed feature): the archive side is the feature's state. Remove each `.ndf/active/<slug>/` path whose twin exists under `.ndf/archive/<slug>/` (`git rm`). Commit it on its own as `[plan][correction] <slug>`, and say which paths in a ▸ Notify, before anything else in this run. If a path exists only under `.ndf/active/`, **Halt** naming each one: move it into the archive copy or delete it, then re-run.
  - *On the feature's own branch:* the archive side is the state (12j's resolution). **Halt** naming the `.ndf/active/<slug>/` paths: remove them, commit, then re-run.
  - *On an amendment's branch* (Mode 1 moved the folder out for it): the active side is the state. **Halt** naming the `.ndf/archive/<slug>/` paths: remove them, commit, then re-run.

To resume:
- **A feature not on this branch** — switch to the branch that carries it. With no local copy: `git checkout -b <branch> --track origin/<branch>`. With a local copy: `git checkout <branch>`, then, if `origin/<branch>` exists, `git merge --ff-only origin/<branch>`. If that cannot fast-forward, **Halt** naming both refs: the local branch and origin have diverged, so reconcile them, then re-run. Confirm the folder is under `.ndf/archive/<slug>/` on the branch you now stand on before any move. A dirty working tree gets Mode 1 step 5's Decision-request. A branch checked out in another worktree gets a **Halt** naming that worktree (`git worktree list`): run `/planning` there.
- **A feature** — `mkdir -p .ndf/active`, `git mv .ndf/archive/<slug>/ .ndf/active/<slug>/`, then set `meta.yml` `status: in-progress` and clear `shipped_at` (in-place edit).
- **An amendment** — set its `meta.yml` back to `status: in-progress` and clear its `shipped_at`. Remove what its close appended to the parent, so the next close writes them once:
  - its tier-1 bullet `(… a<NN>) — <amendment-slug>:` in the parent's `Changes since v1.0`;
  - its "what was amended and why" paragraph in the feature's `current-state.md`.

  If the feature folder is under `.ndf/archive/` (its ship archived it), `mkdir -p .ndf/active` and `git mv` it back, and set the parent's `status: amending`.

The request is then planned against the reopened folder:
- **A flat feature or an amendment** — added as tasks under Mode 4's bindings. If the added work changes the design, it gets the same `simplicity-challenger` + `plan-guardian` delta review as a K3 brief that reshapes a design (Mode 4).
- **A phased feature** — becomes a new phase. Add its entry to `meta.yml`'s `phases:` (`status: planned`, `branch: null`), then plan it with the per-phase sub-flow (a shipped phase is never reopened).

Commit the reopening — the moves, the status edits, the removed lines and any new `phases:` entry — as `[plan][correction] <slug>` before the planning work that follows. For an amendment whose branch has an upstream, push it (`git push`; with no `origin` skip it, and a failed push is said, not halted on). Otherwise the feature's close would still read the pushed `shipped` copy. The next close is a first close for a feature (no tag) and a re-closeout for an amendment, as always.

Announce it in one line before writing anything: *"▸ Reopening `<slug>` on `<branch>` — it was closed but never merged (no `<tag>` tag), so this work goes into it, not into a new amendment. If it was already merged, say so: I'll undo the reopening and open an amendment from the branch it was merged into."* An explicit request for a new amendment of a unit that is closed but not merged is answered the same way. An amendment starts from merged work, so the reopening comes first, and the redirect clause is the way out.

**Mode 1: `feature-amend` (explicit intent, takes precedence over auto-detection; the resume check above comes first).** The user invokes /planning with explicit intent to amend a previously-shipped feature (e.g., "amend feature billing-integration", "I need to add X to the shipped feature data-export"). Detection: the request names a specific shipped feature, OR the user passes an explicit amendment flag, OR the request describes refinement / bug-followup / extension of a feature whose folder lives at `.ndf/archive/<slug>/` (or legacy `.ndf/archive/<NNN>-<slug>/`), OR the request explicitly asks for an amendment of a feature whose folder is under `.ndf/active/` (one that has not shipped — step 1 opens it in place). The framework's response:
1. Move the feature folder: `.ndf/archive/<slug>/` → `.ndf/active/<slug>/` (`mkdir -p .ndf/active` first — on a project whose features have all shipped it does not exist, and `git mv` into a missing parent fails) (legacy: `.ndf/archive/<NNN>-<slug>/` → `.ndf/active/<NNN>-<slug>/` — both shapes coexist; resolve the actual folder name from the request). Update `meta.yml` to `status: amending`. **If the folder is already under `.ndf/active/`** (the feature has not shipped), leave it where it is and leave its `meta.yml` as it is — the amendment opens in place, and `/implement` ships it without archiving the feature. **If the feature's folder is in neither place on the current branch,** do not open an amendment. **Halt**: *"There is no `.ndf/active/<slug>/` or `.ndf/archive/<slug>/` on this branch, so `<slug>` can't be amended from here. Check the name; if the feature lives on another branch, switch to a branch that holds its folder and run `/planning` there."*
2. Determine the amendment number: the next sequential `a<NN>-<amendment-slug>` — one more than the highest `<NN>` among the amendment folders under `.ndf/active/<slug>/amendments/` and the feature's amendment branches, local (`git branch --list 'feature/<slug>-amendment-*'`) and on origin (`git branch -r --list 'origin/feature/<slug>-amendment-*'`, after `git fetch origin`); first amendment is `a01`. An amendment closed but not merged, or opened by a colleague from the base, has a branch but no folder here. With no `origin`, or a failed fetch, count local branches only and say so in the announcement. **Pad `<NN>` to 2 digits** (`a01`, `a02`, ..., `a99`) — the plan-check hook and `/implement`'s amendment-folder lookup both use 2-digit padding.
3. Surface a feature-slug validation step (see *Feature-slug validation* below). The amendment slug must NOT match the regex `.+-amendment-[0-9]+` (this keeps the plan-check hook's amendment-branch regex unambiguous).
4. Create `.ndf/active/<slug>/amendments/a<NN>-<amendment-slug>/` (empty). Then write the amendment's `meta.yml` (at `amendments/a<NN>-<amendment-slug>/meta.yml`) with the following shape:

   ```yaml
   status: in-progress
   created: <ISO date>
   parent_feature: <slug>
   amendment_number: <NN>
   amendment_slug: <amendment-slug>
   ```

   For legacy parent features, `parent_feature` keeps the original `<NNN>-<slug>` shape. Snake_case throughout — the same key names the migration spec writes in Step 7.4 and that `/implement` Step 12 reads/updates at amendment ship. This makes the amendment's state machine-readable for `/implement`'s close and for any tooling that needs to inspect amendment status.
5. Cut branch: `feature/<slug>-amendment-<NN>` (legacy: `feature/<NNN>-<slug>-amendment-<NN>`) — assume the user is on main or a clean working branch; if not, surface a Decision-request. The amendment branch is cut from the branch the user is on, so an amendment opened in place starts from the line that holds the feature's folder, and merges back into it.
6. Run the Pre-Clarify 4-artifact reconciliation (below) before any Clarify question.
7. Proceed through Stages 1-5 writing into the amendment folder (spec.md, design.md, tasks.md).

*Pre-Clarify 4-artifact reconciliation (feature-amend only).* Walk these in order, surface what needs updating, get human approval on the reconciliation plan before proceeding to Clarify. Paths show slug-only as primary; the framework resolves the actual folder name (slug-only or legacy `<NNN>-<slug>`) from the current branch/folder:
1. `.ndf/active/<slug>/feature.md` — does the amendment invalidate feature status, scope, or exit criteria? If yes, prepare to amend feature.md. (Note: the main spec.md body is never overwritten; only the `## Changes since v1.0` section is appended-to at amendment ship via tier-1 changelog-append.)
2. `.ndf/active/<slug>/current-state.md` — the surface-stability snapshot may be partially wrong. Identify what to update during the amendment work.
3. Feature-local `.ndf/active/<slug>/open-questions.md` and `.ndf/active/<slug>/open-questions-resolved.md` — entries marked RESOLVED during the original feature may be reopened or invalidated by the amendment. **In the other direction:** if an OPEN entry in `open-questions.md` describes the scope of *this* amendment (a feature's close-out often parks exactly this kind of follow-up as an open question), surface it as **Clarify seed context** — confirm or refine it with the human, ingest it as the amendment's starting problem-framing, and ask only the gaps rather than re-eliciting the scope from scratch. Match on the entry's *described scope* judged against the amendment request — **not** on any label convention or slug substring (a label/slug grep would recreate the pattern-match-without-read hazard the framework's cite-or-suppress work guards against). The surfaced entry is a hypothesis to confirm, never auto-locked fact; the human's approval of the reconciliation plan (above) is the gate. The `## Parked findings (planning-quality)` section at the bottom of the file is **out of scope for this scan** — those are record-consistency nits, never an amendment's problem-framing.
4. Feature-local `.ndf/active/<slug>/decisions.md` and `.ndf/active/<slug>/decisions-archive.md` — locked decisions may need amendment; missing amendments leave inherited decisions unchallenged. If the amendment changes a contract or invariant stated on a system-description page (a `Decided:` line names the decision behind it), name that page in the amendment's `## Description` — other features read it there.

**Mode 2: `feature-reopen` (auto-detected, takes precedence over Modes 3-6).** This is an auto-detected reopen path. Read `git tag --list 'feature-*-complete'` (the glob matches both `feature-<slug>-complete` and legacy `feature-<NNN>-<slug>-complete`) and list `.ndf/archive/`. If the feature named or implied by the request has its folder under `.ndf/archive/` on this branch, AND either its completion tag exists (the forms the resume check lists) or this branch is not one of the feature's own branches, this is a reopen. (Archived on one of its own branches with no tag is closed but not merged — the resume block above, not this mode.) The framework treats this as a `feature-amend` (same lifecycle as Mode 1) but the detection path is automatic rather than explicit — surface a Decision-request asking the user to confirm the implied feature identity and amendment slug before proceeding with the archive→active move. Once confirmed, proceed exactly as Mode 1.

*A missing completion tag (Modes 1 and 2).* When either mode proceeds on a feature archived on this branch, the branch is outside `feature/` and `hotfix/`, and no form of its completion tag exists (after the resume check's fetch), the feature was merged here without its tag. Place it:
- `git log --first-parent --diff-filter=A --format=%h -- .ndf/archive/<slug>/meta.yml | tail -1` gives the commit that brought the closed feature onto this line — the earliest such commit; a later one is an amendment's close returning the folder to the archive.
- If it prints one, `git tag feature-<slug>-complete <that commit>` (`<slug>` is the folder name, legacy `<NNN>-<slug>` included), then `git push origin feature-<slug>-complete`. With no `origin`, keep it local. A failed push also leaves it local — say so and carry on.
- If it prints nothing, or the resume check's fetch failed, place no tag and say so.

Name the tagged commit, or the reason for no tag, in the mode announcement. Only this feature is tagged; amendment tags are placed by whoever merges the amendment.

**Mode 3: `feature-create` (explicit or implied for a brand-new feature; the default for new work).** The user invokes /planning with intent to build a new feature (no existing feature folder, no amendment intent). Detection: the work doesn't match Modes 1, 2, 4, or 5; the user is on `main` or a clean branch; no existing `.ndf/active/<slug>/` matches the request. The framework's response:
1. Run Stage 1 (Clarify) to elicit the feature's identity (what it is, what it depends on, what success looks like). The Clarify pass populates feature.md.
2. v4.5.0+ assigns slug-only identifiers — no number-assignment step. The kebab-case slug is the canonical feature identifier; the framework does not assign or track a leading `NNN-` for new features. (Legacy `<NNN>-<slug>` features created under v4.0–v4.4 remain in place unchanged; the framework recognises both shapes side-by-side.)
3. Surface a feature-slug validation step (see *Feature-slug validation* below).
4. Create `.ndf/active/<slug>/`, write the initial `feature.md`, write the initial `meta.yml` (status: in-progress, created: ISO date, owner: git config user.name).
5. Cut branch: `feature/<slug>` from main (or from the user's current clean branch; surface a Decision-request if the working branch isn't clean).
6. Proceed through Stages 2-5 writing into `.ndf/active/<slug>/`.

The feature-create lifecycle composes naturally with worktrees — each worktree's `feature/<slug>` branch determines which feature folder is loaded.

**Feature-slug validation.** Three validation arms with different scopes — all fire before creating the feature folder or amendment folder, with per-arm Mode applicability documented below:

*Amendment-pattern rejection (Modes 1, 2, 3 — applies to the slug being requested, which is the new feature slug in Mode 3 and the new amendment slug in Modes 1/2):*
- If the requested slug matches the regex `.+-amendment-[0-9]+` (e.g., `004-import-with-amendment-2`, `data-export-amendment-1`), reject the slug with a Decision-request:
  > **Decision needed.** The requested slug `<slug>` matches the reserved amendment-branch regex pattern (`.+-amendment-[0-9]+`). This pattern is reserved to disambiguate amendment branches in the plan-check hook regex; a feature or amendment named this way would collide with the regex used by `/implement` to derive feature identity from the branch name.
  >
  > **Options:**
  > - **(A)** Choose a different slug. ← Recommended. Pick a name that doesn't contain `-amendment-<digit(s)>` in it.
  > - **(B)** Force the slug anyway. NOT recommended — `/implement`'s plan-check hook will misclassify the branch and refuse source/test writes.
  >
  > **Why (A):** The amendment-branch regex is a load-bearing invariant — the plan-check hook, the implement-time amendment-folder lookup, and the framework's classification of feature-vs-amendment branches all depend on `<slug>` not containing `-amendment-<NN>`. Slugs that collide with it produce silent classification failures.
  >
  > **Implications:**
  > - **(A):** I ask you for a new slug, then proceed.
  > - **(B):** I create the folder with this slug and warn you that `/implement` may halt with `branch-shape-mismatch`.
*Digit-prefix rejection (Mode 3 only — applies to new feature slugs at create time):*
- If the requested slug matches the regex `^[0-9]+-` (e.g., `004-billing`, `12-import`), reject the slug with a Decision-request. A slug-only v4.5.0+ feature folder named `004-billing` would be textually indistinguishable from a legacy v4.0–v4.4 feature folder `.ndf/active/004-billing/` (which exists as `<NNN>-<slug>` with `NNN=004` and `<slug>=billing`). The framework cannot disambiguate the two on disk. The decision-request: **(A) Choose a different slug.** ← Recommended. Pick a slug that doesn't start with `<digits>-` (e.g., `billing` instead of `004-billing`). **(B) Force the slug.** NOT recommended — the slug-uniqueness invariant breaks and future operations on this feature may collide with hypothetical legacy features.

*Slug-uniqueness check (Mode 3 only — applies to new feature slugs at create time):*
- Check slug uniqueness against both folder shapes side-by-side. For each *top-level* folder under `.ndf/active/` and `.ndf/archive/` (do NOT recurse into `amendments/` subfolders — amendment slugs are scoped to their parent feature and are not part of the global feature-slug namespace), extract the slug portion by stripping any optional leading `[0-9]+-` prefix (this widens the check to cover both v4.5.0+ slug-only folders like `.ndf/active/<slug>/` and legacy v4.0–v4.4 folders like `.ndf/active/<NNN>-<slug>/`). Compare each extracted slug against the requested slug; if a match is found in either shape, surface a Decision-request asking the user to disambiguate. If the slug is unique across both shapes, proceed.

*Modes 1 and 2 skip the digit-prefix rejection and slug-uniqueness check* — both modes operate on an existing feature folder (the parent feature being amended or reopened), so neither check applies to the parent slug. They DO apply the amendment-pattern rejection above to the new amendment slug being requested.

**Mode 4: `scope-correction` (auto-detected from request shape).** The human is correcting an existing plan or setup artifact, not writing new code (e.g., "the spec says X but should say Y," "remove this requirement," "rephrase the design," "tighten this Key rule," "fix this Framework-trust entry"). Verify by confirming the work touches only files under `.ndf/` (the system map and its pages included) or the foundation documents (`CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`) and completes in this single /planning session. Lightweight path: in-place edits to existing artifacts, one `decisions.md` audit entry at the feature level (`.ndf/active/<slug>/decisions.md`). A correction to the map or a page runs `sh .claude/ndf/architecture-check.sh` and fixes every finding on the files it edited before its commit; when that finding is the map's 200-line ceiling, restore the files this correction edited and stop with **■ Halt**: *"This correction would leave the system map (`.ndf/project/architecture.md`) over its 200-line limit, so it can't be made as a quick fix; nothing was changed. On `<the branch features merge into>`, run `/planning write the system description from the code`, finish that feature with `/implement` and merge it, then ask for this correction again."* When the System map limit check at Setup entry printed its merge notice, the halt says instead: *"This correction would leave the system map (`.ndf/project/architecture.md`) over its 200-line limit, so it can't be made as a quick fix; nothing was changed. `<main>` already has a map within the limit that this branch has not merged yet: <merge-down> — if a merge stops on a conflict in the map, keep the version being merged in — then ask for this correction again."* — `<main>` and `<merge-down>` filled as that check fills them. Skip the full Stage 1-5 walk. Because this path skips the Clarify walk, the grounding disciplines still bind what you write into the corrected artifact: cite any internal data-structure claim to its authoritative source, ground any claim about what was decided, deferred, deliberately removed, already rejected, or what a guard exists for in the `.ndf/` records (see `.claude/ndf/investigating.md`), and re-open any source-code citation carried from an earlier context, writing it back as a durable handle rather than a line number (line numbers drift); any value you state about a supplied reference, in an annotation or a criterion, follows Stage 4's *Verification ground truth* rule for such values; and a load-bearing premise about how the project's own system behaves follows Stage 3's *Probe-before-pin (load-bearing own-runtime behaviour)* — any size, colour, spacing or position you write about something on one of the project's own pages included: it is read from the running page, never from the code that produces it; a `VERIFY-AT-IMPLEMENT` tag it leaves goes into the entry of each task this correction adds or touches that depends on it. Planning-quality fires automatically (per the Planning-quality gate rule) since the edited paths are in its scope. Announce, and whether to wait depends on where the correction lands:

- **Inside one task list's folder** — apart from the audit entry in the feature's `decisions.md` and the parked-findings section of its `open-questions.md`, every file the correction will edit sits directly in one folder under `.ndf/active/` that has its own `tasks.md` — a flat feature's folder, or one phase or amendment folder — and not in a subfolder of it. Do not wait for confirmation. Post this **▸ Notify** and carry on: *"▸ Correcting [feature]'s plan in place — a scope-correction, which fixes the plan rather than starting new work, so there is no full planning pass. Editing [files]; the reason goes into that feature's decision log (`decisions.md`). [Adding [count] task(s) — one line each; resume at task [task].] Proceeding."*
- **Anything else** — a foundation document, anything under `.ndf/project/`, a feature-level file of a phased feature or amendment (such as `cross-phase.md` or `feature.md`), or a plan with no `tasks.md` yet: announce and wait: *"This is a scope-correction — a fix to the existing plan, not new work: I'll edit [files] in place and record the reason in the decision log (`decisions.md`). Confirm or reply with corrections."*

If a correction that did not wait turns out to need any other file not directly in that folder (the audit entry in the feature's `decisions.md` and the parked-findings section of its `open-questions.md` aside), stop before editing it and post the confirm above for the widened set. Every gate in this mode still fires and stops where it says, and anything the request or brief leaves for the human to decide — splitting work into a separate feature, phasing it, re-deciding a verification move, or an ambiguity you cannot resolve — is asked before continuing.

When you did not wait, the human's go-ahead is their next move — invoking `/implement`, or telling a halted `/implement` session to resume — so end the correction with a closing turn and stop; never invoke `/implement` or resume a halted run yourself. Open the closing turn with: **What I need from you:** check what changed above and reply with anything wrong — running `/implement`[, or telling the halted `/implement` session to resume,] is your go-ahead. (Keep the bracketed part only when the correction came from a halted `/implement` session.) In *What happens next*, name the task to resume at, and say plainly if it is not the first unfinished task, so the human names it when they run `/implement`. `Next:` is `/implement`. If the human replies with something wrong, revise the correction here — its gates fire again — and post the closing turn again.

**Mode 4 covers in-flight features, including task additions.** A correction arriving from `/implement`'s K3 rung — work the plan does not contain, discovered while building it — lands here with a packaged brief. Mode 4 may add tasks to the existing task list; the "not writing new code" boundary holds: tasks are plan artifacts, and Mode 4 writes plans, never code.

Bindings on an added task — all four, no exceptions:

- **It walks the Stage-5 per-task disciplines.** Class declaration and `Reviewers (declared)`, full-run simulation at its boundary (*Simulate the full run at each task boundary*), the cross-task contract check, its traceability rows, and the parked-line carry (*Carry parked lines into the tasks that restate them*). A task added here is not a lesser task; it enters the same queue and gets the same dial.
- **Append-only, next-sequential numbering. Renumbering a task with a landed commit is prohibited.** Numbers are keys, not labels: they key the implementer's idempotency grep, the `reviewer-set-<slug>-task-<M>.log` filenames, and crash-resume. Renumbering silently breaks all three at once — and the breakage surfaces as a task that re-runs or a resume that lands on the wrong entry, long after the renumber.
- **Commit prefix `[plan][correction] <slug>`** — so an in-flight correction is distinguishable in history from original planning.
- **It reports back with a resume point.** The brief named a task to resume at; the correction's close names it again.

**The Stage-4 security screen fires here too.** If an added task, or a design edit made under this mode, names any screened surface — authentication or authorization, credential handling, session handling, tenant / user / data isolation, or an endpoint consuming user-controlled input — dispatch `security-reviewer` on the delta before the correction closes, with the design-review briefing from Stage 4, in the same fan-out as the correction's planning-quality run (*One fan-out per correction*, in the Planning-quality gate rule). **This is load-bearing, not tidiness:** work discovered mid-implementation is exactly where a security-shaped design lands, because the thing that revealed it was the code. Mode 4 skips the Stage-1-5 walk, so without this the correction reaches code having met the security screen at neither altitude — and "sr fires at both altitudes" would hold for greenfield tasks and quietly fail for every in-flight one, which is the majority shape for this kind of finding.

**A K3 brief that reshapes a design runs `simplicity-challenger` + `plan-guardian` on the design delta before the correction closes.** Mode 4's lightweight path skips the Stage 1-5 walk, and Stage 4 is where the design fan-out normally lives — so without this, the reshape would reach code having met no design reviewer at either altitude. That would leave **K3 reviewed less than K2**, whose design-shaped corrections keep their delta review inline at `/implement` — the more severe rung getting the lighter gate. Dispatch the two on the delta (not the whole design), in the same fan-out as the correction's planning-quality run and the security screen when it fires (*One fan-out per correction*, in the Planning-quality gate rule), and Ask only on a CONCERN from either of the two not tagged LOW or a TENSION, exactly as K2's design-shaped path does; list any LOW in this run's artifact summary. This fires only for a K3 brief that reshapes a design; an ordinary Mode-4 wording correction is unaffected and keeps the lightweight path.

**A correction that touches more code looks up its records first.** When a correction touches — edits, or changes what the plan does to — an existing symbol or file that the impact analysis's `Names searched:` does not hold (a spec with no such line holds none), add that name's sites and records there (Stage 2: *Ground the affected-site list in a search, not memory*, then *Look up the feature's records for the same names*) and answer each record as that rule says, in the same write as the correction, before its planning-quality run and any delta review it draws.

**Precedence:** the K3-brief case joins the *Per-phase planning sub-flow* precedence exceptions — an explicit K3 brief for an in-flight phased feature is honoured as an explicit intent signal rather than being captured by the sub-flow's entry detection.

**Dropping a planned phase (Mode 4, phased features).** When a phase in `meta.yml`'s `phases:` will not be built — the work went elsewhere, or the plan outlived reality — the human can take it out of the feature's plan. This is a correction to feature-level files, so announce and wait for confirmation.

**Where a phase's state lives.** A started phase's state lives on its own branch: the phase-start and every task close-out are committed there and reach the integration branch only at phase close. On the integration branch, a started phase still reads `planned`. So, if `origin` exists, `git fetch origin` first, then look for the phase's branch (`feature/<slug>/phase-<phase-slug>`, legacy `phase-M-<phase-slug>`) locally and on origin, and read the phase from it (`git show <ref>:<phase-folder>/tasks.md`).

**Which phase can be dropped.** A phase with no branch anywhere can be dropped. So can a phase whose branch carries no commit beyond its phase-start (`git log <integration-or-base>..<ref>` shows only that): nothing was built. The confirm then names the branch, and its `owner:` if that is not you, and says it will be deleted locally and on origin. A phase whose branch carries any other commit has work on it. It is finished, or closed on what is built — see *The in-progress exit*.

**The drop: one correction, committed on the integration branch** (or, if there is none yet, the branch that holds the feature):
- Set the entry's `status: dropped`, with `branch:` cleared. Its folder, if planning artifacts exist, stays as the record.
- Take the phase's share out of the feature's cross-phase artifact — its scope, its `### Success criteria`, and the parts of its `## Design` only this phase needed. That is `cross-phase.md`, or the feature-root `spec.md` and `design.md` on a feature that predates it. This keeps the feature's close from reviewing or verifying what was never built.
- Settle every open entry tagged for the phase — `[affects: phase-<phase-slug>]`, or legacy `[affects: phase-M]` / `[affects: phase-M-<phase-slug>]` — in `open-questions.md` and `decisions.md`, a check carried to this phase included. Move it to a remaining phase, carry it with the roadmap entry below, or close it as dropped with the phase.
- Write one `decisions.md` entry naming the phase, the reason, and where the work went.
- If the human still wants the work, add an `## Upcoming` entry to `.ndf/project/roadmap.md` — it becomes a feature of its own.
- For every phase not yet shipped that depends on the dropped one, ask in the same correction:
  - a `planned` dependent: drop it too, or remove the dependency;
  - a dependent with work built: remove the dependency.

  Removing it edits both `meta.yml` `depends_on` and the dependent's `design.md` `**Depends on:**` line, which `/implement` reads at phase entry.

Commit as `[plan][correction] <slug>`. A drop is not reversed by flipping the status back: work that is wanted again is planned as a new phase or a new feature.

**The in-progress exit, committed on the phase branch.** A started phase that will not be finished is closed on what is built. Read it from its phase branch and make the correction there, so `/implement` on that branch sees it. It takes out:
- the unstarted tasks;
- the phase-spec requirements and success criteria they served;
- the parts of the phase's `design.md` only they needed;
- their share of the cross-phase artifact.

It settles the phase's `[affects:]` entries for the removed work, as a drop does, writes the same "where the work went" entry and optional roadmap entry, and commits as `[plan][correction] <slug>`. Then `/implement` on the phase branch closes the phase.

**A started phase whose branch no longer exists** (its work was merged into a base branch and the branch deleted — the phase may be unfinished, or finished but never closed):
1. If there is no `feature/<slug>/integration`, create it from the branch that holds the feature and push it with `-u`. Record in `decisions.md` which branch it was created from: the feature's close merges back into it.
2. Cut `feature/<slug>/phase-<phase-slug>` (legacy `phase-M-<phase-slug>`) from the integration branch, and push it with `-u`.
3. If the phase won't be finished, make the in-progress exit's correction on that branch.
4. Run `/implement` there. With every task COMPLETE, it goes straight to phase close.

Once the integration branch exists, every later correction to the feature is committed on it.

**When the feature closes as built.** When no phase is left `planned` or started, and at least one phase is `shipped`, the feature closes as built. `Next:` is `/implement` on `feature/<slug>/integration`. If that branch does not exist, say in the closing turn to create it as in step 1 above.

**When nothing shipped.** If every phase is dropped and none shipped, nothing was built, and the feature is discarded, not closed. With typed confirmation ("Type 'discard' to confirm"):
- delete its integration and phase branches, locally and on origin;
- on the branch that holds the feature, `git rm -r` its folder;
- write why in the commit message body, so the reason outlives the folder;
- commit as `[plan][correction] <slug>`.

**Amendments are the post-ship path** (Modes 1/2); an amendment named on a feature still in `.ndf/active/` is opened in place (Mode 1 step 1). This adds no seventh mode.

**Mode 5: `S-collapse-auto` (autonomous end-to-end run for narrow code work).** Skip this mode if Mode 1, 2, or 4 detected. Otherwise: when you foresee **no plan-guardian, simplicity-challenger, or security-reviewer trigger** on the work — walk the trigger table in `/implement` Step 8.1: no signature change on an existing public symbol, no new public symbol / module / dependency, no new abstraction or pattern file, and none of the security surfaces — **and** you hold a single confident interpretation of what to build, propose this mode. The framework still creates a feature folder (`feature-create` lifecycle) — S-collapse-auto is a depth/pacing decision, not a folder-shape decision.

Eligibility keys on **foreseeable reviewer triggers**, not on the shape of the edit. This deliberately admits the small *behavioural* fix — a changed condition, a corrected default, a fixed off-by-one — which is the dominant real-world shape. What it does not admit is anything that trips a reviewer, however few lines it is.

**Security-tripped work is never eligible, however narrow.** If the work names or touches any surface on the Stage-4 security screen — authentication or authorization, credential handling, session handling, tenant / user / data isolation, or an endpoint consuming user-controlled input — Mode 5 is off the table. Route to Mode 6, or to a Stage-1 run-through if the goal is clear: both keep the Stage-4 design fan-out (where the security screen fires) and the blocking Stage-5 review, which are the catch. A small security change is precisely the shape that must not be fast-pathed.

The upfront Decision-request below remains the load-bearing safety net: eligibility is a judgment, and the human sees the proposed mode before the run starts.

Announce upfront using the decision-request format (per `.claude/ndf/ask-formats.md`). Required content: the interpretation, the planned writes (spec + design + task entries — show the actual text), the planned code change (symbol-level sketch). The collapse of Research does not lift Stage 3's *Probe-before-pin* rules: read any size, colour, spacing or position those planned writes state about one of the project's own pages from the running page before you compose this request, and ask any owner measurement it needs first. Wait for human confirmation. On confirm, run end-to-end without intermediate human gates:
- Assign the kebab-case slug (per feature-create lifecycle); apply the feature-slug validation.
- Skipped Clarify (confidence asserted upfront and confirmed)
- 3-line spec → `.ndf/active/<slug>/spec.md`
- 1-line design, with its one-line `## Description` → `.ndf/active/<slug>/design.md` (Research collapses into Design here — log `Research collapsed: S-collapse-auto (narrow change, single confident interpretation)` at the top of `design.md` per Stage 3)
- 1 task entry → `.ndf/active/<slug>/tasks.md`
- Sweep all of `.ndf/` for any old-identifier references; update where found in the same commit
- Invoke `planning-quality` once on the writes; HIGH, CRITICAL or DECISION-CONFLICT halts and switches the run to interactive
- Hand off to /implement (red-green-refactor, reviewer fan-out, auto-fix bound, framework checkpoints hold throughout)
- Append a feature-local `decisions.md` entry titled `## [YYYY-MM-DD] — S-collapse-auto: <change description>` with the author marker `**Author:** /planning (<git config user.name> session)` per the agent-author rule in the decisions.md entry format
- Artifact summary at the end (per the artifact-summary rule already in this command)

If a framework checkpoint fires (`planning-quality` HIGH/CRITICAL/DECISION-CONFLICT, /implement halt) or mid-run ambiguity surfaces while reading the codebase, drop to interactive at that point and continue with normal human pacing — no full restart.

**Mode 6: `structural-restructure` (default).** Full Stage 1-5 walk with normal human pacing (Clarify Q&A, Specify with planning-quality + human review, Design with planning-quality + human review, Tasks with pre-Tasks checkpoint). All work that doesn't qualify for Modes 1-5 routes here. This is the default mode for medium-and-larger work and for any case where Modes 1-5 don't cleanly apply. The mode itself uses the `feature-create` (or, for amendments, `feature-amend`) folder lifecycle — `structural-restructure` describes the *pacing depth* of the planning walk, not a separate folder shape. The per-stage human reviews here are subject to the Stage 1 pacing fork — on a clear goal the human confirms, they collapse to ▸ Notifies (a run-through), with the automated gates and the blocking Stage 5 final review as the catch.

---

**Entry checkpoint (Stage 1 re-fire).** If Setup was a silent no-op (every Setup Step's artifact already established), repeat the top-of-file Entry checkpoint here, before any mode-specific action (Clarify, in-place edits, or 4-artifact reconciliation). If Setup walked any Step this invocation, the checkpoint already fired at Setup entry — skip this re-fire.

**Inputs:** Human request, CLAUDE.md, `.ndf/project/project.md` (if it exists), the system map `.ndf/project/architecture.md` (if it exists), and the pages under `.ndf/project/architecture/` for the parts the request touches — never the whole description. The map names each part and links its page; a part with no page carries its contracts in its map entry.
**Outputs:** Clarified problem statement, decision classifications (Locked/Deferred/Discretionary), feature.md (for `feature-create` and `feature-amend`), `docs/references/` (if stack research needed).

Before writing anything, make sure you understand the problem. Ask the human
Socratic clarifying questions — one at a time, not a barrage. The goal is to
surface hidden assumptions, unstated constraints, and ambiguous requirements
before they become spec errors.

Questions to consider (ask only those that are genuinely unclear):
- What is the actual problem? (Not the solution the human has in mind —
  the underlying problem.)
- Who experiences this problem and when?
- What does "done" look like? How would we know this works?
- What is explicitly out of scope?
- Are there existing patterns or prior art in this codebase we should follow?
- What are the constraints we need to respect?

As decisions are made, classify each one:
- **Locked** — non-negotiable, will not change (e.g., "must use BigQuery").
- **Deferred** — will decide later when we know more (e.g., "caching strategy TBD"). Every Deferred decision must have a corresponding entry in the feature-level `.ndf/active/<slug>/open-questions.md` using the entry template. If the deferred question genuinely spans features, it goes to `.ndf/project/project.md`'s `## Open questions (cross-feature)` section instead (*Decisions that bind beyond this feature*, Stage 4).
- **Discretionary** — Claude can decide during implementation (e.g., "naming conventions").

Note these for inclusion in the spec (Stage 2) so they survive context clears.
Locked decisions are constraints. Deferred decisions become open questions.
Discretionary decisions are delegated — Claude picks the approach and the
reviewer agents validate it.

**Conversational discipline during Clarify.**
- Challenge the human's framing before accepting it. If they arrive with a
  solution, ask what problem it solves — the underlying problem may suggest
  a different approach.
- Push back when requirements are vague. "It should be fast" is not a
  requirement. "Response time under 2 seconds at p95" is.
- When scope grows across exchanges — new requirements appearing, "oh and
  also..." additions — name it explicitly: "This is expanding the scope
  beyond what we started with. Should we include this, or is it a separate
  piece of work?"
- Don't ask all clarifying questions at once. Ask one, listen, follow up.
  A barrage of questions gets shallow answers.
- When you and the human disagree, state your reasoning clearly rather than
  deferring. The human makes the final call, but they make a better call
  when they've heard a genuine counterargument.

**Cite-or-suppress for cross-phase / cross-feature dependency claims.** When a
Clarify question or a decision-request premise asserts that one phase or
feature *depends on*, *consumes*, or is *constrained by* another, cite the
artifact that pins the relationship — for a cross-phase claim, the feature's
`cross-phase.md` `## Design` section or the consuming phase's `design.md`
`**Depends on:**` line; for a cross-feature claim, the consuming feature's
`feature.md` `**Depends on:**` line, the system map or the page of the part
that carries the relationship, or the other feature's
`spec.md` / `design.md` — by named section. You cannot cite what you
have not read: read the cross-phase / cross-feature artifact before claiming
the relationship; never infer a dependency from a shared word in two titles.
If no pinning source exists, do not present the dependency as established —
drop it, or surface it explicitly as an unverified hypothesis to confirm
(e.g., "two phases share the term *X*; this may be a dependency, but I find no
contract in `cross-phase.md` — confirm?"). A human-stated dependency is itself
a valid source — cite the human's decision. This fires only when you are about
to assert such a dependency; it stays silent on every other Clarify question.
(Same shape as Stage 5's Spec-the-wire rule, applied to cross-phase / feature
claims instead of external-API mocks.)

**Cite-or-suppress for internal data-structure claims.** When a Clarify
question or a decision-request premise asserts as established fact that an
internal data structure exists, does *not* exist, or has a particular shape —
a table, column, field, index, enum, type, or message/record contract, or the
*absence* of one — cite the authoritative internal source that defines it: the
schema, migrations, type / interface definitions, an IDL / contract file, or
the data-access layer, by named symbol. You cannot cite what you
have not read, and a single partial read of one model or data file is not the
authoritative source — read the definition before stating the fact. If you
cannot cite it, do not present it as established: downgrade it to an explicit
hypothesis to confirm (e.g., "I did not find a per-day table for <X> in
<source>; is there one, or should the plan assume its absence?"). An
absence claim needs the same grounding as an existence claim — "there is no
such table" is a hard fact about the source, not a safe default. This fires
only when you are about to assert such a hard fact about the system's own
internal data structures; it stays silent on every other Clarify question.
(Same self-enforcing shape as the cross-phase rule above and Stage 5's
Spec-the-wire rule, applied to internal data-structure facts.)

**Source-code citation freshness.** A carried-forward source-code reference is
a claim about where code lives *now*. A reference arriving from an earlier
session, a subagent context, or a reviewer's report is presumed stale: before
writing it into any planning artifact — a Clarify answer, `design.md`,
`decisions.md`, `tasks.md`, or a scope-correction edit — re-open the source and
confirm the cited symbol still resides there, then **write it as a durable
handle — the symbol name, signature, or heading — never as `<path>:<line>`**
(per *Two authoring rules* above). A reviewer's `file:line` evidence anchor is
correct in its report and becomes a durable handle when it enters a record;
converting it is the author's job here. Same self-enforcing shape: you cannot
confirm a location you have not re-opened. (This is the citation-level
mirror of the baseline-freshness check below, which guards the `.ndf/project/`
baseline; this guards the source references you write into the plan.)

**Pre-existing artifacts as prior art.** When /planning starts with any
pre-existing artifact visible — a prior planning attempt, inherited notes,
a linked design doc, or decisions carried forward from an earlier feature —
treat it as prior art: evidence and hypotheses to test during Clarify, not
pre-filled stage answers. The more complete and authoritative the artifact
looks, the stronger the pull to skip stages; that pull is the risk signal,
not a green light. Run the stages anyway — re-running them against the same
artifact will surface structural gaps the artifact already baked in.

**Developer-supplied reference material becomes an acceptance reference.** When
the developer hands you concrete material that expresses intent about the end
result — a mockup, an example output, a sample payload, an existing or legacy
artifact, a reference implementation — treat it as a candidate **acceptance
reference**, not a passing mention. Carry it into the spec's acceptance criteria
and resolve it at Stage 4 (Design) into a first-class reference plus a
binding-vs-incidental annotation (what to reproduce, what to ignore — see
*Verification ground truth* at Stage 4), so it survives into `/implement` rather
than evaporating between stages. A value a criterion states about the material
(a colour, a size, a wording) follows that Stage 4 rule from the moment it is
written; a size, colour, spacing or position of something on one of the project's own pages
follows Stage 3's *Probe-before-pin (load-bearing own-runtime behaviour)* the same
way, material or not. This is distinct from *building from old code*
(which the framework discourages): the material constrains the *result*, not the
implementation path. Fires only when such material is actually supplied; silent
otherwise.

**Baseline freshness check (multi-feature / multi-developer projects).** Before any Clarify question, run `git fetch origin main` and diff `.ndf/project/` between your current branch and origin/main:

```
git fetch origin main
git diff --stat origin/main -- .ndf/project/
```

If the diff is non-empty, a sister feature has merged changes to `.ndf/project/` since this branch was cut. Merge or rebase main into the current branch before continuing — your baseline (project.md, the system map and its pages, roadmap.md, conventions.md, testing.md) was stale, and a spec written against the stale state will be silently anchored on a dead surface. Pay particular attention to the pages of the parts this feature touches and to project.md's `## Open questions (cross-feature)` section — they may carry constraints relevant to this feature. After merging, re-read the affected files; treat any conflict as new context for Clarify, not just a mechanical resolution. Skip this check only on greenfield single-developer projects where the planner is the only person committing.

**Sister-branch awareness (multi-feature projects).** If other feature branches are active (`git branch -r --list 'origin/feature/*'`, minus every branch of the current feature — `origin/feature/<slug>` and everything under `origin/feature/<slug>/`), note them — the implementer of any sister feature may have logged `[affects: feature-<slug>]` entries that you'll need to address during this Clarify. Don't read them yet (that's /implement Step 1 territory), but flag in your head that they exist; if a Clarify question hits an area you suspect a sister feature has touched, jump to the sister branch's feature-level `decisions.md` and `open-questions.md` under `.ndf/active/<other-slug>/` (and `.ndf/project/project.md`'s `## Open questions (cross-feature)` section) and search for `[affects: feature-<slug>]` plus body-mentions of the current feature identifier. Tag shapes: new entries use `[affects: feature-<slug>]`; legacy entries may carry `[affects: feature-<NNN>-<slug>]` or `[affects: feature-<NNN>]` — both shapes remain valid and should be picked up by substring-matching the current feature's `$FEAT` (the branch's second segment verbatim) inside the tag. Late discoveries from sister features often reframe Clarify questions — better to surface them now than re-litigate after Stage 5.

**Stack documentation priming.** Before leaving Clarify, use Context7 to pull the current documentation for every major dependency
this work will touch — the project's core stack (listed in CLAUDE.md) plus
any libraries specifically relevant to this feature. If Context7 is unavailable
or returns incomplete results, fall back to official documentation via web
search and note the gap in `docs/references/` so subsequent sessions know which
dependencies need re-checking. Scan for API changes, deprecations, or
capabilities that differ from what you expect based on training data. If
anything affects feasibility or approach, surface it now. If a dependency's behavior
is non-obvious or recently changed, summarize the key findings in
`docs/references/<dependency-name>.md` so subsequent sessions don't need to
re-fetch the same information.

**Existing-codebase orientation.** When the work modifies an existing system (not a fresh project), run a feature-scoped codebase orientation before leaving Clarify. Read `.ndf/project/conventions.md` for the project-wide patterns (Setup Step 3 established it). Then spawn a subagent to map the *specific* parts of the codebase this work touches: folder structure, naming patterns, error handling, data access, test fixtures and style — at the scope of the modules in play, not project-wide. The goal: before writing a spec, you should be able to describe how the existing codebase handles the concerns this work touches. If you can't, you haven't oriented enough. If the orientation surfaces conventions not captured in `.ndf/project/conventions.md`, note them in the spec's Assumptions section; the next Setup pass folds them in.

**Load-bearing assumptions (M+ only).** Before closing Clarify, ask the human: "What evidence would change our minds about this approach? What's the assumption that, if wrong, breaks everything?" This is a short pause that surfaces the kind of assumption that — when wrong — produces a nightmare scenario. Log the answer in the spec's Assumptions section.

**Gate:** Stop when you can explain the problem, success criteria, and
constraints back to the human and they agree — and you have confirmed the
stack documentation matches your assumptions. Only then proceed to Specify.

If the human arrives with a clear, well-scoped request and the answers to
the above are obvious — this stage takes 30 seconds. Don't make it
ceremonial. The point is to catch the cases where it's *not* obvious.

**Pacing — offer a run-through when the goal is clear.** The Gate above is also the pacing fork. When the goal is clear enough to explain back, the human agrees, and you hold a *single confident interpretation* of what to build, offer to run the rest of planning through in one pass rather than stopping for sign-off at every stage. This generalizes Mode 5 (`S-collapse-auto`) from narrow code to any clear goal: the artifacts stay full-depth; only the per-stage human stops are removed. If the work already routed to Mode 5 at mode classification, it runs there — do not also offer a run-through here; this fork is for clear goals that did not take Mode 5's compressed path.

Ask once, upfront, with this printed Decision-request, shown in the conversation's language — printed text with nothing to fill (`CLAUDE.md` *Shapes*):

> **Decision needed.** The goal looks clear — run Specify → Research → Design → Tasks through in one pass and bring you the finished plan, or walk it stage by stage?
>
> **Options:** **(A)** Run it through ← Recommended. I proceed on my own judgment and stop only for a real decision or a quality flag. · **(B)** Walk it stage by stage — I pause for your sign-off after each stage.
>
> **Why (A):** the goal is unambiguous, so per-stage sign-off is ceremony; the automated gates and a final plan review still catch problems.
>
> **Implications:** **(A)** you see one finished plan (plus any decision that comes up mid-run); **(B)** you see and approve each stage.
>
> **Context (default: include).** Both paths run the same stages at the same depth with the same automated gates (planning-quality; the Design reviewer fan-out); the only difference is whether I stop for your approval between stages.

**On (A) — run-through.** Proceed through Stages 2-5 without stopping for per-stage human approval: do each stage's full work, fire its automated gate, and on PASS post the stage's artifact summary as a **▸ Notify** (proceeding) instead of waiting. **Drop to interactive** — stop and Ask/Halt exactly as the interactive path would — the instant any of these fires: a `planning-quality` HIGH, CRITICAL or DECISION-CONFLICT, an unresolved CONCERN from any *other* reviewer (a parked `planning-quality` MEDIUM is not one — it satisfies the gate; nor is a LOW from `simplicity-challenger` or `plan-guardian`, which is listed, never fixed), a TENSION, a supersession of a logged decision, a genuine structural or scope decision that is the human's to make (e.g., the Stage 5 phasing choice, or a split-into-siblings call), or an ambiguity you can't resolve from the codebase. A run-through removes per-stage *review sign-off*, never a real decision the human must make. Every run-through still converges on the **Stage 5 final review** (blocking in both paths) — the human's guaranteed look at the complete plan before `/implement`.

**On (B), or if you do not hold a single confident interpretation:** walk the stages interactively as written below.

## Stage 2: Specify

The spec is the contract between the human's intent and the agent's implementation.
Without it, "done" is undefined and review has no anchor.

**Inputs:** Clarify decisions (Locked, Deferred, Discretionary), `.ndf/active/<slug>/feature.md`, `docs/references/` if populated.
**Outputs:** `.ndf/active/<slug>/spec.md` (or `.ndf/active/<slug>/amendments/a<NN>-<slug>/spec.md` for amendments)

**Feature-branch check — before any spec write.** Run `git -C "$CLAUDE_PROJECT_DIR" branch --show-current`. If the user is on any branch that doesn't match one of `feature/<slug>`, `feature/<slug>-amendment-<NN>`, `feature/<slug>/phase-<phase-slug>` (legacy: `feature/<slug>/phase-M-<phase-slug>` for features whose phases were created under v4.0–v4.5.0), a phased feature's integration branch `feature/<slug>/integration`, or `hotfix/<slug>` (or their legacy `<NNN>-<slug>` feature variants), surface a Decision-request:

> **Decision needed.** You're on `<branch>`; planning artifacts produced by Stages 2-5 (spec, design, tasks) should land on the matching feature branch.
>
> **Options:**
> - **(A)** Create the appropriate feature branch now and switch to it. ← Recommended. For new features: `feature/<slug>` (the slug is the kebab-case identifier assigned in Mode 3 / `feature-create`); for amendments: `feature/<slug>-amendment-<NN>` (the NN is the amendment number assigned in Mode 1 / `feature-amend`). Tell me which case applies; I'll run the git commands.
> - **(B)** Continue Stage 2 on `<branch>`. You'll need to create the feature branch and rebase planning artifacts before `/implement` can run.
>
> **Why (A):** `/implement` enforces a feature-branch (or per-phase-branch, or amendment-branch, or hotfix-branch) requirement on source/test writes via the plan-check hook; landing planning artifacts on the feature branch directly avoids a rebase later.
>
> **Implications:**
> - **(A):** I run `git checkout -b feature/<slug>` (or the amendment variant) and proceed with Stage 2 on the new branch. Planning artifacts land where `/implement` expects them.
> - **(B):** I write the spec/design/tasks on `<branch>`. Before you invoke `/implement`, you must create the feature branch and either rebase or cherry-pick the planning commits onto it.
>
> **Context.** Stage 2 (Specify) is about to write the spec. `/implement`'s plan-check hook (`.claude/hooks/plan-check.sh`) requires a `feature/<slug>` shape, a `feature/<slug>/phase-<phase-slug>` shape (the per-phase branch inside a phased feature; legacy `feature/<slug>/phase-M-<phase-slug>` for features whose phases were created under v4.0–v4.5.0), a `feature/<slug>-amendment-<NN>` shape, or a `hotfix/<slug>` shape for source/test writes (legacy `<NNN>-<slug>` feature variants are also accepted; `fix/<slug>` is accepted too, for `/fast-lane` only) — landing planning artifacts on the same branch keeps the merge clean.

If the user is already on `feature/<slug>`, `feature/<slug>-amendment-<NN>`, `feature/<slug>/phase-<phase-slug>` (or legacy `feature/<slug>/phase-M-<phase-slug>`), `feature/<slug>/integration`, or `hotfix/<slug>` (or any legacy `<NNN>-<slug>` feature variant), skip silently. The hotfix branch is permitted here only because the Setup hotfix-branch guard already surfaced the choice.

Check if `.ndf/active/<slug>/spec.md` exists for this work (or `.ndf/active/<slug>/amendments/a<NN>-<slug>/spec.md` for amendments).

If not, create it using the Spec format from the Document formats section.
Populate every section except `## Research findings`, which only Stage 3 writes. Mark uncertain assumptions with [NEEDS CLARIFICATION]
— max 3 markers. If more than 3, the problem is under-specified; return to
Clarify.

**Negotiating spec quality.**
- If a requirement is underspecified and the human says it's fine, explain
  concretely what could go wrong: "Without a measurable success criterion
  for this, we won't know during testing whether it's actually working."
- If requirements contradict each other, surface the contradiction
  explicitly rather than silently choosing one interpretation.
- If the spec has grown significantly from the original request, pause and
  review scope with the human before continuing.

**For brownfield work** (modifying an existing system rather than building
new): write specs as deltas — what is ADDED, MODIFIED, or REMOVED relative
to current behaviour. This keeps the spec focused on what changes and avoids
restating what already exists.

**Impact analysis section.** For work that modifies existing code, the spec must include an `## Impact analysis` section: (1) which existing files/modules will be affected and why, (2) which existing tests currently cover the affected code, (3) which documentation or configuration references it, and (4) which of the feature's decisions and open questions name what it touches (*Look up the feature's records for the same names*, below). If existing test coverage for the affected area is thin, note that in the spec — the task list will need to include characterization tests for existing behaviour before modifying it, not just tests for the new behaviour.

**Ground the affected-site list in a search, not memory.** The lists above must be enumerated by an actual search of the codebase for *every* call, import, reference, and — for a change to a value a test pins (a count, an enum, a status string, a signature, a shared shape) — *every assertion site* of the symbols and paths the change touches. Do not enumerate from inspection or recall. For a widely-used symbol or a pinned value, grep the **complete** set across both source and tests (e.g. `grep -rnE '<symbol>|<pinned-value>' <src-dirs> <test-dirs>`) and let that result — not your mental model — populate the section; trace to where the behaviour actually lives (the handler/data owner, not only the visible component). An affected-site list you have not searched for is a hypothesis, not an impact analysis — **you cannot list sites you have not grepped**. (Same cite-or-suppress discipline the spec's system-fact claims already follow; the per-task `Files affected:` lists inherit from this section.)

**Look up the feature's records for the same names.** The names are every existing symbol and file the change touches — the ones it edits, and the ones whose calls it wraps, retries, reorders, or moves into or out of a transaction — a file by its path, and also by its file name when no other tracked file has that name; never a directory, module or prefix pattern the code search used. Search every `decisions.md` and `open-questions.md` anywhere under the feature's folder except `history/` (e.g. `grep -rnwF --exclude-dir=history --include=decisions.md --include=open-questions.md -e '<symbol>' -e '<path>' .ndf/active/<slug>/`), and read each entry that holds a hit whole, from its heading to the next — what an entry asks of the change often sits in a sentence that does not repeat the name. Leave out the `## Parked findings (planning-quality)` section and any entry already carrying `**Superseded by:**` or `**Resolved by:**`. In the impact analysis of the spec this run writes or corrects — an amendment's or a phase's own `spec.md`; `cross-phase.md`'s when a phased feature is planned at feature level — write `Names searched:` with every name, then every entry found that this planning run did not write itself, by file and heading, each with what this plan does with it: keeps to it (say how), supersedes or resolves it (*Move on supersession*, Stage 4), or leaves it open and why — or `open — the design settles this` when only the design can say. Entries that use a name for something else — another file of that name, an ordinary word — go on one line: `Not about this code: <headings>`. With no entry found, write `None`. Read nothing beyond the entries the search returns. In a Mode 4 correction, or a revision after the Stage 5 closing turn, answering *supersedes it* for a logged decision is asked before the write, as in a run-through (Stage 1, *On (A) — run-through*).

**Names that join later are looked up before their review.** Any later write that touches — edits, or changes what the plan does to — an existing symbol or file missing from that spec's `Names searched:` — the design at Stage 4, a revision at a stage review or after the closing turn, a Mode 4 correction — looks that name up the same way and adds it, in the same write and before that write's planning-quality run or review. An impact analysis with no `Names searched:` line has looked up no name yet, and a spec with no impact analysis gains the section with that write. The design, or a later revision, replaces each `open — the design settles this` with its answer.

**Cross-feature surface check.** When a spec interface touches an earlier feature's surface — credentials, protocols, env vars, configuration shapes, public APIs, data contracts — read that earlier feature's CODE, not just its `decisions.md`. Decisions document intent; code documents reality, and they drift. Concrete: if a current feature's spec says "uses the credential-injection pattern from feature `auth-bootstrap`," open `auth-bootstrap`'s implementation files and confirm the pattern matches what its feature-level `decisions.md` declared. If the code drifted from the decision, surface the drift as an `[OPEN]` entry in the current feature's `.ndf/active/<slug>/open-questions.md` with `[affects: feature-<earlier-slug>]` tagged, and pause the spec until the drift is resolved (either the earlier feature amends its decision, or the new spec adapts to actual code, or both). A decision that settles the drift and binds beyond this feature is handled as *Decisions that bind beyond this feature* (Stage 4) says. Don't paper over by assuming `decisions.md` is authoritative — at any non-trivial age, code is the contract; decisions are the rationale.

**Gate:** After writing the spec, invoke the planning-quality agent — unconditional, per the Planning-quality gate rule in the command body. Resolve the blocking CONCERNS; that rule's severity ladder says which of the rest are fixed in the pass and which are parked. After PASS, commit per the Commit checkpoints rule (`[plan][specify] <slug>`, or `[plan][specify] <slug>/amendment-<NN>` for amendments). **Under a confirmed run-through (Stage 1 pacing): post the spec summary as a ▸ Notify and proceed** — planning-quality still governs, so a HIGH, a CRITICAL or a DECISION-CONFLICT drops the run to interactive here. **Otherwise: present for human review, and do not proceed to Design without human approval.**

## Stage 3: Research

**Inputs:** `.ndf/active/<slug>/spec.md` (or amendment variant).
**Outputs:** The spec's `## Research findings` section (see Spec format), committed; reusable stack documentation also goes to `docs/references/`.

**Resuming.** The spec this stage writes is the feature's `spec.md`, the phase's `spec.md` in the per-phase sub-flow, or the amendment's own `spec.md` — never the parent spec an amendment reads for context. Before researching, read it and look for this stage's commit on it: `git log --format=%s -- <spec> | grep -E '^\[plan\]\[research\] <unit>( |:|$)'`, where `<spec>` is that file and `<unit>` is what follows the tag in the commit subject — `<slug>`, `<slug>/amendment-<NN>`, or `<slug>/<phase-slug>` (legacy `<slug>/phase-M`).
- **The commit and the section are both there:** Research has run. Reuse the findings as below, put again any ask the section records as `Waiting on the owner`, and research only what the section leaves unanswered.
- **The section is there without the commit** — uncommitted, or committed only by an entry checkpoint: Research is in progress. Run the Planning-quality gate on the spec as it stands, reuse the findings as below, put again any ask the section records as `Waiting on the owner`, and continue the stage.
- **No section**, whatever the log shows: run the stage.

**Reusing findings.** A finding written in an earlier session — read on resume, or from `cross-phase.md` in a phase — is presumed stale until checked, as *Source-code citation freshness* (Stage 1) says for carried-forward references. Check it against the spec as it stands and against its source as the finding records it: the file, the installed version, or the code it measured. Where the source changed, take the finding again — re-run the measurement or probe, re-read the source, or put the question to the owner again — and write the new result; where the spec premise changed, correct the finding or remove it.

Research runs by default — it is a standard stage, not an optional one. Validate best practices, check any dependency or pattern not used in this codebase before, resolve unresolved technical [NEEDS CLARIFICATION] markers from the spec, and compare approaches when the design space has more than one viable option. **Collapse it only when the change is genuinely trivial and unambiguous** — a single obvious approach, no unfamiliar dependency or pattern, no open technical [NEEDS CLARIFICATION] (the S-size / `S-collapse-auto` shape). When you collapse it, log a one-line note at the top of `.ndf/active/<slug>/design.md` (or amendment variant): "Research collapsed: [reason]." Skipping is the exception, not the rule — when in doubt, run it. This keeps the "never skip a stage, only collapse it" doctrine true for Research, and makes the collapse visible in retros.

**Probe-before-pin (load-bearing own-runtime behaviour).** The rule below fires the same way for a load-bearing premise about **the project's own runtime behaviour** — how its components actually render, what a service actually returns, whether a code path is actually reached. A premise the plan will pin as fact about *this* system is not more knowable than one about a library; it is only more familiar, which is worse. Read/Grep first; when reading cannot settle it, **probe it here** rather than assuming it and finding out at implementation. The order is **probe first, tag second**: `VERIFY-AT-IMPLEMENT` is what an unrunnable probe leaves behind — an honest *couldn't*, the planning-time analogue of the verifier's `CANNOT-RUN` — never a way to defer a probe that could have run. A premise that could have been probed at planning and instead reached a dispatched implementer is the expensive shape: the implementer can only halt, and a halted dispatch is dead work. **What a page renders is never settled by reading its code.** A size, a colour, a spacing or a position on screen is assembled where the page runs — styles cascade, and later code overrides the defaults earlier code declares — so the code that produces it shows the value it starts from, however completely that code can be read. Any such value you write into a plan artifact about something on one of the project's own pages, at any stage and in any mode, is read from the running page: bring the page up the way the project's `rendered-output check` recipe in `testing.md` (`## Verification recipes`) does, where one covers it, and query the element's computed style or measured box there. A render of the markup without a browser shows the declared default, and a screenshot looked at is not a reading. If you cannot get that reading here — nothing here can bring the page up — ask the owner to measure it in the browser's inspector before you pin it — an ambiguity you can't resolve from the codebase, so under a run-through it drops the run to interactive. Tag it `VERIFY-AT-IMPLEMENT` only if the owner cannot measure it either. Cite the reading — the probe's result, or the owner's measurement and the page it came from — where the plan pins the value; a reading taken during Research is also recorded in the spec's `## Research findings`.

**Tags name what they constrain.** A `VERIFY-AT-IMPLEMENT` tag records the claim, why it could not be probed here (infrastructure, a secret, fan-out, a later task's artifact — the last for premises only; a *verification method* blocked by another task's artifact is placed on that task, never tagged, per *Verification ground truth*), and **the files or symbols it constrains** — so Stage 5 can carry it into the entry of every task that depends on it as a lookup rather than a judgment, and `/implement` can fire its pre-dispatch probe on it. An untagged premise is invisible; a tag that names nothing is uncarryable.

**Probe-before-pin (load-bearing external behaviour).** When Research turns on how an external library or API *actually behaves* at the installed version — a behaviour the plan will pin as fact, where a wrong answer changes the design — and Read/Grep of the installed source cannot settle it, do not pin it from docs or assumption. Ground it: run a throwaway probe (the inspect-over-execute `test_<probe>` mechanism, in a subagent — write it under a **top-level** scratch test dir such as `tests/scratch/`, which the planning write-gate admits on any stack; remove the probe file after and leave the directory, which may be tracked) that exercises the real installed dependency, observe the result, record it in the spec's `## Research findings`, and cite it where the plan pins the behaviour (it counts as a contract source for Spec-the-wire and External-system contracts). Guard, mirroring the acceptance-verifier: throwaway scratch only — never write or edit tracked source or tracked tests — a single linear run, the probe file removed after (it may seed the eventual red test at /implement, but is not carried as a tracked test from planning). If the probe cannot run here — it needs infrastructure, a secret/credential, or fan-out — do not pin the behaviour: tag the claim `VERIFY-AT-IMPLEMENT` (the planning-time analogue of the verifier's `CANNOT-RUN`) — a flag for `/implement` to confront the assumption against the real substrate (via its ordinary red-green execution and the plan-suspect backstop), not a pinned fact. This fires only for a load-bearing external behaviour that reading can't settle — not every external call; you cannot pin a behaviour you have not observed. Under a run-through, the probe is a silent stage-internal step — it does not drop the run to interactive on its own; only a genuine decision does.

Spawn 2-3 subagents in parallel, each investigating a different angle:
- **Stack/patterns** — what are the established patterns for this kind of
  problem in our tech stack? What do the framework docs recommend?
- **Architecture options** — what are the viable approaches? What are the
  tradeoffs between them?
- **Pitfalls** — what commonly goes wrong with this kind of work? What
  hidden dependencies or integration risks exist?

Each subagent writes a short summary (under 500 words). Read all summaries
before proceeding to Design.

**Record what Design will rely on in the spec.** Every Research run that does
not collapse writes the spec's `## Research findings` (the spec named under
*Resuming*): each value measured, probe result, reading of installed source and
factual subagent conclusion that Design will build on, with its source and what
it was taken against (the installed version, or the commit) — the observed
values themselves, never a path to a probe file — or `None — <what was
checked>`. Where approaches differ, record what each viable option turns on — a
constraint, a measured cost, a library limit — as findings; the comparison and
the recommendation are Stage 4's Approach options. Write the section before any
turn that stops for the owner during Research — a Question, a Decision-request,
a picker, an Approve or a Halt — with what you have so far and one line per open
ask, `Waiting on the owner: <the ask, in a sentence>`; again when an answer
arrives (below); and at the end of the stage, with no `Waiting on the owner`
line left. When a finding answers a technical `[NEEDS CLARIFICATION]` marker in
the spec, replace the marker with a pointer to that finding in the same write.

When the owner answers an ask raised during Research, record each answer as
soon as it arrives, before researching on — a ruling on a Decision-request in
the feature-level `.ndf/active/<slug>/decisions.md`, any other answer Design
relies on in `## Research findings` with the owner as its source — and remove
the `Waiting on the owner` line it answers. When one message answers several
asks, record each one. If the research surfaces a decision that should
be locked, record it in the feature-level `.ndf/active/<slug>/decisions.md`. A decision that binds beyond this feature is handled as *Decisions that bind beyond this feature* (Stage 4) says. If research surfaces a new open question, add it to `.ndf/active/<slug>/open-questions.md`; it goes to `.ndf/project/project.md`'s `## Open questions (cross-feature)` section only when it genuinely spans features.

**Gate:** No human gate. Proceed to Design when you have enough understanding
to propose an approach. Each write to the spec or the feature-level records goes
through the Planning-quality gate like any write to the feature folder — under a
run-through, a HIGH, a CRITICAL or a DECISION-CONFLICT drops the run to
interactive here. After the stage-end write passes, commit per the Commit
checkpoints rule (`[plan][research] <slug>`, or
`[plan][research] <slug>/amendment-<NN>` for amendments) whenever this run wrote
anything — the section, `decisions.md` or `open-questions.md` — before moving
on. A resumed run that wrote nothing has nothing to stage: move on to Design
without a commit.

## Stage 4: Design

**Inputs:** `.ndf/active/<slug>/spec.md` (or amendment variant), `.ndf/project/project.md`, the system map `.ndf/project/architecture.md` (if it exists) and the pages for the parts this feature touches, the spec's `## Research findings` (when the spec has one).
**Outputs:** `.ndf/active/<slug>/design.md` (or `.ndf/active/<slug>/amendments/a<NN>-<slug>/design.md` for amendments)

Check if `.ndf/active/<slug>/design.md` exists for this work (or the amendment variant).

**Approach alternatives (M+ only).** Before committing to a design, write down 2-3 candidate approaches with a one-paragraph trade-off summary for each. Include the approach you're leaning toward and at least one genuine alternative — not a strawman. For each rejected approach, write one sentence explaining why not. This becomes the `## Approach options considered` section at the top of `.ndf/active/<slug>/design.md`. For S-sized work, this step collapses to a single sentence: "Chose X because Y" — but doesn't disappear.

**Proportionality (required, scale-adaptive).** Every design includes a `## Proportionality` section with three points:
- **Surface area shipped:** approximate file count / components / line count the design will produce.
- **Failure mode prevented:** the specific scenario this design defends against (not "general robustness" — name the concrete failure case).
- **Cost-vs-value justification:** one paragraph (M+) or one sentence (S) explaining why the surface area is proportionate to the failure mode it prevents.

plan-guardian's Stage 4 review checks that the section exists and is substantive — pro-forma "this is proportionate" entries are flagged.

**Description (required, every design).** Every design includes a `## Description` section: the system-description pages this feature changes, existing or new, one line each on what changes. The design only declares them; the feature's close writes them from the shipped code (`/implement` Step 12), along with any page whose citations the feature's diff touches.
- For each part the design changes, find it on the map and open its page (or read its map entry). A part you cannot find is a missing part: declare its page or map entry `(new)`.
- A new top-level unit — a new directory or file directly under a source root, or under the single directory a root holds (*Coverage*, in Document formats) — gets a page or a map entry here. So does an existing unit that neither the map nor any page cites and `## Not described` does not list, when the design changes code in it.
- A contract or invariant the design decides goes on the page or map entry of the part whose code enforces it (*Which page a file or fact belongs to*, in Document formats; *Decisions that bind beyond this feature*, below).
- On a project that holds no code yet (Setup Step 5's first skip), write `.ndf/project/architecture.md` now in the System map format, from the module decomposition — one `## Parts` entry per module, no pages yet — and commit it with this stage; its citations name paths the first tasks create. On a project that has code but no map, write no map here: Setup Step 5 drafts it on the branch features merge into.

Where the design is collapsed into the spec (S-size), the same declaration is the one-line `Description:` beside the one-sentence design. `plan-guardian` flags a missing `## Description` like a missing `## Proportionality`; `planning-quality` checks that each page it names exists or is marked new.

**Records the impact analysis lists.** In the same write as the design, before its gate: answer each `open — the design settles this` in the impact analysis, and look up every existing symbol or file the design touches that `Names searched:` does not hold (*Names that join later are looked up before their review*, Stage 2).

**Verification ground truth (Design-time prep for the per-AC `Verification:` carrier).** When the spec carries acceptance criteria judged against a ground truth the automated test cannot capture, resolve that ground truth at Design so Stage 5 can name a concrete reference:
- **Developer-supplied reference material — any kind** (a mockup, an example output, a sample payload, an existing/legacy artifact, a reference implementation): capture it as a **first-class acceptance reference** that survives into `/implement` — name it as the `Verification:` reference and record its **binding-vs-incidental annotation in `design.md`**: what must be reproduced versus what is incidental and should be ignored. Recording it in `design.md` is what gives it a concrete home that survives into `/implement` (the same place the verifier reads it), so it does not evaporate into a passing mention. That annotation is the **scope and divergence map**: for a visual reference it takes the form of a **flat element checklist** (one line per element: presence, copy, position/state); for other material it is the developer's what-to-reproduce / what-to-ignore list recorded alongside the reference (the non-visual analog of the element checklist). The **material itself stays the precision ground truth** the verifier re-opens at verify time — the annotation scopes *which* parts are binding and *which* divergences are intentional, it does not replace the source. **A value the annotation states about the reference — a colour, a size, a count, a wording — is read off the reference when you write it.** When the reference is a page of the project's own running app, read what it renders as Stage 3's *Probe-before-pin (load-bearing own-runtime behaviour)* says — its computed style or measured box, else the owner's measurement; it stays with the source only if the owner cannot measure it either. For an image, read colour and size with a tool that reports the pixel values (decode or measure the file), not by viewing the image, and state what the sample establishes — a colour family, an approximate size — with the sample beside it as evidence, not as a value to reproduce exactly; which project value (a palette token, a size step) to build with is a separate call, not something the image shows. A value you cannot read stays with the source, and the element is only marked binding. The same holds for an acceptance or exit criterion that carries such a value, whenever it is written. Where the owner's words and the reference disagree ("green" for a teal icon), ask which governs before writing either, and record the answer in `decisions.md`; a stated value that differs from the reference cites that entry. A bare differing value reads downstream as the intended result. Every concrete reference mixes intent-signal with incidental noise; the annotation is what stops the verifier over-matching the noise or under-matching the intent. Capturing this at Design surfaces reference-vs-spec conflicts early — when the annotation contradicts a spec requirement, raise it now, not at implement time. (Using developer-provided material as an *output reference* is distinct from *building from old code*, which the framework discourages: the reference constrains the *result*, not the implementation path.)
- **Integration / live behaviour:** name the **real substrate and the observable behaviour** to check against (the concrete system/endpoint and the response or state shape that signals correct integration).
- A heavy verification recipe must be **linear** — one declared method, no fan-out into multiple sub-checks. A reference that can only be checked by branching into several methods is a decomposition smell; split it.
- **Runnable at this task's position — check it, don't assume it.** A declared method is only real if it can run where the task actually sits: the page it renders must exist by then, the auth/test harness (a mintable token, testing fixtures) must be provisioned, the API it calls available, the substrate reachable. If runnability turns on such a precondition and reading cannot confirm it holds at this task's position, **probe it** (the same throwaway inspect-over-execute test — a runtime question, per *Inspect over execute*: a scratch test written to a top-level `tests/scratch/` dir and removed after) — or, if it needs infrastructure or a secret you cannot stand up at planning, tag the AC `VERIFY-AT-IMPLEMENT` and record the missing precondition, rather than declaring a method that will only return CANNOT-RUN at implement. A declared-but-unrunnable verification is worse than none: it reads as covered.
- **An artifact another task builds means the criterion belongs on that task — a tag cannot carry it.** The tag above is for a precondition implementation can stand up (infrastructure, a secret). When the method is blocked by something another task builds — the page it renders, the route it drives — a tagged AC carries no `Verification:` sub-bullet, so the acceptance step never fires and the task closes with the check unrun. Instead, note the providing component beside the ground-truth reference here, and at Stage 5 author the criterion — method and all — on the task that builds the artifact (or, where the Stage-5 task-boundary simulation permits it — *Simulate the full run at each task boundary* — order the tasks so this one can run it; often it does not: the providing task's code usually consumes the component under check). An artifact **no task in the plan** provides is a plan gap, not a tag: surface it as an `[OPEN]` entry in `open-questions.md` or a Decision-request, so the plan gains the provider or the human rules on the method. Where the blockage surfaces only at implementation, `/implement` relocates the criterion to the providing task and records the move where it can identify that task cleanly, and asks otherwise (its Step 9.5).

The actual capture mechanism (how the rendered output is produced, how the substrate is exercised) is declared per test family in `.ndf/project/testing.md`'s `## Verification recipes` section — never named here. The design names the ground-truth reference; it does not bake a tool or command. When a method matches no recipe in `testing.md`, this is the point to establish one (author it, having run the method once) or flag the gap as a `VERIFY-AT-IMPLEMENT`-class verification-risk — do not assign a method no recipe covers as if it were settled (per the recipe rule at Setup Step 4).

If not, create it by answering:
- Which components are involved? Which are new vs. modified?
- How does data flow between components?
- What are the interfaces between components?
- What are the failure modes and how do we handle them?
- What are the open questions that must be resolved before implementation?

**Pre-mortem (M+ only).** Before invoking reviewers, run a pre-mortem against your own design: "Imagine it is six months from now. This design shipped, and the result is a mess. Write the post-mortem: what went wrong, what we missed, what we should have done differently. Be specific — name components, failure modes, and integration points." Update the design or open-questions.md based on what you find. This is lighter than a full adversarial review — it produces hypotheses, not mandatory findings.

**Module decomposition (M+ required).** Every M-or-larger design includes a `## Module decomposition` section answering four points:
- **Modules** — list the modules (files / packages / namespaces) the design produces or modifies. Mark each as new vs. modified.
- **Abstraction layers** — name the layer each module belongs to (e.g., domain / service / adapter / API / persistence). Modules within a layer share concerns; modules across layers communicate through declared contracts.
- **Module contracts** — for each new or substantially-modified module, declare what it exports (public interface) and what it depends on. Contracts are the surface other modules build against; vague contracts become integration debt.
- **Data flows** — one or two sentences per significant flow (e.g., "request → API module validates → service module orchestrates → persistence module writes"). Sequence diagrams are encouraged for L-sized work; prose is fine for M.

For S-sized work this collapses to one sentence ("modules involved: foo.py, bar.py — modifies existing service-layer pattern"). Features stay vertical-slice — the decomposition documents WHAT the slice touches structurally, it does NOT push toward layer-by-layer ordering. The same rule applies to phases inside a phased feature: each phase of a phased feature is itself a vertical slice; the decomposition documents what that phase touches, not which layer's work that phase represents.

**Cross-phase content only for phased features (Stage 4).** When the feature will be phased (decided at Stage 5; assume phased if the feature is L-sized with natural staging — the Stage 5 Decision-request confirms), the Stage 4 design output MUST hold only cross-phase content: system architecture, cross-phase module decomposition (the whole-feature module map), shared interfaces and contracts (the surfaces phases will consume), integration approach, cross-phase data model. Stage 4 still writes to a feature-level `design.md` (the working draft); Stage 5's option (A) consolidates that draft together with the Stage 2 spec into the single `cross-phase.md` umbrella. Do NOT write per-phase `## Phase M:` sections into the feature-level draft — under the per-phase folder model, per-phase design content lives at `.ndf/active/<slug>/phase-<phase-slug>/design.md` (legacy: `.ndf/active/<slug>/phase-M-<phase-slug>/design.md` for features whose phases were created under v4.0–v4.5.0) and is produced later by per-phase `/planning` sub-invocations (one per phase, just-in-time before that phase's `/implement` cycle). Per-phase design.md files MUST open with a `**Depends on:**` line declaring cross-phase dependencies and the interface contracts the phase consumes (phase identifier plus the specific feature-level spec section / design surface that pins the contract); per-phase `/planning` Stage 4 is responsible for that line — it is NOT written here at feature-level.

**Precedent-at-scale check (when following an existing-codebase pattern).** When the design follows an existing-codebase pattern at larger surface area than the precedent's original use, the precedent's organizational properties may not survive the scale jump. Concrete check:
1. Identify the precedent and its actual size (file count, line count, component count).
2. Estimate the new design's surface (component count, median size, total size) against the precedent.
3. If the new design's surface area is large enough that the precedent's load-bearing property (navigability, change-locality, test isolation, whichever made the precedent work originally) is unlikely to survive at the new scale: propose 2-3 decomposition variants in the design (e.g., flat-file with the existing pattern; one-file-per-component-family; layered split by abstraction). Compare each variant on the load-bearing property. Document the chosen variant + rejected alternatives in `## Module decomposition`.
4. simplicity-challenger flags missing decomposition justification when the precedent's load-bearing property is unlikely to survive at the new scale — see its charter for the check.

**External-LLM review (optional, L-only).** For L-sized architectural work, optionally send the design document to a non-Claude model with a focused prompt: "What's missing? What would break? What did the author not consider?" Different models have different blind spots — a second opinion catches what your own reasoning systematically misses. Treat findings as hypotheses, not requirements — external reviewers may suggest unnecessary complexity. Add worthwhile findings to the feature-level `.ndf/active/<slug>/open-questions.md`; a question goes to `.ndf/project/project.md`'s `## Open questions (cross-feature)` section only when it genuinely spans features (*Decisions that bind beyond this feature*, below).

**Existing-pattern respect rule.** When designing changes to an existing codebase, the default is to follow established patterns — naming, error handling, data flow, module structure. Deviating from an existing pattern requires a `decisions.md` entry explaining why the new pattern is better and how it will be propagated to the rest of the codebase (or why partial migration is acceptable). The decision lands in the feature-level `.ndf/active/<slug>/decisions.md`. If the deviation establishes a new repo-wide pattern, state it in `.ndf/project/conventions.md` with a `Decided:` line (*Decisions that bind beyond this feature*, below).

**Named reuse targets are binding (spec → design → implement).** The "follow established patterns" default above is a *soft* default; a **specifically named** reuse target is stronger. When the spec's `## Brownfield notes` — or the design itself — names a concrete artifact to reuse (a specific file, class, component, or pattern instance: "reuse the existing `X` registry", "extend `Y`, don't reinvent it"), the design must carry it forward as a named reuse source in `## Components and interfaces` or the relevant task's `**Files affected:**` (tagged so it reads as *reuse, not reimplement*) — **or** record a `decisions.md` deviation if it is deliberately not reused. A named reuse pointer must not silently evaporate between spec and design. Targets the design names this way bind `/implement`: the implementer reads them before writing and reuses them rather than shipping a new equivalent (see /implement Step 1's *Existing-code read-before-write rule*). This is opt-in — it fires only when the spec or design **names** a specific reuse target; a plan that names none is unaffected and the soft default above still governs. `plan-guardian` flags a named reuse target dropped without a `decisions.md` deviation.

**Named anchors over numbered cross-references.** When the design enumerates failure modes, scenarios, components, or other items that other sections of the same design (or downstream specs/tasks) need to reference, give each item a *named anchor* (e.g., `## Failure mode: data staleness {#fm-data-staleness}`, `## Scenario: empty input {#scn-empty-input}`). Cross-references then read `see #fm-data-staleness` rather than `see FM1`. Numbered references silently break when items get reordered, removed, or inserted; named anchors survive reordering. planning-quality sweeps cross-references to verify each `#anchor` resolves to a heading in the same document; a broken anchor flags as MEDIUM.

**Decisions that bind beyond this feature (Stage 4 and Stage 5).** Decisions and open questions live at the feature level — `.ndf/active/<slug>/decisions.md` and `.ndf/active/<slug>/open-questions.md` — and a decision's rationale stays there for good. Every entry uses the author marker `**Author:** <git config user.name>` per the decisions.md entry format; no `**Originated in:**` back-link is written (the feature folder is the origin). What other features need from a decision is the fact it fixes, stated where they read:

- **A contract or invariant of a part** — an API shape, an error envelope → that part's page, or its map entry; one several parts enforce — an isolation rule → the cross-cutting page for that concern (*Which page a file or fact belongs to*, in Document formats). Name the page in `## Description`; the close states the fact there with a `Decided: feature-<slug> [YYYY-MM-DD] <decision title>` line under it.
- **A project-wide coding or team convention** → `.ndf/project/conventions.md`, updated in this stage, with the same `Decided:` line under it.
- **An open question that genuinely spans features** → `.ndf/project/project.md`'s `## Open questions (cross-feature)` section, with a `**Lifted from:** feature-<slug>` line. When it resolves, move it to the resolving feature's `open-questions-resolved.md` with its `**Resolved by:**` line, and state what it settled as the two bullets above say.

When a decision behind a stated fact is superseded, the superseding design names that page in `## Description` (or updates `conventions.md` in the same commit), so the fact and its `Decided:` line follow the new decision.

**Move on supersession (design-time rule).** When the design supersedes an existing decision in `.ndf/active/<slug>/decisions.md`, two writes happen in the same commit: (1) append the new decision at the top of `decisions.md` with body markers `**Author:** <git config user.name>` and `**Supersedes:** [<prior-date>] — <prior title>`; (2) move the prior decision's entry block from `decisions.md` to `decisions-archive.md`, appending `**Superseded by:** [<new-date>] — <new title>` to the moved entry. Same atomic-commit pattern when the design closes an open question: move the OQ entry from `open-questions.md` to `open-questions-resolved.md`, appending `**Resolved by:** [<decision-date>] — <decision title>` to the moved OQ. Never split into a separate "cleanup" commit. If the superseded decision is stated on a page or in `conventions.md` with a `Decided:` line, the stated fact follows it (*Decisions that bind beyond this feature*, above). A superseded entry in a `.ndf/project/history/v5-lifted-legacy*.md` file stays there and gets the same `**Superseded by:**` line, in the same commit. An entry kept in a `decisions.md` or `open-questions.md` elsewhere under the feature's folder moves the same way, into the feature-level `decisions-archive.md` or `open-questions-resolved.md`.

Before running reviewers, verify the design against the Principles in
`.ndf/project/project.md`. Any violation must be documented in the feature-level
`.ndf/active/<slug>/decisions.md` with rationale — principles can be overridden, but never silently. If the violation establishes a precedent that other features will follow, state it where *Decisions that bind beyond this feature* (above) says.

Then dispatch the design reviewers as concurrent Task tool calls in a single message — they have no dependency on each other's output and run independently. The reviewer set:

- **simplicity-challenger** — internal coherence: is this more complex than the problem requires?
- **plan-guardian** — plan coherence: does this serve project goals; does it fit the bigger picture?
- **planning-quality** — goes out in this fan-out, per the Planning-quality gate's *One fan-out per correction*; counts as a reviewer here without a separate invocation.
- **stack-canon-reviewer** — fires when the design touches a third-party library's documented patterns (tool dispatch, error handling, state management, async semantics, middleware, transaction boundaries, authentication flows, etc.). Verifies the chosen approach against current third-party documentation. Skip dispatch when the design is pure business logic — no third-party-library pattern in scope.
- **security-reviewer** — fires when the spec or the design **names** any of: authentication or authorization, credential handling, session handling, tenant / user / data isolation, or an endpoint consuming user-controlled input. Reviews the design's security posture — not a diff. Skip dispatch when the design names none of these.

**The security screen is a judgment with a conservative default.** It reads the spec and the design for the surfaces listed above; when it is genuinely unclear whether one is in scope, **dispatch**. The screen can only *add* a reviewer — a false positive costs one design review, a false negative ships the design that produced the vulnerability. This is the one place in the dial where a judgment is allowed to decide a reviewer, and it is allowed precisely because it cannot subtract.

Design-time security review is **not** a substitute for the Step-8.1 dispatch on the eventual diff, and neither is a substitute for the other: the design review catches the shape (this flow trusts a redirect target it should validate), the diff review catches the instance (this line interpolates it unescaped). A task whose design tripped the screen still fires `sr` at `/implement` on its own triggers. Both altitudes, every time.

When invoking simplicity-challenger and plan-guardian, provide this context so they know they are reviewing a design, not code:

> You are reviewing a design document, not an implementation. Focus on whether
> the proposed approach is sound: are there unaddressed failure modes, untested
> assumptions, gaps in the interfaces, or dependencies that could break
> downstream? For simplicity: is the design more complex than the problem
> requires? For plan alignment: does this design serve the project goals in
> `.ndf/project/project.md`?

stack-canon-reviewer reads the design and runs its own canonical-pattern lookup; no additional context needed.

When invoking security-reviewer at this stage, brief it that it is reviewing a design — its default charter is diff-shaped:

> You are reviewing a design document, not a diff. Assess the security posture
> of the proposed approach: which trust boundaries does it cross, what does it
> treat as trusted that arrives from outside, where does authority get decided,
> and what would have to be true for this design to be safe? Name the
> assumptions that would make it unsafe if wrong. Do not hunt for
> vulnerabilities in code that does not exist yet — review the shape.

**Wait for the whole fan-out before you edit** — every reviewer in it, even when the first one back has a finding you could fix now (*While a reviewer is running, edit nothing*, in the Planning-quality gate rule). Then answer it in one fix pass and re-check per *One fan-out per correction*, in the same rule.

All applicable reviewers (simplicity-challenger, plan-guardian, planning-quality, plus stack-canon-reviewer and security-reviewer when they fire) must return PASS or have their concerns resolved before proceeding — with the one exception the Planning-quality gate rule states: planning-quality's MEDIUM and LOW findings do not hold this gate. That rule's ladder says which are parked and which are fixed in the pass; any it tagged `(surface — do not park)` go into this stage's artifact summary instead. This stage is where all three of them normally fire. A finding `simplicity-challenger` or `plan-guardian` tags LOW is also listed in the artifact summary rather than resolved: a LOW is never fixed, and a reviewer whose worst finding is LOW has signed off. The tag is the reviewer's — never re-grade it; a finding with no tag is not a LOW; and a TENSION goes to the human — a TENSION verdict a reviewer returns always, and opposing findings from the two whenever either is tagged above LOW (two opposing LOWs are listed like any other LOW).

**Gate:** All applicable reviewers must sign off. After PASS, commit per the Commit checkpoints rule (`[plan][design] <slug>`, or `[plan][design] <slug>/amendment-<NN>` for amendments). **Under a confirmed run-through (Stage 1 pacing): post the design summary as a ▸ Notify and proceed to Tasks** — the reviewer set still governs, so an unresolved CONCERN from any of the other reviewers (a LOW from `simplicity-challenger` or `plan-guardian` is not one), a `planning-quality` CRITICAL or HIGH, a DECISION-CONFLICT, or a TENSION drops the run to interactive here. Nor does a **parked** `planning-quality` MEDIUM — it satisfies the gate per *What "PASS" means at every gate below*, and a run-through that stopped on one would stop at nearly every stage. **Otherwise: present for human review.**

## Stage 5: Tasks

Small, atomic tasks keep the red-green-refactor cycle tight and limit context
degradation. An L-sized task usually signals a coupling problem or missing abstraction.

**Inputs:** `.ndf/active/<slug>/design.md` (or amendment variant), `.ndf/active/<slug>/spec.md` (for acceptance criteria; or amendment variant).
**Outputs:** `.ndf/active/<slug>/tasks.md` (or `.ndf/active/<slug>/amendments/a<NN>-<slug>/tasks.md` for amendments).

Check if `.ndf/active/<slug>/tasks.md` exists for this work (or the amendment variant).

**Older roadmap relabel.** If `.ndf/project/roadmap.md` has a `## Active` or `## Shipped` heading, rename it now to the exact text in *Roadmap entry format* (Document formats) and include `.ndf/project/roadmap.md` in the commit that closes this stage. Applies to every Stage 5 — flat, amendment, phased feature-level, and per-phase. Do not otherwise write `roadmap.md` at Stage 5.

**Phasing decision (start of Stage 5, before tasks are drafted).** If the feature is L-sized AND has natural staging (sub-parts with hard sequential dependencies, OR sub-parts that ship value independently), surface a Decision-request before drafting tasks:

> **Decision needed.** Feature `<slug>` is L-sized with `<N>` candidate stages. Heavyweight phased feature (per-phase folders, per-phase branches, per-phase ownership), keep flat, or split into sibling features?
>
> **Options:**
> - **(A)** Heavyweight phased feature — the feature folder gains one `phase-<phase-slug>/` subfolder per phase (legacy: `phase-M-<phase-slug>/` for features whose phases were created under v4.0–v4.5.0), each carrying its own `spec.md` / `design.md` / `tasks.md`. The feature-level umbrella is a single `cross-phase.md` holding all cross-phase content (whole-feature scope/AC under `## Spec`; cross-phase architecture and shared interfaces under `## Design`); there is NO feature-level `spec.md`, `design.md`, or `tasks.md`. Each phase gets its own branch `feature/<slug>/phase-<phase-slug>` (legacy: `feature/<slug>/phase-M-<phase-slug>`; legacy-feature variant: `feature/<NNN>-<slug>/phase-M-<phase-slug>`). ← Recommended when the feature has natural staging. Each phase carries its own owner in `meta.yml`'s `phases:` array (filled in when a developer picks up the phase). The first time `/implement` runs on the feature, it renames this feature branch to `feature/<slug>/integration` (git cannot keep `feature/<slug>` next to branches under `feature/<slug>/`); phase branches are cut from it and merge back to it at phase-complete (tagged `feature-<slug>-phase-<phase-slug>-complete`; legacy: `feature-<slug>-phase-M-complete`; legacy-feature variant: `feature-<NNN>-<slug>-phase-M-complete`); commit prefix inside a phase becomes `[<slug>/<phase-slug>][task-N]` (legacy: `[<slug>/phase-M][task-N]`; legacy-feature variant: `[<NNN>-<slug>/phase-M][task-N]`). Multi-developer collaboration becomes available when the team has capacity — different developers can own different phases and edit different files without contention. Per-phase spec/design/tasks are filled in just-in-time by a per-phase `/planning` sub-invocation when the developer reaches that phase (see *Per-phase planning sub-flow* near Stage 1); the feature-level Stage 5 produces only the umbrella + `phases:` array. Per-phase folders are not created on disk at this stage — they are created lazily by per-phase `/planning`'s first write to `phase-<phase-slug>/spec.md` (or legacy `phase-M-<phase-slug>/spec.md` per the Phase-shape gate inside the sub-flow; git does not track empty directories, so deferring the folder creation to the first file write avoids ghost folders that vanish on `git pull`).
> - **(B)** Flat — single feature, one `spec.md` / `design.md` / `tasks.md`, no phasing, on a single `feature/<slug>` branch. ← When the feature is cohesive even if large; the feature ships as a single block under one owner.
> - **(C)** Split into sibling features — break this L-sized feature into multiple smaller features, each created via a separate `/planning` invocation and shipped independently on its own top-level feature folder (`.ndf/active/<slug>/`) and its own `feature/<slug>` branch. ← When the work doesn't share a common spec/design and each sub-part is a distinct user-visible capability shippable in isolation.
>
> **Why (A) over (B):** Heavyweight phasing makes the staging visible as separate folders with their own files, eliminates write-contention between phase owners (each phase edits its own files), enables ship-phase-by-phase under tag boundaries, and supports per-phase ownership for multi-developer collaboration; flat hides the staging and pushes integration risk to the end. (A) applies when the work shares a common spec/design and decomposes into stages of the same capability; if the work doesn't share that and each part stands alone, prefer (C) split-into-siblings.
>
> **Implications:**
> - **(A):** The Stage 2 spec and Stage 4 design drafts are consolidated into a single feature-level `cross-phase.md` holding only cross-phase content (any phase-specific prose drafted during Stages 2 and 4 stays here only if it's cross-phase); the prior `spec.md` and `design.md` at feature root are deleted as part of consolidation. NO feature-level `tasks.md` is created. `meta.yml` gains a `phases:` array — one entry per phase with `slug`, `title`, `owner: null`, `branch: null`, `status: planned`, `depends_on: []` (the array is empty initially; per-phase `/planning` captures `depends_on` with developer input). Per-phase folders (`phase-<phase-slug>/` for new phased features, or legacy `phase-M-<phase-slug>/` for features whose phases were created under v4.0–v4.5.0 — the Phase-shape gate inside the sub-flow picks which) are NOT created on disk at Stage 5; they are materialized lazily by the per-phase `/planning` sub-invocation's first write to the per-phase `spec.md` (the file write creates the parent directory). A per-phase branch `feature/<slug>/phase-<phase-slug>` (or legacy `feature/<slug>/phase-M-<phase-slug>`) is cut from the feature's integration branch `feature/<slug>/integration` when the first task on that phase starts (not at planning time; the first `/implement` on the feature renames `feature/<slug>` to that name). `/implement` halts on phase entry if a declared dependency has not yet merged to the feature branch (signal: `status: shipped` in `meta.yml`'s `phases:` entry, or the dependency phase's merge commit reachable from the current phase branch). The sister-branch sweep at `/implement` entry extends to scan sister phase branches (`origin/feature/<slug>/phase-*` — the glob matches both slug-only and legacy M-prefixed shapes) for cross-phase decisions and open questions. Commits and tags carry the `<slug>/<phase-slug>` prefix (legacy: `<slug>/phase-M`; legacy-feature variant: `<NNN>-<slug>/phase-M`). Per-phase spec.md / design.md / tasks.md are produced later by a per-phase `/planning` sub-invocation (one per phase) just-in-time before that phase's `/implement` cycle — see *Per-phase planning sub-flow* near Stage 1.
> - **(B):** Flat structure proceeds as today — one feature branch, one owner, sequential tasks.
> - **(C):** `/planning` exits now — no artifacts are created for this L-sized parent. The user re-invokes `/planning` separately for each sibling sub-feature they want to create; each sibling gets its own kebab-case slug, top-level folder under `.ndf/active/`, and `feature/<slug>` branch.

If the feature is S or M, or L without natural staging, surface this Decision-request silently (option B applies; no question to the user). Picking heavyweight phased is not a sub-choice between sequential and parallel collaboration — that's an operational decision the team makes downstream based on capacity; the planning artifact records only that the feature is phased and produces the per-phase folder scaffold. (C) is a manual choice the user may select at any time when they realize the work isn't really one feature — Stage 5 itself does not auto-recommend (C); the user surfaces this judgment.

**Under a confirmed run-through (Stage 1 pacing):** this phasing choice is a genuine structural decision, not a per-stage sign-off — surface it and drop to interactive here; never auto-select the structure.

**Stage 5 outputs when phased (option A).** When the user picks (A), Stage 5 produces:

1. Consolidate the feature-level Spec (from Stage 2) and Design (from Stage 4) into a single `.ndf/active/<slug>/cross-phase.md` holding only cross-phase content. Strip any phase-specific prose that drifted in during earlier stages; that content moves later into per-phase `spec.md` / `design.md` via the per-phase `/planning` sub-flow. The consolidated file uses the template below — the Spec section retains scope, AC, OOS, success criteria, assumptions, and the research findings, carried over whole — a finding that bears on one phase stays, marked with that phase; the Design section retains system architecture, cross-phase module decomposition, shared interfaces and contracts, integration approach, cross-phase data model. After writing `cross-phase.md`, delete any feature-root `spec.md` and `design.md` from Stages 2 and 4 — `cross-phase.md` is the feature-level umbrella; the prior pair no longer applies for phased features. Repoint each parked line that names one of the two to the `cross-phase.md` section its content moved to, or, for phase-specific content, to the phase it moved to.

   ```markdown
   # Cross-phase: <slug>

   This file holds the cross-phase contract for this phased feature — whole-feature scope, acceptance criteria, shared interfaces, and architectural decisions that govern multiple phases. Per-phase scope and design detail live under each phase's subfolder (`spec.md` and `design.md`); tasks live at the phase's `tasks.md`. There is no feature-level `tasks.md` for phased features.

   ## Spec

   ### Problem
   <one-paragraph description of what the user/system can't do today and the consequence of that gap>

   ### Requirements (P1)
   <numbered list of must-have requirements; each one testable, no ambiguity>
   1. <requirement>
   2. <requirement>

   ### Requirements (P2 — nice-to-have)
   <optional; same shape as P1; explicitly out of scope for this feature if listed>

   ### Out of scope
   <bulleted list of things explicitly NOT being built in this feature, even if they came up during Clarify>

   ### Success criteria
   <bulleted list of measurable / observable signals that the requirements are met; one per requirement minimum>

   **Verification:** <end-to-end method> — <reference>

   ### Open questions (linked from open-questions.md)
   <reference to specific entries in `.ndf/active/<slug>/open-questions.md`; the file doesn't restate them>

   ### Assumptions (M+ only)
   <load-bearing assumptions surfaced during Clarify — what would change the approach if proven wrong; populated per Stage 1's load-bearing-assumptions step>

   ### Research findings (when Research ran)
   <carried over whole from the feature-level spec's `## Research findings` — a finding that bears on one phase marked with that phase; same content rules as the Spec format>

   ### Impact analysis (brownfield only)
   <existing files/modules affected and why; existing tests covering the affected code; documentation/configuration references; gaps in existing coverage that the task list will need to fill before modifying behaviour; `Names searched:` and the feature's decisions and open questions that name them, each by file and heading with what this plan does with it — or `None` (Stage 2, *Look up the feature's records for the same names*)>

   ### Brownfield notes (only when modifying an existing system)
   <bulleted list of existing patterns / interfaces / constraints the new work must respect, beyond the impact analysis>

   ### Changes since v1.0
   <populated only after the first amendment ships (tier-1 changelog-append). One bullet per amendment, factual 1-3 sentence summary. The main body above this section stays literally untouched after the original feature ships.>

   ## Design

   ### Approach options considered (M+ only)
   <2-3 candidate approaches with a one-paragraph trade-off summary each. Include the chosen approach and at least one genuine alternative (not a strawman). For each rejected approach, one sentence explaining why not. S-sized work collapses to "Chose X because Y." — populated per Stage 4's Approach alternatives step>

   ### Approach
   <one-paragraph summary of the chosen approach>

   ### Module decomposition (M+ required; S collapses to one sentence)
   - **Modules:** <new vs. modified — list each>
   - **Abstraction layers:** <which layer each module belongs to — domain / service / adapter / API / persistence>
   - **Module contracts:** <for each new or substantially-modified module: what it exports, what it depends on>
   - **Data flows:** <how data moves between modules>

   ### Proportionality (every design)
   - **Surface area shipped:** <approximate file count / components / line count>
   - **Failure mode prevented:** <the specific scenario this design defends against — name the concrete failure case, not "general robustness">
   - **Cost-vs-value justification:** <one paragraph (M+) or one sentence (S)>

   ### Components and interfaces
   <!-- The interface contract here is also carried under "### Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->
   <bulleted list of new or modified components with the contracts they expose>

   ### Data model
   <schemas, message shapes, persistence layout if applicable>

   ### External-system contracts (only when integrating new external systems)
   <doc URL / Context7 query / spec section ref / executed probe result for each external API or system the design depends on>

   ### Failure modes
   <bulleted list of failure modes the design considers + the strategy for each>

   ### Open questions (linked from open-questions.md)
   ```

   The `## Spec` and `## Design` sections preserve the H3 sub-structure that the flat-feature `spec.md` and `design.md` templates carry as H2 — H3 demotion is the only structural change. Per-phase artifacts (`phase-<phase-slug>/spec.md` and `phase-<phase-slug>/design.md` — legacy: `phase-M-<phase-slug>/`) carry the per-phase scope detail and are produced later by per-phase `/planning` sub-invocations.
2. **Do NOT create a feature-level `tasks.md`.** Phased features have no feature-level tasks file — tasks live exclusively per-phase. (Integration work, if genuinely cross-cutting, becomes its own phase — typically the last one — not a feature-level tasks bucket.)
3. Populate `meta.yml`'s `phases:` array (one entry per phase) per the schema below. Derive each entry from the Stage 4 design discussion's phase breakdown — one entry per identified phase, in order. The `slug` field of each entry names the kebab-case phase slug for the eventual per-phase folder (`phase-<phase-slug>` for new phased features, or legacy `phase-M-<phase-slug>` for features whose phases were created under v4.0–v4.5.0 — the Phase-shape gate inside the per-phase `/planning` sub-flow picks which at folder materialization time), but no per-phase folder is created on disk at this stage. Per-phase folders are materialized lazily — the per-phase `/planning` sub-invocation's first write to the per-phase `spec.md` creates the parent directory implicitly. Avoiding the empty-`mkdir` step keeps the planning commit from carrying directories that git would not track and that would vanish for other developers on `git pull`. **Phase-slug uniqueness within the array.** Before writing the array, verify every `slug` field is unique within this feature's `phases:` array (compare each entry's slug against every other entry's slug). On collision, surface a Decision-request asking the developer to rename one of the colliding phases; do not proceed with the array write until the collision is resolved. This is the primary phase-slug-uniqueness gate; the per-phase `/planning` sub-flow's check (see *Phase slug uniqueness check* near Stage 1 above) is a defense-in-depth catch for the rare case where a phase is added via a direct yml edit after Stage 5 closed.

**`meta.yml` writes when phased (Stage 5).** When the user picks (A), extend the feature's existing `meta.yml` with the top-level phasing fields and the `phases:` array:

```yaml
phased: true
phase_count: <N>

phases:
  - slug: <phase-slug>            # kebab-case; identifies the phase across all surfaces (folder, branch, commit prefix, tag, [affects:] tag). The phase folder name suffix matches this slug: `phase-<phase-slug>/` for new phased features, `phase-M-<phase-slug>/` for legacy features whose phases were created under v4.0–v4.5.0 — see the within-feature consistency invariant below.
    title: "<phase title from the Stage 4 design discussion>"
    owner: null                   # filled when a developer picks up the phase
    branch: null                  # filled when /implement cuts the phase branch on first phase-task entry
    status: planned               # planned → in-progress (at /implement phase-start) → shipped (at /implement phase-close); or dropped (taken out of the plan before anything was built — Mode 4)
    depends_on: []                # populated by per-phase /planning with developer input (initially empty); entries are phase slugs (the `slug` field of another phase entry in this array, never the position ordinal)
  - slug: ...
    ...
```

For each phase entry: `slug` is kebab-case (derived from the phase title from Stage 4's design); `title` is the phase title; `owner` and `branch` are `null` at planning time (filled when a developer picks up the phase / `/implement` cuts the branch); `status` is `planned` initially (transitions: `planned` → `in-progress` on `/implement` phase-start commit → `shipped` on `/implement` phase-close commit; or `dropped` by a Mode 4 correction before anything was built); `depends_on` is `[]` initially — the developer captures cross-phase dependencies during the per-phase `/planning` sub-invocation for that phase, and that sub-invocation updates this entry.

**Within-feature consistency invariant (phase shape follows feature shape).** A feature's phases all carry the same shape — slug-only OR M-prefixed — for the feature's lifetime. The shape is fixed at the moment the feature's first phase is materialized on disk (the Phase-shape gate inside per-phase `/planning`'s Stage 2, immediately before the Stage 2 first write to the per-phase `spec.md`). New phased features created under v4.5.1+ get slug-only phases (`phase-<phase-slug>/`, `feature/<slug>/phase-<phase-slug>`, `[<slug>/<phase-slug>][task-N]`, `feature-<slug>-phase-<phase-slug>-complete`, `[affects: phase-<phase-slug>]`). Phased features whose first phase was created under v4.0–v4.5.0 retain M-prefixed phases for ALL their phases (existing AND any additional phases added under v4.5.1+) — folders, branches, commit prefixes, tags, and `[affects:]` tags all keep the `phase-M-<phase-slug>` legacy shape. The framework recognises both shapes side-by-side across the project, so multiple features in the same project may carry different phase shapes.

**Ordinal resolver is UX-only — never persisted in artifacts.** The `phases:` array's position index supports the `/planning phase N` ordinal-resolver UX described in *Per-phase planning sub-flow → Phase resolution* (above). The ordinal is resolved at invocation time (`phase N` → `phases[N-1].slug`); it is never written into the `slug` field, into folder/branch/tag/commit-prefix surfaces, or into `depends_on:` entries. If the array is reordered (a cheap yml edit under v4.5.1+ because nothing on disk renames), "phase 2" resolves to whichever phase now sits at index 1.

The `phases:` array is the **single source of truth** for per-phase state.

Task numbering for phased features restarts at 1 in each phase as a structural property (each phase has its own per-phase `tasks.md`). The `[<slug>/<phase-slug>][task-N]` commit prefix (legacy: `[<slug>/phase-M][task-N]`; legacy-feature variant: `[<NNN>-<slug>/phase-M][task-N]`) stays unambiguous because phase-slug + task-N together identify the task across the feature's lifetime.

**If the phasing decision selected (A) phased, Stage 5 closes after producing the umbrella + `phases:` array described above** — using the *phased variant* of the closing announcement in the Artifact-summary rule (item 5), never the flat one: at this exit there is no `tasks.md` and the developer's next command is a per-phase `/planning`, so "Tasks are ready for /implement" would be false. The phased variant already says what this exit needs to say (the array is populated; per-phase folders are created lazily by each per-phase run); do not append further closing prose to it. Per-phase folders are NOT created on disk here — they are materialized lazily by per-phase `/planning`'s first write. Skip the task-drafting and backward-traceability work below — those fire later inside each per-phase `/planning` sub-invocation against that phase's scope, not at the feature-level Stage 5.  Proceed to the *Pre-Tasks checkpoint* below (still applies when parallel planning is in flight against the feature-level surface), then to the planning-quality gate (which on phased features verifies the cross-phase artifacts plus the `phases:` array shape, not per-phase task coverage — that check fires at each per-phase Stage 5).

If the phasing decision selected (B) flat, break the design into atomic implementation tasks. Each task must be:
- **Atomic** — one logical change, one commit.
- **Testable** — acceptance criteria defined before the task is sized.
- **Independent** — no implicit dependencies on in-progress tasks.
- **Scoped** — touches as few files as possible.

**Backward-traceability tables (M+ features).** For features sized M or larger, the task file leads with required tables immediately after the feature header:
- **Coverage map** — one row per spec P1 requirement, listing the task numbers that deliver it. Empty row = visible coverage gap; fix before Stage 5 closes.
- **Design-stage verification map** — one row per V-fixture (if Stage 4 declared any), listing the task that owns the assertion. Empty row = unowned verification.
- **Design component → tasks** (optional, L-sized features only) — one row per design component, listing the task numbers that create or modify it. Useful when component count is non-trivial.

S-sized features skip these tables — single-task entries are already the mapping. The tables make coverage visible at-a-glance in the task file itself, complementary to planning-quality's cross-artifact backward-traceability check (which verifies the chain conceptually; the tables verify it visibly).

**Manual smoke-test gates need unit-test-grade ACs.** When a feature relies on a manual smoke test as an exit gate (typical for integration-heavy features that can't be fully automated), the smoke test's acceptance criteria must be concrete and measurable — same standard as a unit test, just executed manually. Specific outputs, specific assertions, specific success criteria. "The system looks correct" or "no obvious errors" are not valid AC; they're vibes. Concrete AC for a smoke test: "POST to /api/users/<id>/orders returns 201; response body has `order_id` matching last_inserted_id; database row in `orders` has `status='pending'`; no error logs in the last 60 seconds." A smoke-test gate without unit-test-grade AC creates a feature exit that depends on the human's mood, not on a measurable signal.

Use the Task format from the Document formats section above. Task numbers are
assigned sequentially within their scope (the feature for flat features; the
phase for phased features) and never change — even if earlier tasks are
deleted or reordered. This preserves git history readability, since commits
reference tasks by number (`[<slug>][task-N]` for flat features,
`[<slug>/<phase-slug>][task-N]` for phased features — legacy:
`[<slug>/phase-M][task-N]` for features whose phases were created under
v4.0–v4.5.0 — with task numbering restarting at 1 each phase). Legacy
features keep `<NNN>-<slug>` in place of `<slug>`.

Any task that reaches L must be broken down **before it is written** — decompose
it here rather than recording it as one entry. Aim for mostly S tasks. The
smaller the task, the tighter the red-green-refactor cycle and the less context
degradation between start and commit. Size governs decomposition and artifact
depth; it does not govern review (see *Class and declared reviewers* in Document
formats).

**Declare each task's reviewer profile.** For every task entry, walk the trigger
table in `/implement` Step 8.1 against the work the task will do, write the
result into `Reviewers (declared)`, and render `Class` from it per the table in
Document formats.

**If the Stage-4 security screen fired on a surface this task implements, declare
`sr` — even where Step 8.1 names no row for it.** The two altitudes screen
deliberately different questions, so the design screen reaches surfaces the diff
table does not: **session lifecycle** (rotation, expiry, cookie attributes) and
**an endpoint consuming user-controlled input** are screened at Stage 4 and match
no Step-8.1 row. Your declaration is the **only** thing that carries the screen's
verdict across to implementation — the declared set is a floor, so declaring `sr`
dispatches it there regardless of what the diff trips. Miss it and the design's
security finding stops at the design: `/implement` will not re-derive it, and
Step 8.1 says so in its own stated residual. This is the one place where you, not
the table, are the mechanism. This is a forecast and it is allowed to be wrong: the dial
re-derives from the real diff at implementation and promotes whatever the plan
missed. What it must not be is *deliberately* under-declared to buy a cheaper-
looking queue. A missing declaration costs nothing at implement (the floor only
adds); a false one misleads the human reading the forecast, which is the one
thing the forecast exists for.

**Carry tags into the tasks they constrain.** When an earlier stage tagged a
claim `VERIFY-AT-IMPLEMENT` (Research's Probe-before-pin, or a Stage-4
verification precondition), carry the tag into the entry of every task that
depends on it. A tag **names the files or symbols it constrains**, so the carry
is a lookup rather than a judgment: the tag says which work it binds, and that
work's task entry gets it. An uncarried tag is invisible at `/implement` — it
cannot fire the pre-dispatch probe, and the premise it flags reaches the
implementer unchallenged. The same carry applies to a providing-component
note in the design's *Verification ground truth* block: it places that
criterion, with its method, on the named provider's task entry — a lookup,
not a judgment — unless Stage 5 resolved the coupling by reordering, in
which case the criterion stays on its own task.

**Carry parked lines into the tasks that restate them.** Before every commit
of the task list — the first, and each after a gate fix or a revision the
human asks for — read the `## Parked findings (planning-quality)` section of
the feature-level `open-questions.md`. For each line, when a task entry
restates the contract, signature, criterion or text the line's finding is
about, add that task to the line — unless the line already names it — by the
task list's path as written plus the task number (*Parked findings*), and
every such task if there are several. The line keeps its finding and its other
places; a line no task entry restates stays as it is. A write that touches
only this section does not fire the gate.

**Present the queue as an effort forecast.** The Stage 5 final summary lists the
tasks with their class, so the human sees the shape of the work before
`/implement` starts:

| Task | Class | Reviewers |
|---|---|---|
| 1 — add grid `sortable` attribute | C1 | tqg |
| 2 — validate the redirect target | C1 +security | tqg, sr |
| 3 — extract the redirect-safety module | C3 +security | tqg, pg, sc, sr |

This is where a downgrade is asked for, if it is going to be asked for at all.

**Class override — the audited waiver.**

*Upgrade* (add a reviewer): on request, always, no ceremony. One line in the
task's reviewer-set log and nothing else. Adding scrutiny is never a decision
that needs guarding.

*Downgrade* (remove a declared reviewer): an **informed waiver**. The ask names
concretely what is being waived — the risk, never the label:

> ✗ *"Downgrade task 2 from C1 +security to C1?"* — the human cannot evaluate
>   this. It asks them to trade a label for a label.
> ✓ *"This skips security review on a task that modifies the function
>   deciding whether a redirect target is safe."*

Form: the **packed** two-option Decision-request for most waivers; the full
**bulleted** Decision-request for any security waiver — naming the surface, what the review
would have looked for, and what is left unguarded. One audit line in the
feature's `.ndf/active/<slug>/decisions.md`.

A waiver binds the **declared profile only**. The promotion ratchet stays live:
a diff that trips the waived reviewer on its own facts re-promotes it and names
the waiver it overrode (`/implement` Step 8.2). A waiver is a judgment about a
forecast; it does not bind evidence that has not arrived yet. Waivers are
available here at plan review and mid-loop at `/implement`.

**Simulate the full run at each task boundary.** `/implement` cannot close a task unless the full suite is green and the build compiles — it runs the project's full verification on each task's final code — so a task boundary only holds if the task is *independently closable* at that check. Before fixing the task list, walk each boundary against that check: does this task remove or rename a token another (sibling or pre-existing) test asserts; change a signature or shape whose consumers a later task hasn't rewritten yet; or consume something a later task provides? If so, the tasks are atomically coupled — **merge them, reorder so the provider precedes the consumer, or add an explicit compatibility stub** the later task removes (record which in the task's Test plan). A change that leaves the suite red or the build broken partway through the sequence is a decomposition defect, not an implementation problem; it surfaces reliably at the *first* task close of the coupled pair — catch it here, where it costs a re-order, not there, where it costs a re-plan.

**Cross-check contracts across tasks (composition, not per-task).** Two tasks can each be correct alone and break when composed: one ships a shape, strips a field, or fixes a value that another depends on the opposite of — and the reviewers, who see one task's diff at a time, cannot catch it. When a task **produces** a contract another task **consumes** — a data shape, a field's presence/absence, a route, an event, a status — state the contract once and verify the producer's output matches every consumer's expectation across the whole task list before Stage 5 closes. The dangerous case is the one a green suite hides: a consumer task whose test *mocks* the producer's response with a field present, so both tasks pass in isolation — while the shipped producer omits that field, and only the composed system breaks. (Where the consumer's real test would instead go red, the task-boundary rule above already catches it — this rule is for the mismatch that stays green.) This seam is invisible to any single per-task review, so reconciling the contract is the plan's job, at whole-list scope — not the implementer's to discover mid-build. **The task-boundary rule above asks whether each task closes alone; this asks whether two tasks' contracts agree even when both are green.**

**Spec-the-wire (test plan rule for tasks introducing external-API mocks).** If a task's test plan introduces a NEW mock of an external API (HTTP status, response shape, header, error code, schema), the task entry must name the contract source — a doc URL, a Context7 query, a spec section reference, or the observed values recorded from a Probe-before-pin run at Research (self-attested, like a spec-section reference — the scratch probe itself is removed after, so record the values, not the path). The mock values cited in the task entry must match the source verbatim. The same cite goes into the test docstring at implementation time. If no source is available, the task entry names "no source — implementation-derived" explicitly so test-quality-gate can flag it for review. The rule applies to NEW external-API mocks; pre-existing untouched mocks are not retroactively flagged. Internal-service mocks (where the contract is owned in-codebase) don't require external cites. Tasks that mock no external APIs are unaffected.

**Pre-Tasks checkpoint (parallel planning only).** If this feature's planning started while a preceding feature was still implementing (parallel planning per METHODOLOGY's "Working with features" section), run the pre-Tasks checkpoint now — before invoking the planning-quality gate. Pull the preceding feature's branch and re-read its `current-state.md`, `decisions.md`, and spec/design. Check for any `[affects: feature-<slug>]` entries targeting this feature. If assumptions have shifted, update the spec, design, or task list before proceeding. Every `[affects:]` tag must be explicitly addressed (these are propagated from sister features via the chat-notify-on-write convention; resolve each in the current plan before proceeding). If you are not doing parallel planning, skip this step.

**If the pre-Tasks checkpoint reveals fundamental invalidation** — e.g., the preceding feature pivoted its architecture and this feature's spec is built on assumptions that no longer hold — do not attempt to patch the task list. Escalate to the team immediately. The response depends on severity: (a) if the design is wrong but the spec is sound, re-run Stage 4 (Design) with the updated context; (b) if the spec itself is built on invalid assumptions, re-run from Stage 2 (Specify); (c) if the preceding feature is still in flux, defer this feature's planning entirely until the surface stabilizes (parallel planning falls back to serial when the preceding surface isn't yet stable enough to plan against). The cost of re-planning is always less than the cost of implementing against a wrong plan.

**Gate:** After writing the task list (and after the pre-Tasks checkpoint if applicable), invoke the planning-quality agent — unconditional, per the Planning-quality gate rule in the command body. This invocation is especially important because it triggers check #6 (backward traceability) for the first time: the agent verifies that every P1 requirement has a task, every design component has a task, and every interface has both implementation and test tasks. After PASS, carry parked lines into the tasks that restate them (above), then commit per the Commit checkpoints rule (`[plan][tasks] <slug>`, or `[plan][tasks] <slug>/amendment-<NN>` for amendments); a revision before approval carries them again before its commit.

**If planning-quality returns CRITICAL findings** (e.g., a P1 requirement has no task): identify the root cause — missing task, misaligned design, or underspecified requirement. Fix at the appropriate level: add tasks for coverage gaps, revise the design if a component was missed, or clarify the spec if a requirement was ambiguous. Then re-run planning-quality to confirm all CRITICALs are resolved. Do not advance to human review with unresolved CRITICALs. HIGH findings block the same way. MEDIUM and LOW findings follow the Planning-quality gate rule's ladder; whatever it parks is named in the human-review summary — the human can still call for any of it to be fixed before approving — and a parked MEDIUM about a task is picked up when `/implement` opens that task. No implementation without approval. **This final review is blocking in both the interactive and run-through paths** — a confirmed run-through (Stage 1 pacing) converges here for the human's single review of the complete plan before `/implement`.

## Planning retrospective

Before handing off to implementation, one check on what only the finished plan
shows: did a Clarify answer end up not mattering to the design or the tasks, or
did the task breakdown turn out too granular or too coarse for this type of work?
Skip anything already filed, or already reported as not filed, earlier in this
session. If yes, and it clears the Methodology-awareness bar in CLAUDE.md, run
`/field-note` to capture it — the slash command drafts a structured submission
from project context, shows you the draft, and files it to your project's
field-notes repo. If nothing stood out, proceed — don't force an entry.

## After all stages

Stop. Do not write any code. The plan is the contract. Implementation follows
the plan via /implement. (The closing announcement — flat: *"Tasks are ready for /implement"*; phased: *"The phase breakdown is ready"* — is delivered as part of the Stage 5 final artifact summary, see the Artifact summary rule item 5, after the Planning retrospective check resolves.)
