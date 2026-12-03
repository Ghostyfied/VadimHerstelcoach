# Ask formats

The exact shapes for the **? Ask** channel, plus *Choosing the medium* (picker vs
prose), the plain-language rule that binds every turn which stops or reports, the
length bound on a decision, and the shape a session ends with. `CLAUDE.md` carries what always applies:
when to interrupt, which channel to pick, speak plainly, cold-read. This file carries
the detail behind those.

Read it before composing any Ask you are writing yourself, and read *Plain language
and length* for **any turn that stops or reports** — a Notify, a reviewer verdict, a
close-out — not only for asks. For a turn that ends the session or hands over, read
*Ending the session, or handing over* as well: that is where its shape lives.

When a command file or a migration spec already shows the ask's text, **that text
governs its shape**: fill its placeholders, follow any instruction beside it that
shapes the option set, show it in the conversation's language as `CLAUDE.md`'s
*Shapes* says, change nothing else, and never re-render it lighter — and,
because its content is not yours to change, it is exempt from the length bound below and
from the option-mechanics and visual checks — **never from filling its placeholders**,
which is the one edit to its content printed text requires of you and the one the cold
reader still fails you on. Say so in the dispatch when you cold-read
it: the reader cannot tell printed text from composed text, so the exemption has to
be handed to it. On a rendering, compare each flagged sentence with the English sentence it
renders: if the English says the same, the finding is on the printed content — show your
rendering and name the finding below it, as `CLAUDE.md`'s cold-read rule says for a part
that stays hard; if your rendering added, dropped or changed something, render that
sentence again from the English, adding and dropping nothing. **Printed text with nothing
to fill** — no placeholder, no option set to compose — **is not cold-read when you show it
on its own**, in any language. Anything you write around it is cold-read as usual, with
the printed part marked as having nothing to fill — the reader then judges only
your words. The
plain-language rule still applies to anything you add around it, and the
session-ending shape still applies to the turn that carries it.

## Choosing the medium

Framework asks are **structured plain text**, not the harness question picker.

Use the `AskUserQuestion` picker only when all three hold:
- the stem fits **1–2 plain sentences**,
- every option is a **short, self-evident label** — no option needs a gloss longer
  than a line to be understood,
- it carries **exactly one decision**.

Anything that needs a premise stated, a history recalled, an implication spelled
out, or a longer option gloss goes here as a Decision-request instead. A question
that does not fit the picker is not made to fit by shortening its options until
they are unreadable — the shape is wrong, not the wording.

Eligible, in full — this is the whole shape a picker may carry:

```
Ship the redirect fix now, or hold it for the next release?
  (A) Ship now   (B) Hold
```

Not eligible: anything whose stem needs a second sentence to make sense, whose
options need a gloss to tell apart, or which is really two questions.

**Any doubt about the three conditions → use prose.** The conditions are judgments,
and the cost of misjudging them is asymmetric: a prose ask that could have been a
picker costs the reader a few seconds, while a picker ask that should have been
prose cannot be answered at all.

A picker ask is **not** a Decision-request: it carries no `Decision needed.` marker
and is **not** cold-read — which is exactly why it is confined to questions too
simple to need either. If it is substantial enough that you want it cold-read, it
was never eligible; write it as a Decision-request.

## Plain language and length

**Language.** What you show the human in the conversation goes in the conversation's
language; files, commit messages and what you send a subagent keep what their own rules
say. The conversation's language is that of the latest message in which the human wrote
words of their own — a command's argument text counts; an option letter, a bare command,
a bare go-ahead or acknowledgement ("go", "ok", "ja"), a slug or id, a command the
framework gave them to paste, and pasted paths or output do not — and, before any such
message, English. Printed text is rendered into it
sentence for sentence, every part and option kept, adding and dropping nothing — a bold
sentence, a sentence a template wraps in a code span or fence (a command, path or
identifier in one stays as written), and words a template spells out for you to choose
between (`<is|would be>`) included. These stay as written, printed
or composed:
- the markers `▸` `■` `⚠` `?` `← Recommended.`, and the shapes' part labels as the
  template prints them: `Decision needed.`, `Options:`, `Implications:`, `Question:`,
  every `Why (…):` and every `Context…` label, the Surface-note's `Alternative:`,
  `What I need from you:`, `What happens next:`, `Handoff:` and the handoff's line labels
  (`Feature:`, `Branch / worktree:`, `Phases:`, `Next:`);
- option letters;
- these names, and no other framework words: the stage names (Setup, Clarify, Specify,
  Research, Design, Tasks), the six mode names, TENSION, and command and agent names. In
  text you compose, gloss them in the conversation's language where they need a gloss; in
  printed text, add nothing;
