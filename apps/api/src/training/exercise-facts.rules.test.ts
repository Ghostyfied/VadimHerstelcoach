import { clientVideoSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { exerciseFacts } from './exercise-facts.rules.ts';
import type { ExerciseRowFacts } from './exercise-reads.data.ts';

const uploadedAt = new Date('2026-12-17T10:00:00.000Z');
const atFifteenMinutes = new Date('2026-12-17T10:15:00.000Z');
const pastFifteenMinutes = new Date('2026-12-17T10:15:00.001Z');
const now = new Date('2026-12-17T12:00:00.000Z');

/** An exercise as `exercisesByIds` reads it: no instructions, not archived, no video, unless given. */
function row(fields: Partial<ExerciseRowFacts> = {}): ExerciseRowFacts {
  return {
    id: '0b6c9a52-3f1e-4d6b-9a57-2f0c1d7e8a90',
    name: 'Kniebuiging',
    measure: 'repetitions',
    instructions: null,
    archivedAt: null,
    videoSite: null,
    videoRef: null,
    videoKey: null,
    videoId: null,
    videoState: null,
    videoUploadedAt: null,
    ...fields,
  };
}

/** The upload columns of a video `state`, uploaded at 10:00. */
const upload = (state: 'being_prepared' | 'ready' | 'failed') =>
  ({
    videoId: '5d2f8e1a-7c4b-4a9e-8f3d-6b1a0c9e2d47',
    videoState: state,
    videoUploadedAt: uploadedAt,
  }) as const;

describe('exerciseFacts', () => {
  it('gives the id, name, measure and instructions as stored, not archived, with no video', () => {
    const stored = row({
      measure: 'weighted_repetitions',
      instructions: 'Rug recht.\nLangzaam zakken.',
    });

    expect(exerciseFacts(stored, now)).toEqual({
      id: stored.id,
      name: 'Kniebuiging',
      measure: 'weighted_repetitions',
      instructions: 'Rug recht.\nLangzaam zakken.',
      video: null,
      archived: false,
    });
  });

  it('marks an exercise archived when it has an archiving time', () => {
    const archivedAt = new Date('2026-11-01T09:00:00.000Z');

    expect(exerciseFacts(row({ archivedAt }), now).archived).toBe(true);
  });

  it('gives a YouTube link in the flat shape of a client video', () => {
    const { video } = exerciseFacts(row({ videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ' }), now);

    expect(video).toEqual({ kind: 'link', site: 'youtube', ref: 'dQw4w9WgXcQ' });
    expect(clientVideoSchema.parse(video)).toEqual(video);
  });

  it('gives a Vimeo link with its key when the row holds one, and without when not', () => {
    const withKey = exerciseFacts(
      row({ videoSite: 'vimeo', videoRef: '76979871', videoKey: 'abc123' }),
      now,
    ).video;
    const withoutKey = exerciseFacts(row({ videoSite: 'vimeo', videoRef: '76979871' }), now).video;

    expect(withKey).toEqual({ kind: 'link', site: 'vimeo', ref: '76979871', key: 'abc123' });
    expect(withoutKey).toEqual({ kind: 'link', site: 'vimeo', ref: '76979871' });
    expect(clientVideoSchema.parse(withKey)).toEqual(withKey);
    expect(clientVideoSchema.parse(withoutKey)).toEqual(withoutKey);
  });

  it('gives a ready upload as an upload with nothing else, however long ago it was uploaded', () => {
    for (const at of [uploadedAt, atFifteenMinutes, pastFifteenMinutes, now]) {
      const { video } = exerciseFacts(row(upload('ready')), at);

      expect(video).toEqual({ kind: 'upload' });
      expect(clientVideoSchema.parse(video)).toEqual(video);
    }
  });

  it('gives no video for an upload still being prepared, up to and at exactly 15 minutes after it', () => {
    for (const at of [uploadedAt, atFifteenMinutes]) {
      expect(exerciseFacts(row(upload('being_prepared')), at).video).toBeNull();
    }
  });

  it('gives no video for an upload still marked as being prepared past 15 minutes, which has failed', () => {
    for (const at of [pastFifteenMinutes, now]) {
      expect(exerciseFacts(row(upload('being_prepared')), at).video).toBeNull();
    }
  });

  it('gives no video for a failed upload', () => {
    expect(exerciseFacts(row(upload('failed')), uploadedAt).video).toBeNull();
  });

  it('gives no video for an archived exercise that has none, and keeps the video of an archived one', () => {
    const archivedAt = new Date('2026-11-01T09:00:00.000Z');

    expect(exerciseFacts(row({ archivedAt }), now).video).toBeNull();
    expect(exerciseFacts(row({ archivedAt, ...upload('ready') }), now)).toMatchObject({
      archived: true,
      video: { kind: 'upload' },
    });
  });
});
