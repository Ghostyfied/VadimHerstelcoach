// A fake of this project's own API, reached through the browser's `fetch` and, for an upload, its
// `XMLHttpRequest`. The answers' contract source is the shared schemas of `packages/shared` and the
// routes files that answer with them, `apps/api/src/**/*.routes.ts`: every answer below that has a
// body is parsed with the schema its route answers with, so a fake cannot drift from the contract.
// The stand-ins for `XMLHttpRequest` (`fakeUploads`, `refuseUploads`) imitate the browser, not our
// API; their contract source is the XMLHttpRequest Standard, https://xhr.spec.whatwg.org/.
import {
  type ActivePractitionerListResponse,
  activePractitionerListResponseSchema,
  type ClientCreateResponse,
  type ClientInvitationResendResponse,
  type ClientListResponse,
  type ClientOverview,
  type ClientSummaryResponse,
  type ClientTrajectory,
  clientCreateResponseSchema,
  clientInvitationResendResponseSchema,
  clientListResponseSchema,
  clientOverviewSchema,
  clientSummaryResponseSchema,
  type ErrorCode,
  type ErrorEnvelope,
  type ExerciseCreateResponse,
  type ExerciseListResponse,
  type ExerciseResponse,
  errorEnvelopeSchema,
  exerciseCreateResponseSchema,
  exerciseListResponseSchema,
  exerciseResponseSchema,
  type FeedPage,
  feedPageSchema,
  type HealthResponse,
  healthResponseSchema,
  type InvitationAcceptResponse,
  type InvitationInspectResponse,
  invitationAcceptResponseSchema,
  invitationInspectResponseSchema,
  type MeResponse,
  meResponseSchema,
  type PracticeSettings,
  type PractitionerInvitationResendResponse,
  type PractitionerInviteResponse,
  type PractitionerListResponse,
  practiceSettingsSchema,
  practitionerInvitationResendResponseSchema,
  practitionerInviteResponseSchema,
  practitionerListResponseSchema,
  type SchemaView,
  type SecondStepResponse,
  type SessionResponse,
  type SetupConfirmResponse,
  type SetupLinkOpenResponse,
  type SetupStartResponse,
  type SignInResponse,
  schemaViewSchema,
  secondStepResponseSchema,
  sessionResponseSchema,
  setupConfirmResponseSchema,
  setupLinkOpenResponseSchema,
  setupStartResponseSchema,
  signInResponseSchema,
  type TeamOverviewResponse,
  type TodayView,
  type TrainingList,
  type TrainingView,
  type TrajectoryStartResponse,
  teamOverviewResponseSchema,
  todayViewSchema,
  trainingListSchema,
  trainingViewSchema,
  trajectoryStartResponseSchema,
  type WorkoutForTraining,
  workoutForTrainingSchema,
} from '@herstelcoach/shared';
import { type Mock, vi } from 'vitest';

/**
 * One answer of the fake API: a response, or a request that fails before any response came. It is
 * handed what `fetch` was called with, which most answers leave unread.
 */
