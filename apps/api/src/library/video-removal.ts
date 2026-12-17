import type { OrganisationRef } from '../db/organisation-ref.ts';
import { errorFields, type Log, type LogEntry } from '../log.ts';
import type { Upload, VideoStore } from './video-store.ts';

// The removals that follow a change already made — a video let go of, an upload no conversion
// took — and must not undo its answer: a removal that fails is logged and the caller goes on.

/**
 * Removes the file of the organisation's uploaded video `videoId`. A removal that fails is logged
 * as `video file not removed` with `context` — the ids that say whose file it was — the video's
 * id, the error's class and code: the file is left on disk, never served.
 */
export async function removeVideoFile(
  log: Log,
  store: Pick<VideoStore, 'remove'>,
  organisation: OrganisationRef,
  videoId: string,
  context: LogEntry,
): Promise<void> {
  try {
    await store.remove(organisation, videoId);
  } catch (error) {
    log({ event: 'video file not removed', ...context, videoId, ...errorFields(error) });
  }
}

/**
 * Removes an upload's folder and what it holds. A removal that fails is logged as `upload folder
 * not removed` with `context`, the error's class and code: the next start empties `incoming/`.
 */
export async function discardUpload(
  log: Log,
  store: Pick<VideoStore, 'discard'>,
  upload: Upload,
  context: LogEntry,
): Promise<void> {
  try {
    await store.discard(upload);
  } catch (error) {
    log({ event: 'upload folder not removed', ...context, ...errorFields(error) });
  }
}