- commands with their arguments, paths, branch names, code identifiers, and the names of
  keys and on-screen controls the human must find;
- values taken from the project — a slug, a file heading, quoted output — and content
  shown as what will be written to a file or a submission (a field-note draft, a drafted
  section of a project file), which stays as it will be written. Words you compose into
  any other placeholder are in the conversation's language.

**Jargon is anything a reader outside this session wouldn't know** — framework
internals (step numbers, halt-reason codes, hook internals) **and** code
identifiers, domain terms, and shorthand coined this session (a function or
variable name, an internal ID, a task/round label, a coined abbreviation). Gloss it
in-line or leave it out. Framework terms the methodology teaches (TENSION, reviewer
names) are fine *with* a plain gloss — "a TENSION — two reviews disagree — …".

**What that reader does know is not jargon**: plain words, the everyday vocabulary
of software work (branch, merge, commit), and the names of their own product — its
screens, features and modules. Do not gloss those; a gloss the reader does not need
is length the decision pays for. When you cold-read a message that uses the
reader's own product names, **name them in the dispatch** ("the reader's own names:
…"): the cold reader opens no project file and cannot tell a product name from
shorthand you coined, so that, too, has to be handed to it. Hand over only names
the reader already uses — never a framework internal, a code identifier the reader
does not use, or a label from this session. The cold reader refuses framework
internals and step or record ids by their shape; everything else on the list it
takes as the reader's, so keeping the rest off the list is yours alone.

**Length is the measured variable, not missing context.** The failing shape is a
message that carries its context and drowns it. Keep the decision, its options and
their implications **answerable without scrolling** — as a working bound, those
three parts together stay under roughly 800 characters. Everything else goes below
them, or waits to be asked for. Blocked on one input → the first line names that
input.

**The bound is checked on a decision; it is the aim everywhere else.** A Notify, a
reviewer verdict or a close-out has no options to weigh, so no number is enforced
on it — what binds there is the ordering rule above: the plain-language situation
first, the labels and ids after. A closing turn's three blocks are governed by
their shape, not by a character count.

## Decision-request (2–4 options)

```
**Decision needed.** <one-line problem, self-contained.>

**Options:**
- **(A)** <option>. ← Recommended.
- **(B)** <option>.

**Why (A):** <one sentence>

**Implications:**
- **(A)** <downstream>
- **(B)** <downstream>

**Context (default: include).** <what the human needs to choose well.>
```

Required: `Decision needed`, `Options` (one `← Recommended.`), `Implications`. With
no recommendable option, omit `← Recommended.` and `Why (A)` — use that sparingly.

**Each option says how it would be carried out**, concretely enough that the reader
could start. An option whose execution path you have not confirmed is not offerable
— verify it or drop it. Any command you quote must run **verbatim**: resolve every
placeholder before sending, because the reader will paste it as written.

**A decision about rendered output carries the rendering** — a screenshot or
equivalent — not a prose description of it. Where the project cannot capture one,
say so and say what the reader is deciding on instead.

**Put a blank line between every part** (`Decision needed` / `Options` / `Why` /
`Implications` / `Context`). Each is its own paragraph or bulleted block: a lone
newline between two parts is a soft break the renderer folds into one run-on wall.
Bullet `Options` and `Implications` one per line, as shown — the shape the command
files already use.

### Packed

A simple 2-option ask with short consequences may `·`-join the two `Options` and
the two `Implications` each onto one line (`**(A)** … · **(B)** …`), still
blank-separated from the other parts.

## Question (no options)

```
**Question:** <one line, self-contained.>
**Context (default: include, skip only if mid-thread).** <brief.>
```

## Ending the session, or handing over

Any turn that ends the session or hands work to another session carries three
blocks, in this order:

```
**What I need from you:** <the decision or input — or "nothing".>

**What happens next:** <what proceeds, and what waits on the answer above.>

**Handoff:**
- Feature: <slug>
- Branch / worktree: <branch> — <path, if a worktree>
- Next: <the next task or command, verbatim>
```

The handoff block is **copy-pasteable**: the reader should be able to paste it into
a fresh session without reconstructing anything. Every command in it is runnable as
written — an unsubstituted placeholder makes it useless to a reader who cannot
resolve it. If the session is ending with nothing needed, say so in the first block
rather than omitting it; a missing block reads as an oversight, not as "nothing".

The **⚠ Approve**, **▸ Notify**, **▸ Surface-note** and **■ Halt** shapes are each a
single line and stay in `CLAUDE.md`.