export type Answer = (input?: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function jsonAnswer(status: number, body: unknown): Answer {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
}

/** A health answer; the body is parsed with the shared health schema first. */
export function healthAnswer(status: 200 | 503, body: HealthResponse): Answer {
  return jsonAnswer(status, healthResponseSchema.parse(body));
}

/** An error answer; the body is parsed with the shared schema of the one error shape first. */
export function errorAnswer(status: number, body: ErrorEnvelope): Answer {
  return jsonAnswer(status, errorEnvelopeSchema.parse(body));
}

// The web app shows an error by its code and never reads its status, so one status that is no
// success stands for every code here; a test of a status's own handling names it with `errorAnswer`.
const anErrorStatus = 400;

/** An error answer with `code` and a developer's message, as the server's one error shape. */
export function errorOf(code: ErrorCode, message = 'A message for developers only'): Answer {
  return errorAnswer(anErrorStatus, { error: { code, message } });
}

/** `GET /api/auth/session` without a usable session: `not_signed_in`. */
export const signedOutAnswer: Answer = errorOf('not_signed_in');

/** `GET /api/auth/session`, parsed with `sessionResponseSchema`. */
export function sessionAnswer(body: SessionResponse): Answer {
  return jsonAnswer(200, sessionResponseSchema.parse(body));
}

/** `GET /api/me`, parsed with `meResponseSchema`. */
export function meAnswer(body: MeResponse): Answer {
  return jsonAnswer(200, meResponseSchema.parse(body));
}

/** `POST /api/auth/sign-in`, parsed with `signInResponseSchema`. */
export function signInAnswer(body: SignInResponse): Answer {
  return jsonAnswer(200, signInResponseSchema.parse(body));
}

/** `POST /api/auth/second-step`, parsed with `secondStepResponseSchema`. */
export function secondStepAnswer(body: SecondStepResponse): Answer {
  return jsonAnswer(200, secondStepResponseSchema.parse(body));
}

/** `POST /api/links/invitation/inspect`, parsed with `invitationInspectResponseSchema`. */
export function invitationInspectAnswer(body: InvitationInspectResponse): Answer {
  return jsonAnswer(200, invitationInspectResponseSchema.parse(body));
}

/** `POST /api/links/invitation/accept`, parsed with `invitationAcceptResponseSchema`. */
export function invitationAcceptAnswer(body: InvitationAcceptResponse): Answer {
  return jsonAnswer(200, invitationAcceptResponseSchema.parse(body));
}

/** `POST /api/links/setup/open`, parsed with `setupLinkOpenResponseSchema`. */
export function setupLinkOpenAnswer(body: SetupLinkOpenResponse): Answer {
  return jsonAnswer(200, setupLinkOpenResponseSchema.parse(body));
}

/** `POST /api/auth/setup/start`, parsed with `setupStartResponseSchema`. */
export function setupStartAnswer(body: SetupStartResponse): Answer {
  return jsonAnswer(200, setupStartResponseSchema.parse(body));
}

/** `POST /api/auth/setup/confirm`, parsed with `setupConfirmResponseSchema`. */
export function setupConfirmAnswer(body: SetupConfirmResponse): Answer {
  return jsonAnswer(200, setupConfirmResponseSchema.parse(body));
}

/** `GET /api/clients`, parsed with `clientListResponseSchema`. */
export function clientListAnswer(body: ClientListResponse): Answer {
  return jsonAnswer(200, clientListResponseSchema.parse(body));
}

/** `GET /api/clients/:clientId`, parsed with `clientSummaryResponseSchema`. */
export function clientSummaryAnswer(body: ClientSummaryResponse): Answer {
  return jsonAnswer(200, clientSummaryResponseSchema.parse(body));
}

/** `GET /api/clients/:clientId/overview`, parsed with `clientOverviewSchema`. */
export function clientOverviewAnswer(body: ClientOverview): Answer {
  return jsonAnswer(200, clientOverviewSchema.parse(body));
}

/** `GET /api/clients/:clientId/feed?limit=`, parsed with `feedPageSchema`. */
export function feedAnswer(body: FeedPage): Answer {
  return jsonAnswer(200, feedPageSchema.parse(body));
}

/**
 * What a client's page asks for once it shows the client's summary, the client's overview and
 * activity, answered with nothing open, no signal, no trajectory and no activity.
 */
export function quietClientPageAnswers(): Answer[] {
  return [
    clientOverviewAnswer({
      signals: [],
      openItems: [],
      handled: null,
      trajectory: null,
      next: null,
      days: { own: null, practice: 7 },
    }),
    feedAnswer({ items: [], hasMore: false }),
  ];
}

/** `POST /api/clients/:clientId/trajectories`: 201, parsed with `trajectoryStartResponseSchema`. */
export function trajectoryStartAnswer(body: TrajectoryStartResponse): Answer {
  return jsonAnswer(201, trajectoryStartResponseSchema.parse(body));
}

/** `POST /api/clients`: 201, parsed with `clientCreateResponseSchema`. */
export function clientCreateAnswer(body: ClientCreateResponse): Answer {
  return jsonAnswer(201, clientCreateResponseSchema.parse(body));
}

/** `POST /api/clients/:clientId/invitation`, parsed with `clientInvitationResendResponseSchema`. */
export function clientInvitationAnswer(body: ClientInvitationResendResponse): Answer {
  return jsonAnswer(200, clientInvitationResendResponseSchema.parse(body));
}

/** `GET /api/active-practitioners`, parsed with `activePractitionerListResponseSchema`. */
export function activePractitionersAnswer(body: ActivePractitionerListResponse): Answer {
  return jsonAnswer(200, activePractitionerListResponseSchema.parse(body));
}

/** `GET /api/practitioners`, parsed with `practitionerListResponseSchema`. */
export function practitionerListAnswer(body: PractitionerListResponse): Answer {
  return jsonAnswer(200, practitionerListResponseSchema.parse(body));
}

/** `POST /api/practitioners`: 201, parsed with `practitionerInviteResponseSchema`. */
export function practitionerInviteAnswer(body: PractitionerInviteResponse): Answer {
  return jsonAnswer(201, practitionerInviteResponseSchema.parse(body));
}

/**
 * `POST /api/practitioners/:id/invitation`, parsed with
 * `practitionerInvitationResendResponseSchema`.
 */
export function practitionerInvitationAnswer(body: PractitionerInvitationResendResponse): Answer {
  return jsonAnswer(200, practitionerInvitationResendResponseSchema.parse(body));
}

/** `GET /api/team-overview`, parsed with `teamOverviewResponseSchema`. */
export function teamOverviewAnswer(body: TeamOverviewResponse): Answer {
  return jsonAnswer(200, teamOverviewResponseSchema.parse(body));
}

/** `GET /api/practice-settings`, parsed with `practiceSettingsSchema`. */
export function practiceSettingsAnswer(body: PracticeSettings): Answer {
  return jsonAnswer(200, practiceSettingsSchema.parse(body));
}

/**
 * A client's trajectory as a `TodayView` holds it: running since Monday 7 December 2026, in its
 * second week of twelve on Thursday 17 December 2026.
 */
export const runningTrajectory: ClientTrajectory = {
  state: 'running',
  startDate: '2026-12-07',
  endDate: '2027-02-28',
  week: { number: 2, of: 12 },
};

/** `GET /api/me/today`, parsed with `todayViewSchema`. */
export function todayAnswer(body: TodayView): Answer {
  return jsonAnswer(200, todayViewSchema.parse(body));
}

/** `GET /api/me/workouts/:workoutKey`, parsed with `workoutForTrainingSchema`. */
export function workoutAnswer(body: WorkoutForTraining): Answer {
  return jsonAnswer(200, workoutForTrainingSchema.parse(body));
}

/**
 * A training as stored, parsed with `trainingViewSchema`: `POST /api/me/trainings` answers 201 for
 * a training stored now, 200 for one already stored with the request's id; `GET` and `PUT
 * /api/me/trainings/:id` and `GET /api/clients/:clientId/trainings/:trainingId` answer 200.
 */
export function trainingAnswer(status: 200 | 201, body: TrainingView): Answer {
  return jsonAnswer(status, trainingViewSchema.parse(body));
}

/** `GET /api/me/trainings`, parsed with `trainingListSchema`. */
export function trainingListAnswer(body: TrainingList): Answer {
  return jsonAnswer(200, trainingListSchema.parse(body));
}

/** `GET` and `PUT /api/clients/:clientId/schema`, parsed with `schemaViewSchema`. */
export function schemaViewAnswer(body: SchemaView): Answer {
  return jsonAnswer(200, schemaViewSchema.parse(body));
}

/** `GET /api/exercises`, parsed with `exerciseListResponseSchema`. */
export function exerciseListAnswer(body: ExerciseListResponse): Answer {
  return jsonAnswer(200, exerciseListResponseSchema.parse(body));
}

/** `GET /api/exercises/:exerciseId`, parsed with `exerciseResponseSchema`. */
export function exerciseAnswer(body: ExerciseResponse): Answer {
  return jsonAnswer(200, exerciseResponseSchema.parse(body));
}

/** `POST /api/exercises`: 201, parsed with `exerciseCreateResponseSchema`. */
export function exerciseCreateAnswer(body: ExerciseCreateResponse): Answer {
  return jsonAnswer(201, exerciseCreateResponseSchema.parse(body));
}

/**
 * A success without a body — `POST /api/auth/sign-out`, a team change, the owner's included, an
 * owner's change of a practitioner's state, `PUT /api/practice-settings`,
 * `POST /api/me/reconfirm`, the marking and unmarking of a favourite exercise, the change,
 * archiving and unarchiving of one, `POST /api/me/updates/seen`, and a client's "handled" mark and
 * its undo (`POST /api/clients/:clientId/handled` and `…/handled/:markId/undo`), a trajectory's
 * change and end (`PUT /api/clients/:clientId/trajectories/:trajectoryId` and `…/end`), and a
 * client's own inactivity days (`PUT /api/clients/:clientId/inactivity-days`) answer 204; a reset
 * request and `PUT /api/exercises/:exerciseId/video-upload` 202.
 */
export function noContentAnswer(status: 202 | 204): Answer {
  return async () => new Response(null, { status });
}

/**
 * A deliberately malformed answer, for the cases where the web app must see that a body is not
 * what the API sends. Nothing is parsed with a shared schema here, on purpose.
 */
export function malformedAnswer(
  status: number,
  body: string,
  contentType = 'application/json',
): Answer {
  return async () => new Response(body, { status, headers: { 'Content-Type': contentType } });
}

/** A request that fails before any response came, as `fetch` reports a network failure. */
export const noAnswer: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

/**
 * A request that is never answered: it ends only when the app gives it up, as `fetch` ends a
 * request whose signal is aborted — by failing with the signal's reason.
 */
export const pendingAnswer: Answer = (_input, init) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

/**
 * A response with `status` whose body never finishes arriving: reading it ends only when the app
 * gives the request up, as a body's stream ends in an error once the request's signal is aborted.
 */
export function stalledBodyAnswerOf(status: number): Answer {
  return async (_input, init) =>
    new Response(
      new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
        },
      }),
      { status, headers: { 'Content-Type': 'application/json' } },
    );
}

