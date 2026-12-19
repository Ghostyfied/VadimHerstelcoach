# Herstelcoach

## Project description

Herstelcoach is a coaching application for a small team of practitioners — a
physio, a strength trainer and a technique analyst — and their athlete clients,
including athletes with a small injury. A client buys a guidance trajectory. The
team builds a training plan, the client trains and logs, and the team follows
up, adjusts and communicates, all inside one application that works on phone and
on PC. It exists to keep athletes training between sessions, to give the team
one triage overview of who needs attention, and to replace loose channels such
as WhatsApp with one structured place for chat, reports and notes.

- **Owner:** the practitioners' own team. It is their product; the team decides
  scope and priorities.
- **Version one users:** one organisation, at most 3 practitioners, about 10
  clients, piloted with internal clients.
- **The app is the record** of what the team noted and reported about a client.
- **Tie-breaker for scope choices:** quality and stability rank above feature
  count.
- **Detail and history:** the agreed version-one scope, with every answer behind
  it, is in `docs/01-product-definition.md` (section 4 for the scope, section 7
  for the answers). The original clickable concept is
  `Herstelcoach-concept-v0.2.html`; it predates several scope decisions and is
  not a specification.

## Principles

1. **One organisation never sees another's data.** Everything stored belongs to
   exactly one organisation, and nothing is ever read or changed across
   organisations.
2. **Access follows the treatment team.** A practitioner reaches a client's data
   only while on that client's treatment team. Two exceptions, both for the
   owner alone. The owner can export the organisation's data and carry out a
   deletion request for any client. And the owner has a team overview — every
   client's name and treatment team, nothing else — from which the owner can
   change any client's team. Each export, each deletion and each team change the
   owner makes there is recorded in the app's log: the app writes the export entry and the team-change
   entry, the owner enters the deletion entry. A client reaches only their own
   data, and never sees internal notes or internal reports in their screens.
3. **The record stays honest.** Nothing in a client's record is deleted or
   silently changed from inside the app. Every note, report and piece of
   feedback shows who wrote it and when, and an edit is marked. The only
   deletions are the approved ones: execution video files after 6 months,
   intake submissions that did not lead to a client, and a deletion the owner
   carries out by hand on a person's request and then enters in the app's log
   (principle 2).
4. **The app stores only what a person entered, and a practitioner decides.** A
   value nobody reported stays empty. The app may propose a reached sub-goal or
   the next phase, but never confirms one, and never changes a schema by itself.
5. **Sensitive data stays where it belongs.** Client data is stored inside the
   EU. The app never stores bank or card details; paying happens on the payment
   provider's own page. Emails carry no message text and no health detail.

## Scope

### Version one

**Organisation, accounts and access**
- One organisation with practitioners (each with a role label) and clients.
- One practitioner role, plus an owner mark on one practitioner. Owner-only:
  adding and removing practitioners, organisation settings (payment provider,
  intake questions), handling deletion requests, organisation-wide export, and
  the team overview: every client's name and treatment team, from which the
  owner can add or remove team members for any client. The last three reach
  every client and are the exceptions to team-scoped access (principle 2).
  Beyond the name and team in that overview, the owner cannot open or browse
  clients outside their own teams; to read a client's record the owner must be
  on the team, and adding themself is recorded like any other team change.
- Sign-in with email and password, with a second step (authenticator app code)
  for practitioners. Accounts are created by invitation only.
- A treatment team per client, which decides which practitioners reach that
  client, including prices and payments.
- Interface in Dutch and English, chosen per user. Content the team writes is
  stored once, in the language it was written in.

**Intake**
- A public intake questionnaire in Dutch and English. Submitting guarantees
  nothing; it can lead to an intake conversation.
- A submissions list for all practitioners: review, then contact the person or
  decline. After the conversation a practitioner creates the client and the
  trajectory, and the answers join the client's record.
- Declining deletes the answers; a submission that has not led to a client 90
  days after it was submitted is deleted.

**Trajectories and payments**
- A trajectory per client with a custom duration and a package or custom price.
- A record of what is owed and paid, including payments marked as received by
  hand.
- Online collection through a payment provider: payment requests the client
  pays in the app, and automatic charges on a schedule after the client gives
  permission once. The practitioner chooses the mode per trajectory.

