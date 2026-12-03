---
name: field-note
description: >
  Capture a methodology observation about the Nandu Development Framework
  (NDF). Run it whenever the user asks for a note about friction with a stage,
  a reviewer, a command, or a rule — anything that feels wrong, surprisingly
  effective, heavy, or missing. Run it yourself only for friction that clears
  this command's bar (a framework change could have prevented or eased it, and
  it would hit other projects too); then file the note and Notify rather than offering
  to. Drafts a structured submission from the current project's context, shows
  you the draft, and files it to your
  client's private field-notes repo for Nandu to triage.
allowed-tools: Read, Write, Edit, Bash, Glob, Grep
---

**This is a directive — begin the workflow now.** When `/field-note` is invoked, this entire user turn is a directive to run the 8-step workflow below, not a request for conversation about the surrounding work. The same applies when you reach it yourself from a methodology-awareness moment rather than being asked and the observation clears the bar below: run it, do not raise it as a suggestion first. If the **user** invoked it while another command (`/planning`, `/implement`) is in progress, pause your work on it: do not write further on the active task, do not commit any in-progress edits made by that command, and begin Step 1 of `/field-note` immediately. A **self-triggered** run interrupts nothing — it is part of the work you are already doing, so the host command's own sequence (including its commits) continues normally. The active workflow's chat context (decisions made, files surveyed, the current task or stage) remains in this main-session conversation. When `/field-note` finishes (Step 8 confirms the submission landed), tell the user the field note is filed. **If the user invoked it**, ask whether to resume the prior workflow. **If you reached it yourself**, there is nothing to resume from their side: post the ▸ Notify and carry straight on with the work you were doing — do not pause it, do not ask, and do not suspend that command's own commits (see Step 8). **Two resume shapes:** if the prior command was running directly in the main session (no `task-implementer` subagent dispatched), resume is a true continuation — the chat context is intact and you pick up from where you paused. If the prior command had dispatched a `task-implementer` subagent that was mid-task when `/field-note` interrupted, the subagent's context died when its dispatch returned (subagents cannot be paused-and-resumed); resume in that case means re-dispatching `task-implementer` for the same task, which re-discovers the task spec from the feature's `.ndf/active/<slug>/tasks.md` (or the legacy `<NNN>-<slug>` folder variant, or the per-phase, amendment, or hotfix variant per the branch shape — phase folders are `phase-<phase-slug>/`, legacy `phase-M-<phase-slug>/`) and starts fresh — partial work in the killed subagent's context (drafted failing test, inspect-over-execute findings) is lost. When asking the user, name which shape applies so they can decide. Start Step 1 immediately — do not respond conversationally about the active work before beginning.

## The bar — self-triggered runs only

Before Step 1 of a run you reached yourself, check the observation against both tests:

- **Framework-caused.** A change to the framework — a stage, a reviewer, a command, a rule — could have prevented or eased it. Friction whose cause is this project's code, stack, tooling or setup, or an LLM, network or infrastructure hiccup, fails.
- **General, not project-specific.** It would hit another project doing the same kind of work. Friction that comes from a quirk of this project or of this moment fails.

Both pass → run the workflow. Either fails, or you are unsure → do not run it. Post one line — once per observation per session — and carry on with the work you were doing:

```
▸ Not filed as a field note: <the observation, in a few plain words> — <why not: e.g. specific to this project, a tool or infrastructure issue, not clearly the framework's>.
```

The user can still ask for that note, and a note the user asks for is filed without this check — their request is the authorization. The bar decides only whether to file; it never goes into the note, which stays observable facts only (Step 3).

You are running an NDF field-note capture from inside the project.

This command's per-step questions are deliberately rich — they direct you to gather framework-aware context that a Nandu reviewer needs to act on the observation. **Do not skip steps. Do not improvise the template's section structure.** The frontmatter fields and section headings are load-bearing for Nandu's triage pipeline; downstream tooling and the human reviewer rely on them.

## Step 1 — configuration check

Confirm this is an NDF project, then resolve the field-notes credentials and target repo. All marker-backed reads go through the CLI; the per-developer PAT is read directly from disk as the documented secrets carve-out.