/** A 200 whose body never finishes arriving (`stalledBodyAnswerOf`). */
export const stalledBodyAnswer: Answer = stalledBodyAnswerOf(200);

/**
 * Answers the web app's requests at the HTTP boundary, one answer per request in the given order;
 * a request beyond them is refused, and the test sees it in the calls of the returned mock.
 */
export function fakeApi(...answers: Answer[]): Mock<typeof fetch> {
  const fake = vi.fn<typeof fetch>(() =>
    Promise.reject(new Error('The fake API has no answer for this request')),
  );
  for (const answer of answers) {
    fake.mockImplementationOnce(answer);
  }
  vi.stubGlobal('fetch', fake);
  return fake;
}

/** One upload the web app sent with `XMLHttpRequest`, and what the test can make of it. */
export interface SentUpload {
  readonly method: string;
  readonly path: string;
  /** The content type the app set on the request, or `null` when it set none. */
  readonly contentType: string | null;
  readonly body: unknown;
  /** Whether the app gave the upload up, by `abort()` or by a `timeout` it set. */
  readonly givenUp: boolean;
  /** Reports that `loaded` bytes of the body were sent, as the browser's upload `progress` event. */
  progress(loaded: number): void;
  /**
   * Ends the upload with `answer`: its status and body as the server's answer, or — for one that
   * fails before any response, as `noAnswer` — as an upload that ended without an answer.
   */
  end(answer: Answer): Promise<void>;
}

