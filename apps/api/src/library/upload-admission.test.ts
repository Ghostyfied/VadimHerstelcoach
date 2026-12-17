import type { PathLike } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureLog } from '../../test-support/log-capture.ts';
import { videoDirectory } from '../../test-support/video-files.ts';
import { type ActorFields, makeActor } from '../access/actor.ts';
import { ExerciseChangeScope } from '../access/authorise.ts';
import { mintOrganisationRef } from '../db/organisation-ref.ts';
import { ConflictError, NotAllowedError, VideoTooLargeError } from '../errors.ts';
import { createConversionQueue, waitingLimit } from './conversion-queue.ts';
import {
  admitUpload,
  checkUpload,
  largestUploadBytes,
  receivingPlaces,
  type UploadToAdmit,
  uploadContentTypes,
} from './upload-admission.ts';
import { createVideoStore } from './video-store.ts';

// Node's statfs through a spy that calls Node's own unless a test stands in for the free space,
// which a test cannot give the real disk; every other field is Node's own.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs) };
});

const actualFs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

afterEach(() => {
  // Drops a stand-in a test set; the spy calls Node's own again.
  vi.mocked(statfs).mockReset();
});

/** Stands in for the free space `statfs` reads: `freeBytes`, every other field Node's own. */
function freeSpaceWillBe(freeBytes: number): void {
  vi.mocked(statfs).mockImplementation((async (path: PathLike) => ({
    ...(await actualFs.statfs(path)),
    bavail: freeBytes,
    bsize: 1,
  })) as typeof statfs);
}

const floor = 5 * 1024 ** 3;
const plenty = 100 * 1024 ** 3;

const organisation = mintOrganisationRef('3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b');

function actorOf(id: string, account: Partial<ActorFields['account']> = {}) {
  return makeActor({
    organisation,
    account: {
      id,
      role: 'practitioner',
      isOwner: false,
      name: 'Sam Proef',
      language: 'en',
      ...account,
    },
    session: { id: '0b6f4e2a-5c1d-4f3e-9a8b-7c6d5e4f3a2b', secondStepAt: null },
  });
}

const creator = actorOf('7c9e6679-7425-40de-944b-e07fc1f90ae7');
const colleague = actorOf('1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a');
const owner = actorOf('9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d', { isOwner: true });
const client = actorOf('4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e', { role: 'client' });
const others = [
  actorOf('2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d'),
  actorOf('5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'),
  actorOf('8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e'),
];

const exercise = {
  id: 'e5c4b3a2-9f8e-4d7c-8b6a-5f4e3d2c1b0a',
  createdBy: creator.account.id,
  archivedAt: null,
};
const archived = { ...exercise, archivedAt: new Date('2026-11-01T09:00:00.000Z') };

const upload: UploadToAdmit = { actor: creator, exercise, contentType: 'video/mp4', bytes: 1000 };

/**
 * A server's parts for the decision, each the real one: the places of uploads being received, a
 * conversion queue with `waiting` places reserved, and a video store on a temporary directory.
 */
async function serverWith({ waiting = 0 }: { readonly waiting?: number } = {}) {
  const capture = captureLog();
  const queue = createConversionQueue({ log: capture.log });
  for (let place = 0; place < waiting; place += 1) {
    queue.reserve();
  }
  const parts = {
    places: receivingPlaces(),
    queue,
    store: createVideoStore(await videoDirectory()),
    log: capture.log,
    requestId: 'request-1',
  };
  return { capture, parts };
}

const deciders = [
  ['checkUpload', checkUpload],
  ['admitUpload', admitUpload],
] as const;

const archivedMessage = 'The exercise is archived.';
const contentTypeMessage = 'The content type is not one an upload may have.';
const busyMessage = 'The server cannot take this upload now; try again in a few minutes.';
const notTheCreator = 'Only the creator or the owner may change this exercise.';

describe('the limits an upload is held to', () => {
  it('are 524,288,000 bytes at most, of a video type or application/octet-stream', () => {
    expect(largestUploadBytes).toBe(524_288_000);
    expect(uploadContentTypes).toEqual({ prefix: 'video/', exact: ['application/octet-stream'] });
  });
});

