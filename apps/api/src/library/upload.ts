import type { Clock } from '../clock.ts';
import type { Database } from '../db/database.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';
import {
  InvalidInputError,
  NotAVideoError,
  ProbeFailedError,
  VideoTooLargeError,
  VideoTooLongError,
} from '../errors.ts';
import { errorFields, type Log, type LogEntry } from '../log.ts';
import type { ConversionJob } from './conversion-queue.ts';
import { finishUpload } from './exercises.service.ts';
import type { ConversionOutcome, Converter } from './video-converter.ts';
import { discardUpload, removeVideoFile } from './video-removal.ts';
import type { Upload, VideoStore } from './video-store.ts';
import { checkProbe, needsToneMapping } from './videos.rules.ts';

// The steps of an upload that are its own: the length it declares, its probe, the watch on the
// place it holds while its body arrives, and the job that converts it once it is accepted.

const wholeNumber = /^\d+$/;

/**
 * The length a request's `Content-Length` declares: a positive whole number of bytes. Anything
 * else — none, a text that is not a number, 0 — is `invalid_input`.
 */
export function declaredLength(header: string | undefined): number {
  const bytes = header !== undefined && wholeNumber.test(header) ? Number(header) : Number.NaN;
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new InvalidInputError('An upload declares its length as a positive whole number.');
  }
  return bytes;
}

/**
 * Probes the received upload and answers whether its conversion maps HDR tones: what `checkProbe`
 * refuses is thrown as its own error, and a probe that fails — timed out, not started, cancelled,
 * killed, its output broken off — as `ProbeFailedError`, never as `not_a_video`. A refusal and a
 * failure are logged with their reason through `report`, a crash on the file under `crashed` with
 * the signal's name.
 */
export async function probedUpload(
  converter: Pick<Converter, 'probe'>,
  upload: Upload,
  signal: AbortSignal,
  report: (entry: LogEntry) => void,
): Promise<{ readonly hdr: boolean }> {
  const outcome = await converter.probe(upload.input, { signal });
  if (outcome.kind === 'failed') {
    report({ event: 'upload probe failed', reason: outcome.reason });
    throw new ProbeFailedError('The probe of an upload failed.');
  }
  const verdict = checkProbe(outcome.probe);
  if (outcome.crashedBy !== undefined) {
    report({ event: 'upload refused', reason: 'crashed', signal: outcome.crashedBy });
  } else if (verdict !== 'ok') {
    report({ event: 'upload refused', reason: verdict });
  }
  switch (verdict) {
    case 'ok':
      return { hdr: needsToneMapping(outcome.probe) };
    case 'not_a_video':
      throw new NotAVideoError();
    case 'video_too_long':
      throw new VideoTooLongError();
    case 'video_too_large':
      throw new VideoTooLargeError();
  }
}

/** How long an upload may hold its receiving place before it is logged. */
const heldLongMs = 10 * 60_000;
/** How often the time held is read from the clock, unless a test gives another. */
const heldCheckEveryMs = 1_000;

/**
 * Calls `onHeldLong` once when the clock reads more than 10 minutes past the time of this call —
 * read every `checkEveryMs`, a second unless given — unless the function it returns has stopped
 * the watch first.
 */
export function watchHeldPlace(
  clock: Clock,
  onHeldLong: () => void,
  checkEveryMs = heldCheckEveryMs,
): () => void {
  const since = clock.now().getTime();
  const timer = setInterval(() => {
    if (clock.now().getTime() - since > heldLongMs) {
      clearInterval(timer);
      onHeldLong();
    }
  }, checkEveryMs);
  // A watch keeps no stopping process alive.
  timer.unref();
  return () => clearInterval(timer);
}

/** What a conversion job uses: the parts the request had, and the log. */
export type JobParts = {
  readonly store: VideoStore;
  readonly converter: Pick<Converter, 'convert'>;
  readonly db: Database;
  readonly clock: Clock;
  readonly log: Log;
};