**Client record**
- Ended clients are archived, not removed.
- A full-record export per client, internal notes included.
- A deletion on a person's request has no screen in the app. Until retention
  rules exist, the owner carries it out by hand, outside the normal screens,
  and enters it in the app's log.
- A log in the app of every owner export and every team change the owner
  makes from the team overview, both written by the app, and every deletion on
  request, entered by the owner: who, what and when.
- Author, time and edit marks on notes, reports and video feedback.

**Practitioner side**
- Client list with filters (all, open items, needs attention) and a shared
  "handled" state per client.
- Signals: nothing logged for a set number of days; more pain reported; a
  running trajectory past its end date, since a trajectory ends only by hand
  (`client-overview`, `decisions.md` [2026-12-17][a] (3), (5)).
- Client overview with activity feed and session reports, written for the
  client or as internal.
- Schema editor: several named workouts per client assigned to weekdays, with
  blocks, exercises, sets, repetitions or seconds, and weight.
- Goals: main goal, phases and sub-goals; the app proposes, a practitioner
  confirms; goal structures can be saved as templates.
- Progress per exercise with effort and pain, as chart or table.
- Review of client execution videos with written feedback.
- One chat per client shared with the whole treatment team, with an inactivity
  reminder message.
- Internal notes and internal reports.
- An organisation-wide exercise library with a "mine" filter, favourites, copy
  and adapt, and optional video. It starts empty.
- Agenda with weekly availability, free slots, and appointments a practitioner
  books, changes or cancels.
- Settings for the inactivity threshold and for online hours, which clients see
  as information only.

**Client side**
- A today screen that reaches today's workout in at most two taps and lists what
  changed since the last visit.
- A training flow with instructions and optional video. Tapping "done" is the
  client's statement that they trained as prescribed: it stores the prescribed
  sets, marked "as prescribed". The client can edit the sets; effort, pain, a
  note and a video upload are optional, and effort and pain stay empty unless
  the client reports them. Every set is stored.
- A read-only agenda with training days and appointments.
- Chat with the treatment team, also after the trajectory ends.
- Progress per exercise and toward the current phase, trajectory status, and the
  client's own price and open amount.
- Readable session reports.
- Read-only access to their own history after the trajectory ends.
- The same screens on a PC, laid out wider.

### Later, beyond version one

Not built in version one, but the direction the product is expected to take, so
version-one choices should not close it off:

- Selling to other practices: several organisations on one installation, with
  administration across them.
- An app-store app for phones, next to the web version.
- Push notifications and reminders.
- Role-specific permissions for practitioners.
- English content and translation of team-written content.
- A complete retention and deletion policy.

## Out of scope

Out of scope for version one:

- Full rehabilitation tracks for heavily injured patients.
- Clients planning extra trainings, swapping exercises, changing weights,
  booking appointments or ticking sub-goals.
- Push notifications, notification emails, and training-day or appointment
  reminders.
- Auto-reply outside online hours.
- Quick replies in the chat (decided by the owner while planning `chat`,
  2026-12-18).
- Offline use.
- Integration with a practice system.
- Translation fields for content, and goal or exercise content shipped with the
  app.
- Private library exercises.
- Role-specific permissions beyond the owner mark.
- Administration of multiple organisations, and selling to other practices.
- An app-store app.
- A complete retention and deletion policy. Only three rules exist: nothing in
  a client's record is deleted from inside the app; execution video files are
  deleted 6 months after upload; intake submissions that did not lead to a
  client are deleted on decline or after 90 days. A deletion on a person's
  request falls under the first rule: it is not done from inside the app, but
  by the owner by hand, who then enters it in the app's log.

## Definition of done for version one

1. At least two feedback rounds with internal clients, each after at least two
   weeks of real use, with all three practitioners taking part.
2. No major bug open: no entered data lost or shown wrongly, nobody sees data
   they should not see, and logging a training, changing a schema, sending a
   chat message and paying can all be completed.
3. A client reaches today's training in at most two taps, and every pilot
   client has logged a training without being helped.
4. A screen is usable within two seconds on a phone with a normal mobile
   connection.
5. For the first pilot version, hosting, storage and email together cost under
   50 euros a month, not counting payment provider fees. The ceiling applies to
   the pilot only; spend may grow with use afterwards.

## Open questions (cross-feature)

<!-- Append new entries at top. Newest first. -->

## [OPEN] Hardening and wording left from `foundation`