describe.each(deciders)('%s: each refusal, in its order', (_name, decide) => {
  // Each case breaks its own condition and every later one, so a refusal answered out of order
  // gives a different error, or a line or a disk read the case does not expect.
  it('answers an archived exercise conflict before any other check, also for a colleague', async () => {
    const { capture, parts } = await serverWith({ waiting: waitingLimit });
    freeSpaceWillBe(0);

    await expect(
      decide(
        {
          actor: colleague,
          exercise: archived,
          contentType: 'image/png',
          bytes: 524_288_001,
        },
        parts,
      ),
    ).rejects.toThrow(new ConflictError(archivedMessage));
    expect(capture.entries).toEqual([]);
    expect(statfs).not.toHaveBeenCalled();
  });

  it.each([
    ['a colleague who did not create it', colleague, notTheCreator],
    ['a client', client, 'Only a practitioner may do this.'],
  ])(
    'answers %s not_allowed before the content type and what follows it',
    async (_who, actor, message) => {
      const { capture, parts } = await serverWith({ waiting: waitingLimit });
      freeSpaceWillBe(0);

      await expect(
        decide({ actor, exercise, contentType: 'image/png', bytes: 524_288_001 }, parts),
      ).rejects.toThrow(new NotAllowedError(message));
      expect(capture.entries).toEqual([]);
      expect(statfs).not.toHaveBeenCalled();
    },
  );

  it('answers a content type that is not a video not_allowed before the size and what follows it', async () => {
    const { capture, parts } = await serverWith({ waiting: waitingLimit });
    freeSpaceWillBe(0);

    await expect(
      decide({ ...upload, contentType: 'image/png', bytes: 524_288_001 }, parts),
    ).rejects.toThrow(new NotAllowedError(contentTypeMessage));
    expect(capture.entries).toEqual([]);
    expect(statfs).not.toHaveBeenCalled();
  });

  it('answers a size over 524,288,000 bytes video_too_large before the places, the queue and the disk', async () => {
    const { capture, parts } = await serverWith({ waiting: waitingLimit });
    freeSpaceWillBe(0);

    await expect(decide({ ...upload, bytes: 524_288_001 }, parts)).rejects.toThrow(
      VideoTooLargeError,
    );
    expect(capture.entries).toEqual([]);
    expect(statfs).not.toHaveBeenCalled();
  });

  it('answers a full queue conflict before the disk is read', async () => {
    const { capture, parts } = await serverWith({ waiting: waitingLimit });
    freeSpaceWillBe(0);

    await expect(decide(upload, parts)).rejects.toThrow(new ConflictError(busyMessage));
    expect(capture.entries).toEqual([]);
    expect(statfs).not.toHaveBeenCalled();
  });

  it.each([
    ['two uploads by others are', [others[0], others[1]]],
    ['one upload by the same account is', [creator]],
  ])(
    'answers conflict while %s being received, before the disk is read',
    async (_what, holders) => {
      const { capture, parts } = await serverWith();
      for (const holder of holders) {
        expect(parts.places.take(holder?.account.id ?? '')).toBeDefined();
      }
      freeSpaceWillBe(0);

      await expect(decide(upload, parts)).rejects.toThrow(new ConflictError(busyMessage));
      expect(capture.entries).toEqual([]);
      expect(statfs).not.toHaveBeenCalled();
    },
  );

  it('answers conflict when the upload would leave less than 5 gigabytes free, and logs one line', async () => {
    const { capture, parts } = await serverWith();
    freeSpaceWillBe(floor + 999);

    await expect(decide(upload, parts)).rejects.toThrow(new ConflictError(busyMessage));
    expect(capture.entries).toEqual([
      {
        event: 'upload refused for want of disk space',
        requestId: 'request-1',
        exerciseId: exercise.id,
        bytes: 1000,
        freeBytes: floor + 999,
      },
    ]);
  });
});

describe.each(deciders)('%s: what it admits', (_name, decide) => {
  it('admits the creator with their scope on the exercise', async () => {
    const { capture, parts } = await serverWith();
    freeSpaceWillBe(plenty);

    const admitted = await decide(upload, parts);

    const scope = 'scope' in admitted ? admitted.scope : admitted;
    expect(scope).toBeInstanceOf(ExerciseChangeScope);
    expect(scope).toMatchObject({
      exerciseId: exercise.id,
      practitionerId: creator.account.id,
      asOwner: false,
    });
    expect(capture.entries).toEqual([]);
  });

  it("admits the owner on a colleague's exercise, with the scope of a change as the owner", async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    const admitted = await decide({ ...upload, actor: owner }, parts);

    const scope = 'scope' in admitted ? admitted.scope : admitted;
    expect(scope).toMatchObject({
      exerciseId: exercise.id,
      practitionerId: owner.account.id,
      asOwner: true,
    });
  });

  it.each([
    'video/mp4',
    'video/quicktime',
    'VIDEO/MP4',
    'Video/QuickTime; codecs="hvc1"',
    ' video/mp4 ',
    'application/octet-stream',
    'Application/Octet-Stream; charset=binary',
  ])('admits the content type %j, read as the upload route reads it', async (contentType) => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    await expect(decide({ ...upload, contentType }, parts)).resolves.toBeDefined();
  });

  it.each([
    'image/heic',
    'application/json',
    'text/plain',
    'multipart/form-data; boundary=x',
    'videos/mp4',
    'video/',
    'application/octet-streams',
    '',
    undefined,
  ])('refuses the content type %j', async (contentType) => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    await expect(decide({ ...upload, contentType }, parts)).rejects.toThrow(
      new NotAllowedError(contentTypeMessage),
    );
  });

  it('admits exactly 524,288,000 bytes', async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    await expect(decide({ ...upload, bytes: 524_288_000 }, parts)).resolves.toBeDefined();
  });

  it('admits an upload while one place fewer than the limit waits in the queue', async () => {
    const { parts } = await serverWith({ waiting: waitingLimit - 1 });
    freeSpaceWillBe(plenty);

    await expect(decide(upload, parts)).resolves.toBeDefined();
  });

  it('admits an upload while one other is being received', async () => {
    const { parts } = await serverWith();
    parts.places.take(others[0]?.account.id ?? '');
    freeSpaceWillBe(plenty);

    await expect(decide(upload, parts)).resolves.toBeDefined();
  });

  it('admits an upload that leaves exactly 5 gigabytes free', async () => {
    const { capture, parts } = await serverWith();
    freeSpaceWillBe(floor + 1000);

    await expect(decide(upload, parts)).resolves.toBeDefined();
    expect(capture.entries).toEqual([]);
  });

  it('reserves no place in the queue', async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    await decide(upload, parts);

    expect(parts.queue.waiting()).toBe(0);
  });
});

