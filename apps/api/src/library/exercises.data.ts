import type { VideoLink } from '@herstelcoach/shared';
import {
  and,
  asc,
  eq,
  getTableColumns,
  gte,
  ilike,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
// The one form the database gives an id, an account's or an exercise's alike.
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import {
  type ClientSelfScope,
  type ExerciseChangeScope,
  isClientSelfScope,
  isExerciseChangeScope,
  isPractitionerScope,
  type PractitionerScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, exerciseFavourites, exercises } from '../db/schema.ts';

type ExerciseTableRow = typeof exercises.$inferSelect;

/**
 * An exercise as it is opened: every column, the name of the account that created it, and whether
 * the scope's practitioner marked it a favourite.
 */
export type ExerciseRow = ExerciseTableRow & {
  readonly creatorName: string;
  readonly favourite: boolean;
};

/** An exercise as the library's list shows it. */
export type ListedExercise = {
  readonly id: string;
  readonly name: string;
  readonly measure: ExerciseTableRow['measure'];
  readonly creatorName: string;
  readonly video: 'none' | 'link' | 'upload';
  readonly favourite: boolean;
  readonly archived: boolean;
};

export type ExerciseListQuery = {
  readonly filter: 'all' | 'mine' | 'favourites' | 'archived';
  readonly search?: string;
};

/** What a practitioner writes of an exercise; `instructions` is null for none, never empty. */
export type ExerciseFields = {
  readonly name: string;
  readonly measure: ExerciseTableRow['measure'];
  readonly instructions: string | null;
};

/** An uploaded video copied for a new exercise: its file's id, and when the copy was made. */
export type CopiedVideo = { readonly videoId: string; readonly uploadedAt: Date };

/**
 * A new exercise to store: what a practitioner writes of it, and its video — the link, or the
 * ready uploaded video copied for it, each null for none; the table refuses both at once.
 */
export type ExerciseToStore = ExerciseFields & {
  readonly link: VideoLink | null;
  readonly copiedVideo: CopiedVideo | null;
};

// The creator's account, in whatever state, a deactivated one included.
const creatorJoin = and(
  eq(accounts.organisationId, exercises.organisationId),
  eq(accounts.id, exercises.createdBy),
);

// The practitioner's own favourite mark on the exercise: at most one row, by the table's key.
function favouriteJoin(practitionerId: string): SQL | undefined {
  return and(
    eq(exerciseFavourites.organisationId, exercises.organisationId),
    eq(exerciseFavourites.exerciseId, exercises.id),
    eq(exerciseFavourites.practitionerAccountId, practitionerId),
  );
}

const isFavourite = sql<boolean>`${exerciseFavourites.exerciseId} is not null`;

function filterOf(filter: ExerciseListQuery['filter'], practitionerId: string): SQL | undefined {
  switch (filter) {
    case 'all':
      return isNull(exercises.archivedAt);
    case 'mine':
      return and(isNull(exercises.archivedAt), eq(exercises.createdBy, practitionerId));
    case 'favourites':
      return and(isNull(exercises.archivedAt), isFavourite);
    case 'archived':
      return isNotNull(exercises.archivedAt);
    default:
      throw new Error('Not a filter of the list.');
  }
}

/** `search` as a pattern that finds it anywhere in a text, its `%`, `_` and `\` as themselves. */
function containing(search: string): string {
  return `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

function searchOf(search: string | undefined): SQL | undefined {
  if (search === undefined) {
    return undefined;
  }
  const pattern = containing(search);
  return or(ilike(exercises.name, pattern), ilike(exercises.instructions, pattern));
}

/**
 * The organisation's exercises of `filter` — `all`, `mine` and `favourites` without the archived
 * ones, `mine` those the scope's practitioner created, `favourites` those the scope's practitioner
 * marked, `archived` only those — whose name or instructions hold
 * `search`, without regard to capitals, in the order of the name without regard to capitals, then
 * of the id; each with whether the scope's practitioner marked it a favourite. A value that is not
 * a real `PractitionerScope` is refused before any query.
 */
export async function listExercises(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  { filter, search }: ExerciseListQuery,
): Promise<ListedExercise[]> {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  const rows = await ctx.tx
    .select({
      id: exercises.id,
      name: exercises.name,
      measure: exercises.measure,
      creatorName: accounts.name,
      videoSite: exercises.videoSite,
      videoId: exercises.videoId,
      favourite: isFavourite,
      archivedAt: exercises.archivedAt,
    })
    .from(exercises)
    .innerJoin(accounts, creatorJoin)
    .leftJoin(exerciseFavourites, favouriteJoin(scope.practitionerId))
    .where(and(filterOf(filter, scope.practitionerId), searchOf(search)))
    .orderBy(sql`lower(${exercises.name})`, asc(exercises.id));
  return rows.map(({ videoSite, videoId, archivedAt, ...listed }) => ({
    ...listed,
    video: videoSite !== null ? 'link' : videoId !== null ? 'upload' : 'none',
    archived: archivedAt !== null,
  }));
}

/**
 * The organisation's exercise `id`, archived or not, with its creator's name and whether the
 * scope's practitioner marked it a favourite; null for an id the context cannot read, and, before
 * any query, for a text that is not an id in the database's form. A value that is not a real
 * `PractitionerScope` is refused before any query.
 */
export async function exerciseById(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
): Promise<ExerciseRow | null> {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  if (!isIdInTheDatabasesForm(id)) {
    return null;
  }
  const [row] = await ctx.tx
    .select({ ...getTableColumns(exercises), creatorName: accounts.name, favourite: isFavourite })
    .from(exercises)
    .innerJoin(accounts, creatorJoin)
    .leftJoin(exerciseFavourites, favouriteJoin(scope.practitionerId))
    .where(eq(exercises.id, id));
  return row ?? null;
}

/** An exercise's uploaded video: its id, its state and when it was uploaded, each null for none. */
export type ExerciseUpload = Pick<ExerciseRow, 'videoId' | 'videoState' | 'videoUploadedAt'>;

/**
 * The uploaded video of the organisation's exercise `id`, archived or not; null for an id the
 * context cannot read, and, before any query, for a text that is not an id in the database's form.
 * The scope proves only that the caller is a signed-in client of this organisation: its `clientId`
 * filters nothing, as the video is the practice's material, not the client's record. A value that
 * is not a real `ClientSelfScope` is refused before any query.
 */
export async function exerciseVideoForClient(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
): Promise<ExerciseUpload | null> {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  if (!isIdInTheDatabasesForm(id)) {
    return null;
  }
  const [row] = await ctx.tx
    .select({
      videoId: exercises.videoId,
      videoState: exercises.videoState,
      videoUploadedAt: exercises.videoUploadedAt,
    })
    .from(exercises)
    .where(eq(exercises.id, id));
  return row ?? null;
}

/** The three link columns for `link`, each null for none; a key only for a Vimeo video. */
function linkColumns(link: VideoLink | null) {
  return {
    videoSite: link?.site ?? null,
    videoRef: link?.ref ?? null,
    videoKey: link?.site === 'vimeo' ? (link.key ?? null) : null,
  };
}

/**
 * Stores a new exercise created by the scope's practitioner at `now`, with its `link` or its
 * `copiedVideo`, ready, as its video, or none, and answers its id. A value that is not a real
 * `PractitionerScope` is refused before any query.
 */
export async function insertExercise(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  { name, measure, instructions, link, copiedVideo }: ExerciseToStore,
  now: Date,
): Promise<string> {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  const [row] = await ctx.tx
    .insert(exercises)
    .values({
      // The creator's own organisation. The context reads no account of another, so a creator of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${scope.practitionerId})`,
      createdBy: scope.practitionerId,
      createdAt: now,
      name,
      measure,
      instructions,
      ...linkColumns(link),
      ...(copiedVideo === null
        ? {}
        : {
            videoId: copiedVideo.videoId,
            videoState: 'ready' as const,
            videoUploadedAt: copiedVideo.uploadedAt,
          }),
    })
    .returning({ id: exercises.id });
  if (row === undefined) {
    throw new Error('The insert returned no exercise.');
  }
  return row.id;
}