/**
 * Stands in for the browser's `XMLHttpRequest`, which the web app sends an upload with. Each upload
 * is added to the returned list as it is sent; the n-th is ended with the n-th answer at once, and
 * one beyond the answers stays open until the test ends it with `end`.
 *
 * What it keeps of the XMLHttpRequest Standard (https://xhr.spec.whatwg.org/): an answer sets
 * `status` and `responseText` and fires `load`, then `loadend`; an upload that ends without an
 * answer — a network error, `abort()`, or a `timeout` that passed — leaves `status` at 0 and fires
 * `error`, `abort` or `timeout`, then `loadend`; upload progress is a `progress` event on `upload`.
 * A `timeout` above 0 gives the upload up when it passes, whether it was set before `send()` or
 * during the upload; the standard measures it from the send in both cases, the fake from the
 * setting in the second, which only gives up later.
 */
export function fakeUploads(...answers: Answer[]): SentUpload[] {
  const sent: SentUpload[] = [];

  class FakeXmlHttpRequest extends EventTarget {
    readonly upload = new EventTarget();
    status = 0;
    responseText = '';
    #method = '';
    #path = '';
    readonly #headers = new Headers();
    #sent = false;
    #ended = false;
    #givenUp = false;
    #timeout = 0;
    #timer: ReturnType<typeof setTimeout> | undefined;

    get timeout() {
      return this.#timeout;
    }

    set timeout(ms: number) {
      this.#timeout = ms;
      if (this.#sent) {
        this.#armTimeout();
      }
    }

    open(method: string, url: string) {
      this.#method = method;
      this.#path = url;
    }

    setRequestHeader(name: string, value: string) {
      this.#headers.set(name, value);
    }

    send(body: unknown) {
      const request = this;
      const upload: SentUpload = {
        method: this.#method,
        path: this.#path,
        contentType: this.#headers.get('Content-Type'),
        body,
        get givenUp() {
          return request.#givenUp;
        },
        progress(loaded) {
          request.upload.dispatchEvent(
            new ProgressEvent('progress', { lengthComputable: true, loaded }),
          );
        },
        end: (answer) => this.#end(answer),
      };
      sent.push(upload);
      this.#sent = true;
      this.#armTimeout();
      const answer = answers[sent.length - 1];
      if (answer !== undefined) {
        void upload.end(answer);
      }
    }

    abort() {
      this.#giveUp('abort');
    }

    #armTimeout() {
      clearTimeout(this.#timer);
      if (this.#timeout > 0 && !this.#ended) {
        this.#timer = setTimeout(() => this.#giveUp('timeout'), this.#timeout);
      }
    }

    async #end(answer: Answer) {
      let response: Response | undefined;
      try {
        response = await answer();
      } catch {
        response = undefined;
      }
      const responseText = response === undefined ? '' : await response.text();
      if (this.#ended) {
        return;
      }
      this.#ended = true;
      clearTimeout(this.#timer);
      this.status = response?.status ?? 0;
      this.responseText = responseText;
      this.dispatchEvent(new ProgressEvent(response === undefined ? 'error' : 'load'));
      this.dispatchEvent(new ProgressEvent('loadend'));
    }

    #giveUp(type: 'abort' | 'timeout') {
      if (this.#ended) {
        return;
      }
      this.#ended = true;
      clearTimeout(this.#timer);
      this.#givenUp = true;
      this.dispatchEvent(new ProgressEvent(type));
      this.dispatchEvent(new ProgressEvent('loadend'));
    }
  }

  vi.stubGlobal('XMLHttpRequest', FakeXmlHttpRequest);
  return sent;
}

/** The message an upload is refused with in a test that gave no `fakeUploads`. */
export const uploadNotFaked = 'This test sends an upload but gave no fakeUploads(...) to answer it';

/**
 * Refuses every upload, so that no test sends a real one: `open` throws, and the upload fails at
 * once. A test's own `fakeUploads(...)` replaces it.
 */
export function refuseUploads(): void {
  vi.stubGlobal(
    'XMLHttpRequest',
    class RefusedXmlHttpRequest {
      open(): never {
        throw new Error(uploadNotFaked);
      }
    },
  );
}

/** Each request the fake was sent, in order: its method, its address and its body as sent. */
export function requestsTo(fake: Mock<typeof fetch>): Array<{
  method: string;
  path: string;
  body: unknown;
}> {
  return fake.mock.calls.map(([input, init]) => ({
    method: init?.method ?? 'GET',
    path: String(input),
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));
}