describe('checkUpload', () => {
  it('takes no place: the same account is admitted again, and two others after it', async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    await checkUpload(upload, parts);
    await checkUpload(upload, parts);

    await expect(admitUpload(upload, parts)).resolves.toBeDefined();
    await expect(admitUpload({ ...upload, actor: owner }, parts)).resolves.toBeDefined();
  });
});

describe('admitUpload and the places of uploads being received', () => {
  /** The place of an upload by the account to an exercise of its own, or the refusal's message. */
  const admitted = (parts: Parameters<typeof admitUpload>[1], actor = creator) =>
    admitUpload(
      { ...upload, actor, exercise: { ...exercise, createdBy: actor.account.id } },
      parts,
    ).then(
      ({ place }) => place,
      (error: Error) => error.message,
    );

  it('takes a place for the account: no second upload of its own, and no third on the server', async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);

    expect(await admitted(parts, creator)).toEqual({ release: expect.any(Function) });
    expect(await admitted(parts, creator)).toBe(busyMessage);
    expect(await admitted(parts, owner)).toEqual({ release: expect.any(Function) });
    expect(await admitted(parts, colleague)).toBe(busyMessage);
  });

  it("frees the place when its holder hands it back, and a second hand-back frees no other's", async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(plenty);
    const first = await admitUpload(upload, parts);
    await admitUpload({ ...upload, actor: owner }, parts);

    first.place.release();
    first.place.release();

    expect(await admitted(parts, creator)).toEqual({ release: expect.any(Function) });
    expect(await admitted(parts, colleague)).toBe(busyMessage);
  });

  it('hands the place back when the disk has no room for the upload', async () => {
    const { parts } = await serverWith();
    freeSpaceWillBe(0);
    expect(await admitted(parts, creator)).toBe(busyMessage);

    freeSpaceWillBe(plenty);

    expect(await admitted(parts, creator)).toEqual({ release: expect.any(Function) });
    expect(await admitted(parts, owner)).toEqual({ release: expect.any(Function) });
  });

  it('hands the place back when the free space cannot be read, and passes the error on', async () => {
    const { parts } = await serverWith();
    vi.mocked(statfs).mockRejectedValueOnce(
      Object.assign(new Error('Input/output error.'), { code: 'EIO' }),
    );
    await expect(admitUpload(upload, parts)).rejects.toMatchObject({ code: 'EIO' });

    freeSpaceWillBe(plenty);

    expect(await admitted(parts, creator)).toEqual({ release: expect.any(Function) });
    expect(await admitted(parts, owner)).toEqual({ release: expect.any(Function) });
  });

  it.each([
    ['two accounts for the last place', [creator, owner], [others[0]]],
    ['one account twice, with no place taken', [creator, creator], []],
  ])('admits one of %s asking at once, and refuses the other', async (_what, takers, holders) => {
    const { parts } = await serverWith();
    for (const holder of holders) {
      parts.places.take(holder?.account.id ?? '');
    }
    freeSpaceWillBe(plenty);

    const answers = await Promise.all(takers.map((actor) => admitted(parts, actor)));

    expect(answers.filter((answer) => answer === busyMessage)).toHaveLength(1);
    expect(answers.filter((answer) => typeof answer === 'object')).toHaveLength(1);
  });
});

describe('receivingPlaces', () => {
  it('answers whether a place is free without taking one', () => {
    const places = receivingPlaces();

    expect(places.free(creator.account.id)).toBe(true);
    expect(places.free(creator.account.id)).toBe(true);
    places.take(creator.account.id);
    expect(places.free(creator.account.id)).toBe(false);
    expect(places.free(owner.account.id)).toBe(true);
    places.take(owner.account.id);
    expect(places.free(colleague.account.id)).toBe(false);
    expect(places.take(colleague.account.id)).toBeUndefined();
  });
});