- **NDF project check** — run `ndf is-project`. Exit 0 means the marker exists and parses; exit non-zero means this isn't an NDF project — abort with: `This project is not an ndf project. Run "ndf init" first.`
- **Per-developer credentials** — read `fieldnotes_pat` (GitHub PAT with write access to the project's field-notes repo) from `~/.config/nandu/config.json` (mode 0600). This direct read is the secrets carve-out — PATs are not exposed via `ndf config get`.
- **Per-project target repo** — run `ndf config get fieldnotes-repo`. The CLI handles the marker-first / legacy-config-fallback resolution internally; consumers don't read the marker file or the legacy config layout directly.
- **Framework version** — run `ndf config get version`. Captured here so the configuration check exercises every value Step 4 / Step 5 will need from the marker.

If `fieldnotes_pat` is missing/empty OR the resolved `fieldnotes_repo` is missing/empty, abort with this message:

```
The field-note system is not configured on this machine.

Set the missing piece(s):

  - To set your tokens (per-developer, one time per machine):
      ndf login

  - To set fieldnotes_repo (per-project, committed):
      ndf init --fieldnotes-repo=<owner/repo>     (from a fresh project)
    Or run: ndf config set fieldnotes-repo <owner/repo>

Tokens come from your team's secure credential share. The repo path is
per-project and should already be committed in .ndf/cli/install.json by the project
owner — coworkers cloning the project pick it up automatically.
```

Stop. Do not proceed to subsequent steps.

## Step 2 — drain offline queue (if any)

Before drafting a new submission, drain `~/.config/nandu/field-notes-queue/`. The queue directory is machine-global — it may hold submissions filed from other projects on this machine, each targeting its own field-notes repo. For each `.json` file present, in chronological order (filename starts with timestamp):

1. Read the queued payload. Each file has shape `{filename, repo, content_md, commit_message, queued_at}`.
2. Resolve the target repo for this entry: use the payload's `repo` field. If the payload has no `repo` field, use the current project's resolved `fieldnotes_repo` from Step 1.
3. Attempt the GitHub Contents API PUT against that target repo (see Step 7 for the exact call shape, with this entry's target repo as `$REPO`).
4. On 2xx response: `rm` the queue file.
5. On non-2xx: leave the file in place; do **not** retry within this session.

Report tersely: `Drained N queued submissions, M still pending.` If the queue was empty, say nothing — no need for noise. Then proceed to Step 3.

## Step 3 — capture the initial observation

Take the observation from whichever trigger fired. **User-triggered** — take it from the slash invocation's argument, or ask what they want to capture; listen for the moment they noticed something worth recording. **Self-triggered** (you hit the friction yourself, per the methodology-awareness rule, and it cleared the bar above) — you already have it: write it from what you just observed. Do **not** stop to ask the user what to capture, and do not ask them to confirm the observation is worth recording; clearing the bar was the decision.

Write a one-paragraph **observable description** of the observation, grounded only in facts visible in this project:

- What command was active? (`/planning`, `/implement`, a specific stage, a specific reviewer)
- What was unexpected, surprising, or notable?
- What did the agent do? What did the human do? What was the literal output?
- Cite file paths, commit shas, or output excerpts only when they make the observation make sense.

**Hard constraint: only describe observable facts.** Do not infer agent reasoning, root causes, motivations, or counterfactuals. Reasoning is the Nandu reviewer's job. If you don't know a detail, leave it out — incomplete is better than fabricated.

## Step 4 — gather framework-aware project context

Before drafting (Step 5), use your project access to gather the context the submission needs. Each item below is required if applicable; explicitly note when something doesn't apply rather than skipping silently.

**Framework version.** Run `ndf config get version` and capture the value for the draft's `framework_version` frontmatter field. Step 1's `ndf is-project` already gated on whether this is an NDF project, so no abort path is needed here.

**Where in the framework.** Identify:
- Which command was active (`/planning`, `/implement`, `/fast-lane`, neither?).
- For `/planning`: which phase — Setup or one of the stages (Clarify, Specify, Research, Design, Tasks). For Setup: which sub-step (Step 1 project.md, Step 2 CLAUDE.project.md, Step 3 conventions.md, Step 4 testing.md). For Stage 1+: which mode classification was selected (`feature-create`, `feature-amend`, `feature-reopen`, `scope-correction`, `S-collapse-auto`, `structural-restructure`).
- For `/implement`: which step (1-12 from the workflow), which sub-step (Step 8.1 reviewer-set checklist, Step 8.2 diff sanity check, Step 8.3 dispatch, etc.).
- For `/fast-lane`: which step (1-8), and which stop ((a)-(e)) fired, if any.
- Which reviewers fired or should have fired (`planning-quality`, `simplicity-challenger`, `plan-guardian`, `security-reviewer`, `stack-canon-reviewer`, `test-quality-gate`).

**Branch and recent activity.** Run:
- `git -C "$CLAUDE_PROJECT_DIR" branch --show-current` — current branch
- `git -C "$CLAUDE_PROJECT_DIR" log --oneline -10` — recent commits
- `git -C "$CLAUDE_PROJECT_DIR" diff --name-only HEAD~5..HEAD 2>/dev/null` — files changed recently

Branch-shape probe (v4.5+ canonical shape is slug-only at the feature level, and v4.5.1+ phases are slug-only too; legacy v4.0–v4.4 features still carry the `<NNN>-` prefix and are recognised side-by-side, and phases created under v4.0–v4.5.0 carry the `phase-M-` prefix and are also recognised). Match against `^feature/([0-9]+-)?<feature-id>(/phase-(?:[0-9]+-)?<phase-slug>|/integration|-amendment-<NN>)?$` where `<feature-id>` is the slug portion and the inner phase segment recognises both `phase-<phase-slug>` (slug-only, v4.5.1+) and `phase-M-<phase-slug>` (legacy, v4.0–v4.5.0). If the branch is `feature/<slug>/phase-<phase-slug>` (legacy `feature/<slug>/phase-M-<phase-slug>`, or legacy `feature/<NNN>-<slug>/phase-M-<phase-slug>`) — the per-phase branch inside a phased feature — match this shape first since it is more specific than the bare feature shape, and read `.ndf/active/<slug>/phase-<phase-slug>/tasks.md` (legacy `.ndf/active/<slug>/phase-M-<phase-slug>/tasks.md`, or `.ndf/active/<NNN>-<slug>/phase-M-<phase-slug>/tasks.md`). If the branch is `feature/<slug>/integration` — a phased feature's integration branch — there is no feature-level `tasks.md`; read `.ndf/active/<slug>/meta.yml`'s `phases:` array instead. If the branch is `feature/<slug>` (or legacy `feature/<NNN>-<slug>`), read `.ndf/active/<slug>/tasks.md` (or the legacy `<NNN>-<slug>` folder) if it exists — the task entry is part of the framework state. If the branch is `feature/<slug>-amendment-<NN>` (or legacy `feature/<NNN>-<slug>-amendment-<NN>`), read `.ndf/active/<slug>/amendments/a<NN_PADDED>-*/tasks.md` (or the legacy folder variant). If the branch is `hotfix/<slug>`, read `.ndf/active/hotfix-<slug>/tasks.md`.

**Reviewer or verification output.** If the observation involves a `/implement` run, check `.claude/orchestrator/last_verification.log` if present — it has the literal verification command output.

**Feature plan context.** Identify which feature the current branch corresponds to via its folder under `.ndf/active/` (the branch's slug names it). If the branch is on an amendment, also note the parent feature's ship date (`shipped_at` in its `meta.yml`) if available.

For each piece of context: include only what's relevant to making the observation make sense. Don't dump full file contents — cite paths and short excerpts.

## Step 5 — draft the submission

Compose a markdown document matching this template exactly. **Do not improvise the structure** — every field below is required (use `n/a` if a field doesn't apply).

```markdown
---
client: <slug from config's fieldnotes_repo, e.g. "<client-slug>">
project: <project name — read from CLAUDE.project.md's H1, or use the project directory name>
framework_version: <from .ndf/cli/install.json>
submitted_at: <ISO 8601 UTC, e.g. 2026-05-02T20:00:00Z>
slug: <kebab-case one-line summary, e.g. "implement-step5-verification-confusion">
---

## What happened

<one paragraph from Step 3, grounded in observable facts only>

## Where in the framework

- Command: <e.g. "/implement", or "n/a" if this happened outside a command>
- Stage / step: <e.g. "Step 5 verification snapshot", or "n/a">
- Mode classification (/planning Stage 1+ only): <e.g. "S-collapse-auto", "structural-restructure", "scope-correction" (incl. an in-flight correction arriving from /implement), or "n/a">
- Reviewers involved: <list, or "none">

## Observed behavior

<details from Step 4: literal output, file paths, commit shas, reviewer outputs>

## Expected behavior

<what the user thought should happen — or, on a self-triggered note, what the framework's own rule led you to expect — distinct from what actually happened>

## Why this matters

<one line — significance for framework iteration. e.g. "Reviewers shouldn't fire on hotfix branches" or "verification snapshot redirection broke when path contained spaces">

## Project context

- Branch: <current branch>
- Recent activity: <git log oneline summary>
- Files touched recently: <list, or "none">
- Feature / task file: <path to task file if applicable, or "n/a">
```

The `slug` is a kebab-case one-line summary you generate from the observation — the user's, or your own on a self-triggered run. The filename is `<YYYY-MM-DD>-<slug>.md` (today's UTC date). Generate the date with `date -u +%Y-%m-%d`.

If the filename would collide with an existing submission for the same day (the user is filing two notes about the same topic, slug collision), append `-2`, `-3`, etc. to the slug. To detect collision, do a HEAD request on the GitHub Contents API for the candidate filename — see Step 7 for the URL shape.

## Step 6 — show the draft, then file (no approval gate)

The trigger is the authorization to file — whether the user asked for this note, or you reached it yourself and it cleared the bar. Do **not** ask a separate "submit as written / approve?" question, do **not** offer to file it, and do **not** wait for a go-ahead — show the draft for transparency, then proceed straight to the push in the same turn. An observation worth a note is worth filing; asking first is the ceremony this step exists without.

Render the full draft (frontmatter + body) as a ▸ Notify — for the record, not for sign-off — then continue directly to Step 7:

```
▸ Filing this field note to <fieldnotes_repo>:

<full draft: frontmatter + body>
```

Do not end the turn here; there is no reply to wait for. Go to Step 7.

The content that would actually warrant a hard stop — secrets, cross-project content, unrelated source, invented facts — is already excluded at draft time by Step 3's observable-facts rule and the Hard rules, not by a gate here. If the user spots something off in a filed note afterward, handle it as a follow-up (file a correcting note, or leave it for Nandu's triage); there is no pre-push approval and no edit loop.

## Step 7 — push via the GitHub Contents API

Read `fieldnotes_pat` directly from `~/.config/nandu/config.json` (secrets carve-out — PATs aren't exposed via `ndf config get`). Read `fieldnotes_repo` via `ndf config get fieldnotes-repo` — the CLI handles marker-first / legacy-config-fallback resolution internally. Both were validated for presence in Step 1.

The submission filename is `<YYYY-MM-DD>-<slug>.md` (e.g. `2026-05-02-implement-step5-verification-confusion.md`). The submission lives at the repo root.

Resolve the values used by both sub-steps once, up front:

```bash
TOKEN=$(jq -r .fieldnotes_pat ~/.config/nandu/config.json)
REPO=$(ndf config get fieldnotes-repo)
PROJECT_NAME="<from Step 5 — CLAUDE.project.md's H1, or the project directory name>"
```

### Step 7a — seed repo README on first push

Before pushing the submission, check whether the repo has a `README.md` at the root. If missing, seed it as a separate commit so anyone cloning the field-notes repo (Nandu triagers, project coworkers) sees what it is and how it's used. This is best-effort — if seeding fails, log a one-line warning and proceed to Step 7b regardless. The submission push is what matters.

```bash
README_STATUS=$(curl -sS -o /dev/null -w "%{http_code}" \
  -H "Authorization: token $TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "https://api.github.com/repos/$REPO/contents/README.md" 2>/dev/null || echo "000")

if [ "$README_STATUS" = "404" ]; then
  README_TEMPLATE=$(cat <<'EOF'
# __PROJECT__ — NDF Field Notes

This repo is the field-notes inbox for the **__PROJECT__** project. Submissions arrive via the `/field-note` slash command in Claude Code; Nandu reviews them and ships resulting changes through `ndf update`.

## What goes here

Methodology observations about the Nandu Development Framework — friction with a stage, a reviewer, a command, or a rule; anything that felt wrong, surprisingly effective, heavy, or missing. Project-specific decisions and implementation bugs do not belong here.

## Format

One file per submission, named `YYYY-MM-DD-<slug>.md`, at the repo root. Use `/field-note` to generate submissions — do not hand-write them; the command produces the structured frontmatter and required sections that downstream triage relies on.

## Lifecycle

Submissions stay at the repo root until processed. After Nandu addresses an observation in a framework release, the submission is moved to `processed/` with a `**Processed in:** v<X.Y.Z>` footer.
EOF
  )
  README_CONTENT="${README_TEMPLATE//__PROJECT__/$PROJECT_NAME}"
  README_B64=$(printf '%s' "$README_CONTENT" | base64)
  README_PAYLOAD=$(jq -nc \
    --arg msg "init: seed field-notes README for $PROJECT_NAME" \
    --arg content "$README_B64" \
    '{message: $msg, content: $content}')

  curl -fsS -X PUT \
    -H "Authorization: token $TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    "https://api.github.com/repos/$REPO/contents/README.md" \
    -d "$README_PAYLOAD" \
    || echo "warn: README seed push failed; continuing with submission" >&2
fi
```

`PROJECT_NAME` is the same value used in the submission's `project` frontmatter field (Step 5: `CLAUDE.project.md`'s H1, falling back to the project directory name). Do not invent or rephrase the README template — push it verbatim with only the `__PROJECT__` placeholder substituted. The template's structure is the contract for what coworkers and triagers see when they clone the repo.

If the HEAD probe returns anything other than 200 or 404 (e.g. 401 unauthorized, network failure), skip the seed silently and proceed to Step 7b — the submission push will surface the same auth or network problem with proper error handling.

### Step 7b — push the submission

Build the API call:

```bash
FILENAME="<YYYY-MM-DD>-<slug>.md"
COMMIT_MSG="field note: <slug>"
CONTENT_B64=$(printf '%s' "<full markdown body>" | base64)

PAYLOAD=$(jq -nc \
  --arg msg "$COMMIT_MSG" \
  --arg content "$CONTENT_B64" \
  '{message: $msg, content: $content}')

curl -fsS -X PUT \
  -H "Authorization: token $TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "https://api.github.com/repos/$REPO/contents/$FILENAME" \
  -d "$PAYLOAD"
```

Use `printf '%s'` (no trailing newline) for the content so the base64 matches exactly. Use `jq -nc` to build the JSON payload — never string-interpolate the content into JSON, it breaks on quotes and backslashes.

Read the response. Three cases:

- **2xx (Created or OK):** parse `commit.html_url` from the response — that's the submission's permanent URL. Proceed to Step 8.
- **422 Unprocessable Entity** with `"message": "Invalid request.\n\n\"sha\" wasn't supplied."` or similar: the file already exists (slug collision wasn't fully detected — possible if HEAD was OK but PUT race-conditioned). Append `-2` (or `-3`, etc.) to the slug, regenerate filename, retry the PUT once.
- **Any other non-2xx, OR network failure:** queue the submission locally (Step 7c).

### Step 7c — queue on failure

If the push failed for any reason other than slug collision (handled above):

1. Create `~/.config/nandu/field-notes-queue/` if it doesn't exist (`mkdir -p`).
2. Write a queue file at `~/.config/nandu/field-notes-queue/<UTC-timestamp>.json` containing the full payload:
   ```json
   {
     "filename": "<YYYY-MM-DD>-<slug>.md",
     "repo": "<the $REPO value resolved in Step 7>",
     "content_md": "<full markdown body, NOT base64>",
     "commit_message": "field note: <slug>",
     "queued_at": "<ISO 8601 UTC>"
   }
   ```
   The `repo` field pins the submission to this project's field-notes repo, so a later queue drain — which may run from a different project on the same machine — pushes it to the right destination.
3. `chmod 600` on the file (it contains the submission content; not secret per se but private).
4. Tell the user:
   ```
   Submission queued — push to <repo> failed.
   Cause: <terse reason, e.g. "401 unauthorized — PAT may be revoked or expired">
   The submission is saved at <queue file path> and will retry on the next /field-note invocation.
   ```

Do not retry within this session beyond the slug-collision retry. The next invocation will drain the queue.

## Step 8 — confirm to the user

On successful push:

```
Field note submitted. View at: <commit_html_url>

Nandu is notified automatically when submissions land in this repo. If they
need clarification, they'll reach out on your usual channel.

Thank you for the observation — it's how the framework gets better.
```

Print the thank-you line on a user-invoked run only; a self-triggered run ends after the confirmation above — the observation was yours.

**Then, if the user invoked this command, ask the resume question** (per the opener at the top of this file; a self-triggered run skips it — see below). If a prior `/planning` or `/implement` workflow was active when `/field-note` interrupted, append one of the two shapes:

- **Main-session resume (true continuation).** "The `/<prior-command>` workflow was active when this field note interrupted. Its chat context is intact in this session. Want me to resume where we paused?"
- **Subagent re-dispatch resume (fresh task-implementer).** "The `/implement` workflow was running a `task-implementer` subagent on `<task-id>` when this field note interrupted. The subagent's in-flight context was lost when its dispatch returned — resume means re-dispatching `task-implementer` for the same task, which re-reads the feature's `.ndf/active/<slug>/tasks.md` (or the legacy `<NNN>-<slug>` folder variant, or the per-phase, amendment, or hotfix variant per the branch shape — phase folders are `phase-<phase-slug>/`, legacy `phase-M-<phase-slug>/`) and starts fresh; partial work in the killed subagent's context (drafted failing test, inspect findings) is lost. Want me to re-dispatch?"

If no prior workflow was active (the user invoked `/field-note` standalone, not mid-workflow), skip the resume question entirely.

**Self-triggered runs never ask the resume question.** When you reached `/field-note` yourself mid-workflow, the human did not interrupt anything and has nothing to decide: file the note, post the ▸ Notify, and continue the work you were doing. Asking them to authorise resuming a workflow they never paused is an offer with nothing to decide; a self-triggered run never makes it.

On queue-on-failure (Step 7c): the message in 7c suffices; no separate Step 8 confirmation, no resume question (the user's prior workflow is preserved by the queue).

## Hard rules

- Never invent project context to fill the template. If a field doesn't apply, write `n/a` — never fabricate a value.
- Never share secrets, environment variables, `.env` contents, or session tokens with the field-notes repo or in the local queue.
- Never share source code unrelated to the observation. The submission's "Observed behavior" section can include short verbatim output excerpts; it cannot include arbitrary file contents.
- Never include content from other projects on this machine in a submission you draft — the submission scope is bounded to the current project directory. Step 2's queue drain is not sharing: it pushes a previously-queued submission, unchanged, to its own recorded repo — or, for an entry queued before the `repo` field existed, to the current project's repo per Step 2's fallback.
- Never modify the template's section structure or frontmatter field names. Downstream Nandu tooling parses these.
- The push follows from the trigger — the user's request, or your own observation that cleared the bar — and no separate submission approval is solicited (see Step 6). A self-triggered observation that misses the bar is never drafted, pushed, or queued. If the user spontaneously countermands ("actually, don't file that"), honor it: do not push, do not queue, do not save. Absent that, file the drafted note.
- The slug is the only field you generate from the observation rather than from project context — keep it short, descriptive, kebab-case, no special characters.
- The slash command is the contract. Your job is to execute it faithfully — gather what it tells you to gather, ask what it tells you to ask, file the note the trigger called for.