/**
 * An accepted upload: its folder, the organisation and exercise it was accepted for, the video id
 * it was given, whether its conversion maps HDR tones, and for the log the request and the
 * account it came from.
 */
export type AcceptedUpload = {
  readonly upload: Upload;
  readonly organisation: OrganisationRef;
  readonly exerciseId: string;
  readonly videoId: string;
  readonly hdr: boolean;
  readonly requestId: string;
  readonly accountId: string;
};

/** The reason a conversion that gave no video is logged under. */
function reasonOf(
  outcome: Exclude<ConversionOutcome, { kind: 'converted' }>,
): Readonly<Record<string, string>> {
  return 'crashedBy' in outcome && outcome.crashedBy !== undefined
    ? { reason: 'crashed', signal: outcome.crashedBy }
    : { reason: outcome.reason };
}

/**
 * The job that converts an accepted upload, inside its folder, and removes the folder whatever the
 * conversion ends in. A converted video is moved into the organisation's folder and marked ready
 * while the exercise still has it, being prepared, within its 15 minutes; otherwise the file just
 * moved is removed — but kept when the mark itself failed, since it may have committed. A move into
 * place or a mark that fails is logged and the video marked failed where that can be written. A
 * conversion refused, crashed, timed out, killed or not started, and a
 * rejected call of the converter, mark the video failed; one cancelled by the queue's stop leaves
 * it being prepared, which its 15 minutes turn into failed. Each is logged with the exercise's id,
 * the account's and a reason, never a program's output.
 */
export function conversionJob(parts: JobParts, accepted: AcceptedUpload): ConversionJob {
  return async (signal) => {
    try {
      await convertAndFinish(parts, accepted, signal);
    } finally {
      const { requestId, exerciseId, videoId, accountId } = accepted;
      await discardUpload(parts.log, parts.store, accepted.upload, {
        requestId,
        exerciseId,
        videoId,
        accountId,
      });
    }
  };
}

async function convertAndFinish(
  { store, converter, db, clock, log }: JobParts,
  { upload, organisation, exerciseId, videoId, hdr, requestId, accountId }: AcceptedUpload,
  signal: AbortSignal,
): Promise<void> {
  const ids = { requestId, exerciseId, videoId, accountId };
  const notConverted = (fields: LogEntry) =>
    log({ event: 'video not converted', ...ids, ...fields });
  const finish = (outcome: 'ready' | 'failed') =>
    db.inOrganisation({ organisation }, (ctx) =>
      finishUpload(ctx, { exerciseId, videoId, outcome, now: clock.now() }),
    );
  // A video that cannot be marked failed is logged, and is read as failed after its 15 minutes.
  const markFailed = async () => {
    try {
      await finish('failed');
    } catch (error) {
      notConverted({ reason: 'record_failed', ...errorFields(error) });
    }
  };
  let outcome: ConversionOutcome;
  try {
    outcome = await converter.convert(upload.input, upload.output, { hdr, signal });
  } catch (error) {
    notConverted({ reason: 'rejected', ...errorFields(error) });
    await markFailed();
    return;
  }
  if (outcome.kind === 'failed') {
    notConverted(reasonOf(outcome));
    if (outcome.reason !== 'cancelled') {
      await markFailed();
    }
    return;
  }
  try {
    await store.place(upload, organisation, videoId);
  } catch (error) {
    notConverted({ reason: 'place_failed', ...errorFields(error) });
    await markFailed();
    return;
  }
  let kept: boolean;
  try {
    kept = await finish('ready');
  } catch (error) {
    // The mark may have committed with only its answer lost: the file stays, so a ready video
    // never lacks it. Still being prepared, the video is marked failed now or by its 15 minutes,
    // and the file is left behind, named by this line.
    notConverted({ reason: 'record_failed', ...errorFields(error) });
    await markFailed();
    return;
  }
  if (!kept) {
    // Replaced, removed or past its 15 minutes: the file just moved into place belongs to nothing.
    log({ event: 'converted video not kept', ...ids });
    await removeVideoFile(log, store, organisation, videoId, ids);
  }
}
