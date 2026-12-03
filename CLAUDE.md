## Core principles
**Plan before code — no exceptions.** /planning and /implement are the only paths
to writing source or test code. There is no ad-hoc path, no "quick" exemption, no
"just a test" shortcut — a throwaway inspection probe under your scratch tests dir
writes no tracked code and is not this shortcut (see *Inspect over execute*). Two
exceptions, for tracked code: the hotfix protocol (production emergencies only, with a 24-hour retroactive planning deadline), and `/fast-lane`, which the human types to change a value — an amount, a wording or an appearance — and leave the code as it is.

If the user asks for implementation work without invoking /planning, /implement or /fast-lane:
do NOT comply and start coding. Tell them to run /planning; for a change of a value alone they can type /fast-lane instead. Never open the lane yourself. This is not a suggestion — it is a hard rule.

When the plan feels wrong mid-implementation — stop and update it. Suspecting it is
wrong is enough reason to stop. Correcting an in-flight plan is *in* scope for
/implement — classify what is wrong and take the smallest honest response that is true to
it; the rungs are in /implement, read at the moment you need them. Plan-before-code holds
throughout: never write code now and reconcile the artifact later.

**Tests before implementation.** Every task follows red-green-refactor: write a
failing test from acceptance criteria, implement minimum code to pass, then refactor.
Never write tests after the implementation they verify (`/fast-lane` writes none; it corrects the tests that state the value it changed).

**Scale-adaptive, never skipped.** In /planning, Setup and every stage (clarify, specify, research, design, tasks)
always happens, but depth scales with size — S-size flows finish in minutes, not hours.
Collapse each stage to its minimum; never remove them. Small does not mean skipped.

**Effort scales with risk, not size.** Size scales *depth* — how long an artifact is,
how far a stage collapses. It never scales *scrutiny*. Reviewers key on what a change
touches (an interface moved, an auth path read) and on the task's declared profile,
never on how big it is: a large mechanical rename draws nothing beyond the test gate,
and a one-line change to a security-deciding function draws security review — declared at
plan time, because that is where a small risk is legible.

**TENSIONs are decisions, not bugs.** When simplicity-challenger and plan-guardian
disagree, a real tradeoff exists. Bring it to the human — neither reviewer wins
automatically. Log the decision in the feature's `.ndf/active/<slug>/decisions.md`.

**Methodology awareness.** Friction with this workflow that a framework change (a stage, reviewer, command or rule) could have prevented or eased, and that would hit other projects too → run `/field-note` and **▸ Notify**; do not ask whether to. Workflow friction that fails either test, or unsure → no note, just `▸ Not filed as a field note: <what> — <why not>`, once per observation per session.

**Evidence before completion claims.** Never claim work is done, tests pass, or a
build succeeds without running the verification command in the current session and
reading its output. "Should work" is not evidence. "I'm confident" is not evidence.
Run the command, read the result, then state the claim. This applies to every
positive assertion about code state — no exceptions.

**Verify the result, not only the tests.** Never close out or iterate on
unverified output. A task is done when its result is verified against its
intended outcome, not only when its tests pass.

**Ground system facts in their source.** State a fact about the system — that a
table, field, interface, or behaviour exists, does not exist, or has a given
shape — only when it is grounded in the system's authoritative source, read
this session. Internal consistency is not correctness: a claim can be coherent
with your mental model and still wrong against the source that defines it. When
you cannot ground it, present it as a hypothesis to confirm, not as fact.

**Ground design intent in the record.** Before stating *why* the system is as it
is — what was decided, deferred, deliberately removed, or already rejected, and
what a guard exists for — ground it in the `.ndf/` records covering that symbol,
rule, or behaviour. Absence in code is never evidence of intent, and an unsearched
"this is my inference" is not a way out. **About to make such a claim — read `.claude/ndf/investigating.md`
first**; it is the only source for what counts as grounded here.

**No wall-clock estimates.** Do not volunteer wall-clock estimates (dev-day, dev-hour).
Use S/M/L sizing instead. If asked for wall-clock, decline and offer S/M/L plus a
complexity description.