**Author:** /implement (ghosty session)
**Lifted from:** feature-foundation
Found at the close of `foundation` (2026-12-16) and left, because a close changes no code, key rule or hosting guide. The list, with where each is, is the entry "What the last sweep of the parked review notes left for later" in `.ndf/archive/foundation/open-questions.md`. In short: Key rule 1's list of who uses the owner role leaves out the integration tests, which reach it through the test support — the owner words a key rule; the hosting guide's paragraph on a stop says a cut request simply fails, where its change may already be saved; and five low hardening points in the server — the lock on a session for answers has no lock timeout, the lock on a client's row is stronger than it needs to be, invitation emails to one address have no interval, the audit log's action has no check constraint, and the practitioner check holds by call order rather than by type. One more, accepted by the owner at the close: an owner's fresh code is refused when the server's wall clock steps back between the sign-in and the change (`isFresh` holds a code time later than "now" as not fresh), which on the owner's computer fails a browser test now and then and on a host would, rarely, ask the owner for one more code; the archived entry "A fresh code refused when the server's wall clock steps back" names the two ways to fix it, the first with a security review. A feature that next touches the file in question takes the point up, or records why not. Three more open entries stay in that archived file for whoever next touches what they name: "Description statements corrected on the last check, not re-checked" (one statement of `architecture/access.md`, for the next close whose check covers that page), "Web tests that read the requests right after the address changes" (for the next feature that touches the web app's tests), and "Which email service sends the emails on the real host?" (deferred to the host's set-up).

## [OPEN] Sessions and setup links that nothing removes

**Author:** /implement (ghosty session)
**Lifted from:** feature-foundation
Every sign-in stores a session row — 90 days for a client, 10 minutes for a practitioner's second-step session — and an ended or expired one stays; so do old password-reset and setup links. Nothing removes them, and no limit per caller stands before sign-in at the proxy (`feature-foundation`, `decisions.md`, entry [2026-12-14][v], item (1)), so the tables only grow, and someone with a valid password can grow them fast. Removing ended and expired rows on a schedule would keep them small, but Key rule 2 lets a scheduled job do only what rule 3, the signals and the payment schedule name, and rule 3 names two deletions, neither of them this one. It needs the owner's decision and a change to the key rules first; to be decided with the first feature that adds a scheduled job.

## [OPEN] Is one email address across all organisations still right once there are several?

**Author:** /planning (ghosty session)
**Lifted from:** feature-foundation
An email address is one account across all organisations, because sign-in finds an account by its address alone. A practitioner who invites an address therefore learns when it already has an account somewhere, and one person cannot work for two organisations under one address. With a single organisation neither matters. To be decided with the work that makes the product usable by several practices.

## [OPEN] Does the physio's work with small injuries carry a legal treatment-file duty?

**Author:** /planning (ghosty session)
The app is the only record of what the team noted about a client, and one
practitioner is a physio working with athletes who have a small injury. If that
work counts as treatment, a fixed retention period and a client's right to see
the whole file may apply. The team's physio is to confirm with their
professional association. Principle 3 and the full-record export are compatible
with either outcome; the answer decides the retention policy and may change what
"internal" means for a physio's notes.

## [OPEN] What are the retention and deletion rules beyond the three that exist?

**Author:** /planning (ghosty session)
Approved so far: nothing in a client's record is deleted from inside the app;
execution video files are deleted 6 months after upload; unconverted intake
submissions are deleted on decline or after 90 days. How long an archived
client's record is kept, and how a deletion request is carried out, are
undefined. Until defined, the owner handles a deletion request by hand,
outside the normal screens, and enters it in the app's log.

## [OPEN] Which payment provider collects the payments?

**Author:** /planning (ghosty session)
Version one collects money through payment requests and automatic charges. The
provider must offer a hosted payment page (principle 5), recurring charges with
the client's one-time permission, and the payment methods Dutch clients use. To
be proposed with the technology choice and settled before the payments feature
is designed.

## [OPEN] What are the intake questions?

**Author:** /planning (ghosty session)
The owner defines the questions, mostly about injuries and risks, in Dutch and
English. The build needs only that questions are editable by the owner; the
content can be written in parallel.

## [OPEN] Which internal clients take part in the pilot, and how do the feedback rounds run?

**Author:** /planning (ghosty session)
The definition of done requires two feedback rounds with internal clients and
all three practitioners. Who takes part and how feedback is collected is for the
owner to define before the first pilot version is ready.