function changeScopeChecked(scope: ExerciseChangeScope): ExerciseChangeScope {
  if (!isExerciseChangeScope(scope)) {
    throw new Error('Not an exercise change scope.');
  }
  return scope;
}

/** Runs one update of the scope's exercise, limited by `conditions`; whether it changed the row. */
async function updateOne(
  ctx: OrganisationContext,
  { exerciseId }: ExerciseChangeScope,
  values: Partial<typeof exercises.$inferInsert>,
  ...conditions: SQL[]
): Promise<boolean> {
  const changed = await ctx.tx
    .update(exercises)
    .set(values)
    .where(and(eq(exercises.id, exerciseId), ...conditions))
    .returning({ id: exercises.id });
  return changed.length === 1;
}

/**
 * Changes the name, measure and instructions of the scope's exercise while it is not archived;
 * whether it did. A value that is not a real `ExerciseChangeScope` is refused before any query.
 */
export async function changeExercise(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  { name, measure, instructions }: ExerciseFields,
): Promise<boolean> {
  return updateOne(
    ctx,
    changeScopeChecked(scope),
    { name, measure, instructions },
    isNull(exercises.archivedAt),
  );
}

/**
 * Archives the scope's exercise at `now` when it is not archived; whether it did. A value that is
 * not a real `ExerciseChangeScope` is refused before any query.
 */