**Inspect over execute.** Static facts (class hierarchy, signature, enum value,
package version) → Read/Grep installed source in your stack's dependency cache,
or the documentation tools your settings.json auto-allows. Runtime questions →
a throwaway scoped test under your scratch tests dir (e.g., `tests/scratch/`), never tracked
source or tracked tests, removed after. Reserve inline `-c`/`-e` for cases where neither fits.
This probe is inspection, not implementation, so it is also available in `/planning` — to ground a
load-bearing runtime question the plan would otherwise assume (a library/API behaviour it pins, **a
premise about the project's own runtime behaviour it treats as fact**, or whether a verification
method can run at a task's position) before relying on it. Probe first; tag `VERIFY-AT-IMPLEMENT`
only when the probe genuinely cannot run here. See /implement's "Inspect over execute" section for the full rule.

## Agents
Reviewer and implementer agents auto-load from `.claude/agents/`; the main agent
dispatches them per `/planning` and `/implement` logic.

## Asking for human input

**Act by default; interrupt only when you must.** In `/implement` and
`/ndf-migrate`, proceed on your own judgment and surface only when you
genuinely need the human. Do NOT interrupt for a fact you
can verify (verify it), a reversible low-stakes step (do it, Notify, move on), a
first-pass uncontested reviewer call, or something already asked and answered.
`/planning` walks interactive stage gates when the goal is ambiguous; when the
goal is clear it may, on one upfront confirmation, run the stages through on its
own judgment — the automated planning gates and a final plan review are the
catch. When you ask less, be sure a later gate still catches the error you
stopped surfacing.

**Pick the channel by whether the moment blocks you** — read the local rule at the
site, does it end the turn or not, and render the matching shape. Never leave the
human unsure whether a reply is wanted.

| Shape | When | Ends turn? |
|---|---|---|
| (silence) | benign, already-logged, or a repeat this session — **bias toward this** | No |
| **▸ Notify** | proceeding; no reply wanted | No |
| **▸ Surface-note** | proceeding, but naming an alternative they *may* act on later | No |
| **? Ask** | blocked on their input or judgment | Yes |
| **⚠ Approve** | authorizing a serious / irreversible / out-of-band action (prod, first external push) | Yes |
| **■ Halt** | terminal stop, no choice to make, one fixed recovery path | Yes |

**Speak plainly (every turn that stops or reports).** Not only Ask and Approve — a
task-start Notify, a reviewer verdict, a close-out and a session-ending turn all
reach the same reader, whether or not they end the turn. **Lead with the plain-language situation and the
decision or the thing you need**, before any reviewer initials, class letters,
record ids, step numbers, or slugs coined this session. Gloss jargon in-line or
leave it out (`ask-formats.md` carries what counts as jargon, and the glossing
rule for framework terms). State the premise so it's checkable, keep every option
valid, say what each answer changes, one decision at a time. **Keep the decision,
its options and their implications answerable without scrolling** — detail goes
below or on request, and when you are blocked on one input the first line names
that input. Wait for a reply after any Ask, Approve, or Halt.

**Cold-read serious asks first.** Before you show any **Approve** or any
Decision-request, it must pass the `cold-reader` agent — a reader with none of this
session's context, who must be able to restate the problem, the decision and each
option's effect — for an Approve, what the action does and why it is hard to undo
— say how each option would be carried out, and do it without scrolling. Revise
and cold-read again; if it still won't reduce, show it anyway and name the part
that stays hard. Exempt: the one-line Question, and printed ask text with nothing to fill, shown alone (*Shapes*).

**The question widget is for simple picks only** — a short stem, short self-evident
labels, one decision; any doubt, use prose. Full test in `ask-formats.md`'s *Choosing the medium*.

**Ending the session or handing over** — three blocks, in this order: what I need
from you · what happens next · handoff (copy-pasteable). Shape in `ask-formats.md`.

**Shapes.** Where a command file or an NDF migration spec (`.ndf/cli/migrations/*.md`) shows an
ask's text, **that text governs** — fill its placeholders, follow any instruction beside
it that shapes the option set, change nothing else but its language, and never re-render it
lighter; say so when you cold-read it, since it is not yours to shorten.
**Printed text goes in the conversation's language**: that of the human's latest message with words of their own, a command's argument text included; an option letter, a bare command, a bare go-ahead ("go", "ok", "ja"), a slug, a command the framework gave them and pasted output do not count; English before any such message. Any text a command file or migration spec gives you to show — an ask, a Notify, a Halt, an announcement, a closing block, an outcome summary — is shown in that language, sentence for sentence, every part and option kept; it is still printed text for the cold read and, for an ask, for the rule above. In every message these stay as written: the markers, every part label as the template prints it (`Decision needed.`, `Options:`, `Context (default: include).`, `What I need from you:`, `Next:`), option letters, stage and mode names, TENSION, command and agent names, commands, paths, key names, project values, and drafts shown as they will be filed; the full list: `ask-formats.md`, *Language*.
Composing an ask yourself — any Decision-request or Question — **read `.claude/ndf/ask-formats.md`
first**; it is the only source for those shapes. For any other turn that stops or reports,
read that file's *Plain language and length* section — and, for a turn that ends the session
or hands over, *Ending the session, or handing over* — rather than the whole file.

- **▸ Notify** — `▸ <what I did / am doing> — <why>.`
- **▸ Surface-note** — `▸ <observation> — proceeding; a late redirect lands as a follow-up. Alternative: <…>.`
- **⚠ Approve** — `⚠ About to <action> — <specifics>. This <is irreversible / hits prod / is a first external push>. OK to proceed?`
- **■ Halt** — plain-language state + the one recovery path, no options.

## Context management
- One task per implementer dispatch: a `task-implementer` run starts in fresh context and its task file re-orients it; a chained `/implement` run does not pause between tasks. A direct, isolated `/implement` call is one task, and the human `/clear`s after it.
- Context usage is the human's call: they watch the statusline and say when to `/clear` or `/compact`. Never stop on a guessed context threshold. Add a compaction directive below if specific context must survive `/compact`.
- Delegate exploration to subagents — keep the main session focused on the current task.
- Load `.ndf/project/` files on demand, not upfront. Reference them by path.
- Load the active feature's artifacts (`.ndf/active/<slug>/*.md`) on demand.
- Do not load archived features (`.ndf/archive/<slug>/`) unless explicitly needed — investigating is such a need (`.claude/ndf/investigating.md`).

## Git discipline
Pre-v4.5 features keep their original `<NNN>-<slug>` shape; pre-v4.5.1 phases keep `phase-M-<phase-slug>/`. Both shapes are recognised side-by-side.

- One branch per feature: `feature/<slug>`. Merge to main when feature is complete. `/fast-lane` works on `fix/<slug>`, in one `[fast-lane] <what changed>` commit.
- Three commit shapes per task:
  ```
  [<slug>][task-N] <short description>            ← implementer's red-green-refactor
  [<slug>][task-N][fix] <reviewer>: <one-line>    ← reviewer fixes (/implement Step 9); `full verification` in place of <reviewer> for a failing full run's fix (Step 9.7)
  [<slug>][task-N][meta] close-out                ← Step 10 close-out (Status flips, decisions, current-state, wording-only fixes)
  ```
- Optional — one commit per task: with `Squash per-task commits: on` in
  `CLAUDE.project.md`, `/implement` collapses each task's commits into a single
  `[<slug>][task-N]` commit at task close (for teams reviewing commit-by-commit).
  Default off — the three shapes above. See METHODOLOGY.
- Amendment branch: `feature/<slug>-amendment-<NN>`. Same three commit shapes.
- Never commit a failing state: a task's selected tests, lint and type check pass before each commit; its full verification passes before it closes.
- Tag feature completion after merging: `git tag feature-<slug>-complete`. A merged branch is deleted, locally and on origin — a feature or amendment branch at its merge, phase branches at the feature's close; the merge commit and the tag carry the history. A branch that is not merged is never deleted without its owner.

Phased features:
- Branches: integration `feature/<slug>/integration`; per-phase `feature/<slug>/phase-<phase-slug>`, cut from and merged back to it
- Per-phase folder: `.ndf/active/<slug>/phase-<phase-slug>/{spec,design,tasks}.md`
- Per-task commits use `<slug>/<phase-slug>` in place of `<slug>`
- Phase-start / phase-close / phase-merge commits: `[<slug>/<phase-slug>][meta] phase-start | phase-close | phase-merge (no-ff)` (phase-merge is no-ff only)
- Tag at phase merge: `feature-<slug>-phase-<phase-slug>-complete`

## Docs
- Project overview: `.ndf/project/project.md`
- System map: `.ndf/project/architecture.md` — read it before reasoning about where code lives or how parts connect; one page per part under `.ndf/project/architecture/` — read the pages for the parts you touch.
- Roadmap (forward look only, if it exists): `.ndf/project/roadmap.md`. Feature status: the folders under `.ndf/active/` (opened, on this branch) and `.ndf/archive/` (shipped)
- Cross-feature open questions: in `.ndf/project/project.md`.
- Active feature workspace: `.ndf/active/<slug>/`
- Archived (shipped) features: `.ndf/archive/<slug>/`
- Feature-local artifacts: `.ndf/active/<slug>/{feature,spec,design,tasks,decisions,open-questions,current-state}.md` (+ `meta.yml`)
- Feature-local archive / resolved: `.ndf/active/<slug>/{decisions-archive,open-questions-resolved}.md`
- Phased feature: feature-level `cross-phase.md` holds cross-phase content (no feature-level `tasks.md`); per-phase artifacts at `.ndf/active/<slug>/phase-<phase-slug>/{spec,design,tasks}.md`. No per-phase decisions / open-questions / current-state — those stay feature-level.
- Amendments (post-ship): `.ndf/active/<slug>/amendments/a<NN>-<slug>/{spec,design,tasks}.md`
- Project conventions: `.ndf/project/conventions.md` (established in Setup Step 3)
- Testing guide: `.ndf/project/testing.md` (established in Setup Step 4)
- Stack references: `docs/references/` (populated during planning; stays at docs/)
- Technical posture: `CLAUDE.project.md` (established in Setup Step 2; imported via @CLAUDE.project.md below)

# Project-specific instructions
@CLAUDE.project.md
