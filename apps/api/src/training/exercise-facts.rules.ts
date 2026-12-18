import type { ClientVideo, Measure } from '@herstelcoach/shared';
import { linkOf, stateOf } from '../library/videos.rules.ts';
import type { ExerciseRowFacts } from './exercise-reads.data.ts';

/** What a client is shown of an exercise of their schema. */
export type ExerciseFacts = {
  readonly id: string;
  readonly name: string;
  readonly measure: Measure;
  readonly instructions: string | null;
  readonly video: ClientVideo | null;
  readonly archived: boolean;
};

/** The video a client may play at `now`: the link, or the upload only once it is ready. */
function clientVideoOf(row: ExerciseRowFacts, now: Date): ClientVideo | null {
  const { videoId, videoState, videoUploadedAt } = row;
  if (videoId !== null && videoState !== null && videoUploadedAt !== null) {
    return stateOf({ videoState, videoUploadedAt }, now) === 'ready' ? { kind: 'upload' } : null;
  }
  const link = linkOf(row);
  return link === null ? null : { kind: 'link', ...link };
}

/** An exercise as stored, as a client is shown it at `now`. */
export function exerciseFacts(row: ExerciseRowFacts, now: Date): ExerciseFacts {
  return {
    id: row.id,
    name: row.name,
    measure: row.measure,
    instructions: row.instructions,
    video: clientVideoOf(row, now),
    archived: row.archivedAt !== null,
  };
}