export async function archiveExercise(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  now: Date,
): Promise<boolean> {
  return updateOne(
    ctx,
    changeScopeChecked(scope),
    { archivedAt: now },
    isNull(exercises.archivedAt),
  );
}

/**
 * Unarchives the scope's exercise when it is archived; whether it did. A value that is not a real
 * `ExerciseChangeScope` is refused before any query.
 */
export async function unarchiveExercise(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
): Promise<boolean> {
  return updateOne(
    ctx,
    changeScopeChecked(scope),
    { archivedAt: null },
    isNotNull(exercises.archivedAt),
  );
}

/** What a change of an exercise's video let go of: the id of its uploaded video, null for none. */
export type VideoLetGo = { readonly letGo: string | null };

const noUpload = { videoId: null, videoState: null, videoUploadedAt: null } as const;

/**
 * Locks the scope's exercise's row `for update` while it is not archived, writes the video
 * `columns` to it, and answers the uploaded video the locked row held; nothing, changing nothing,
 * for an archived exercise. The id is read from the locked row, so a change committed while this
 * waited for the lock is the one it lets go of.
 */
async function replaceVideo(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  columns: Partial<typeof exercises.$inferInsert>,
): Promise<VideoLetGo | undefined> {
  const [held] = await ctx.tx
    .select({ videoId: exercises.videoId })
    .from(exercises)
    .where(and(eq(exercises.id, scope.exerciseId), isNull(exercises.archivedAt)))
    .for('update');
  if (held === undefined) {
    return undefined;
  }
  await updateOne(ctx, scope, columns);
  return { letGo: held.videoId };
}

/**
 * Sets the link of the scope's exercise to `link`, or removes it for null, clearing an uploaded
 * video with it, while the exercise is not archived; answers the uploaded video it let go of, and
 * nothing for an archived exercise. A value that is not a real `ExerciseChangeScope` is refused
 * before any query.
 */
export async function updateVideoLink(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  link: VideoLink | null,
): Promise<VideoLetGo | undefined> {
  return replaceVideo(ctx, changeScopeChecked(scope), { ...linkColumns(link), ...noUpload });
}

/**
 * Gives the scope's exercise the uploaded video `videoId`, being prepared since `uploadedAt`, in
 * place of any video it had, a link included, while the exercise is not archived; answers the
 * uploaded video it let go of, and nothing for an archived exercise. A value that is not a real
 * `ExerciseChangeScope` is refused before any query.
 */
export async function storeUpload(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  { videoId, uploadedAt }: { readonly videoId: string; readonly uploadedAt: Date },
): Promise<VideoLetGo | undefined> {
  return replaceVideo(ctx, changeScopeChecked(scope), {
    ...linkColumns(null),
    videoId,
    videoState: 'being_prepared',
    videoUploadedAt: uploadedAt,
  });
}

/**
 * Sets the video of the exercise `exerciseId` to `state` while it is still the video `videoId`,
 * still being prepared, and uploaded no earlier than `uploadedFrom`; whether it did. An exercise
 * the context cannot read changes nothing, and an id not in the database's form answers false
 * before any query.
 */
export async function finishPreparation(
  ctx: OrganisationContext,
  {
    exerciseId,
    videoId,
    state,
    uploadedFrom,
  }: {
    readonly exerciseId: string;
    readonly videoId: string;
    readonly state: 'ready' | 'failed';
    readonly uploadedFrom: Date;
  },
): Promise<boolean> {
  if (!isIdInTheDatabasesForm(exerciseId) || !isIdInTheDatabasesForm(videoId)) {
    return false;
  }
  const changed = await ctx.tx
    .update(exercises)
    .set({ videoState: state })
    .where(
      and(
        eq(exercises.id, exerciseId),
        eq(exercises.videoId, videoId),
        eq(exercises.videoState, 'being_prepared'),
        gte(exercises.videoUploadedAt, uploadedFrom),
      ),
    )
    .returning({ id: exercises.id });
  return changed.length === 1;
}
