import { z } from 'zod';

export const EXERCISE_NAME_MAX_LENGTH = 100;
export const EXERCISE_INSTRUCTIONS_MAX_LENGTH = 2000;
export const EXERCISE_SEARCH_MAX_LENGTH = 100;
export const VIDEO_ADDRESS_MAX_LENGTH = 2048;
/** The largest uploaded video, in bytes: 500 megabytes. */
export const VIDEO_UPLOAD_MAX_BYTES = 524_288_000;
const EXERCISE_ID_MAX_LENGTH = 64;
const CONTENT_TYPE_MAX_LENGTH = 255;

export const measures = ['repetitions', 'weighted_repetitions', 'seconds'] as const;

export type Measure = (typeof measures)[number];

export const exerciseFilters = ['all', 'mine', 'favourites', 'archived'] as const;

export type ExerciseFilter = (typeof exerciseFilters)[number];

export const videoStates = ['being_prepared', 'ready', 'failed'] as const;

export type VideoState = (typeof videoStates)[number];

const youtubeRefPattern = /^[A-Za-z0-9_-]{11}$/;
const vimeoRefPattern = /^[0-9]{1,12}$/;
const vimeoKeyPattern = /^[a-z0-9]{1,32}$/;

const youtubeLinkSchema = z.strictObject({
  site: z.literal('youtube'),
  ref: z.string().regex(youtubeRefPattern),
});

const vimeoLinkSchema = z.strictObject({
  site: z.literal('vimeo'),
  ref: z.string().regex(vimeoRefPattern),
  key: z.string().regex(vimeoKeyPattern).optional(),
});

/** One video on YouTube or Vimeo, as stored on an exercise; `key` is an unlisted Vimeo video's. */
export const videoLinkSchema = z.discriminatedUnion('site', [youtubeLinkSchema, vimeoLinkSchema]);

export type VideoLink = z.infer<typeof videoLinkSchema>;

const youtubeHosts = new Set([
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);

/** The parts of an address, by the generic syntax of RFC 3986 with `//` required. */
const addressPattern = /^([^:/?#]+):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/s;

/** Only A to Z are lowered: `toLowerCase` would also turn letters such as the Kelvin sign into `k`. */
function asciiLowerCase(text: string): string {
  return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** The values a query holds under `name`, as written: nothing in them is decoded. */
function queryValues(query: string, name: string): string[] {
  const values: string[] = [];
  for (const pair of query.split('&')) {
    const equals = pair.indexOf('=');
    if (equals !== -1 && pair.slice(0, equals) === name) {
      values.push(pair.slice(equals + 1));
    }
  }
  return values;
}

/** The one value a query holds under `name`; `null` for none or several. */
function onlyQueryValue(query: string, name: string): string | null {
  const values = queryValues(query, name);
  const [value] = values;
  return values.length === 1 && value !== undefined ? value : null;
}

function youtubeRef(host: string, segments: string[], query: string): string | null {
  const [first, second] = segments;
  if (host === 'youtu.be') {
    return segments.length === 1 ? first : null;
  }
  if (host === 'www.youtube-nocookie.com') {
    return segments.length === 2 && first === 'embed' ? second : null;
  }
  if (!youtubeHosts.has(host)) {
    return null;
  }
  if (segments.length === 1 && first === 'watch') {
    return onlyQueryValue(query, 'v');
  }
  if (segments.length === 2 && (first === 'shorts' || first === 'live' || first === 'embed')) {
    return second;
  }
  return null;
}

function vimeoLink(host: string, segments: string[], query: string): unknown {
  const [first, second, third] = segments;
  if (host === 'player.vimeo.com') {
    if (segments.length !== 2 || first !== 'video') {
      return null;
    }
    const keys = queryValues(query, 'h');
    if (keys.length > 1) {
      return null;
    }
    return keys.length === 1
      ? { site: 'vimeo', ref: second, key: keys[0] }
      : { site: 'vimeo', ref: second };
  }
  if (host !== 'vimeo.com' && host !== 'www.vimeo.com') {
    return null;
  }
  if (segments.length === 1) {
    return { site: 'vimeo', ref: first };
  }
  if (segments.length === 2) {
    return { site: 'vimeo', ref: first, key: second };
  }
  if (segments.length === 3 && first === 'channels' && second !== '') {
    return { site: 'vimeo', ref: third };
  }
  return null;
}

/**
 * The video an address names, when it is one of the forms YouTube and Vimeo hand out for one
 * video or their players' own addresses; `null` for anything else. The address is read by a
 * strict grammar rather than the URL parser, which repairs text such as a backslash for a slash,
 * a missing `//` or a written-out default port into an address it would then accept: here the
 * host must be one of the listed names exactly, so no user name and no port gets past it.
 */
export function parseVideoAddress(text: string): VideoLink | null {
  const parts = addressPattern.exec(text.trim());
  if (parts === null) {
    return null;
  }
  const [, scheme = '', authority = '', path = '', query = ''] = parts;
  if (asciiLowerCase(scheme) !== 'https') {
    return null;
  }
  const host = asciiLowerCase(authority);
  const segments = path.slice(1).split('/');

  const ref = youtubeRef(host, segments, query);
  // A YouTube player's addresses for a playlist and for a channel's live stream, each with the
  // length of an id.
  if (ref === 'videoseries' || ref === 'live_stream') {
    return null;
  }
  const candidate = ref === null ? vimeoLink(host, segments, query) : { site: 'youtube', ref };

  const parsed = videoLinkSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** The address of the player of a link, built from a fixed origin; throws for a forged link. */
export function playerAddress(link: VideoLink): string {
  const parsed = videoLinkSchema.parse(link);
  if (parsed.site === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${parsed.ref}`;
  }
  const address = `https://player.vimeo.com/video/${parsed.ref}?dnt=1`;
  return parsed.key === undefined ? address : `${address}&h=${parsed.key}`;
}

/**
 * The address of the page of a link's video on its own site, which `parseVideoAddress` reads back
 * to the same link: what a form shows for a stored link, since an exercise holds no address as typed.
 */
export function watchAddress(link: VideoLink): string {
  if (link.site === 'youtube') {
    return `https://www.youtube.com/watch?v=${link.ref}`;
  }
  return link.key === undefined
    ? `https://vimeo.com/${link.ref}`
    : `https://vimeo.com/${link.ref}/${link.key}`;
}

/** Text the database can store: no null character and no half of a surrogate pair. */
function storableText(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .refine((text) => text.isWellFormed() && !text.includes('\u0000'));
}

/** A name of white space only is refused; any other name is kept as it was typed. */
const nameSchema = storableText(EXERCISE_NAME_MAX_LENGTH).refine((text) => text.trim() !== '');

/** Instructions of white space only are none, as empty ones are; other text is kept as it is. */
const instructionsSchema = storableText(EXERCISE_INSTRUCTIONS_MAX_LENGTH).transform((text) =>
  text.trim() === '' ? undefined : text,
);

const exerciseFieldsSchema = z.strictObject({
  name: nameSchema,
  measure: z.enum(measures),
  instructions: instructionsSchema,
});

/** `GET /api/exercises`, its query. */
export const exerciseListQuerySchema = z.strictObject({
  filter: z.enum(exerciseFilters),
  search: storableText(EXERCISE_SEARCH_MAX_LENGTH).optional(),
});

export type ExerciseListQuery = z.infer<typeof exerciseListQuerySchema>;

/** `GET /api/exercises`; `video` says only which kind of video an exercise has. */
export const exerciseListResponseSchema = z.strictObject({
  exercises: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      measure: z.enum(measures),
      creatorName: z.string(),
      video: z.enum(['none', 'link', 'upload']),
      favourite: z.boolean(),
      archived: z.boolean(),
    }),
  ),
});

export type ExerciseListResponse = z.infer<typeof exerciseListResponseSchema>;

/** `POST /api/exercises`; `videoOf` names the exercise whose video a copy starts with. */
export const exerciseCreateRequestSchema = exerciseFieldsSchema
  .extend({
    videoAddress: z.string().max(VIDEO_ADDRESS_MAX_LENGTH).optional(),
    videoOf: z.string().max(EXERCISE_ID_MAX_LENGTH).optional(),
  })
  .refine((body) => body.videoAddress === undefined || body.videoOf === undefined, {
    message: 'A video address and a copied exercise are never sent together.',
  });

/** What is sent; once parsed, empty instructions are absent. */
export type ExerciseCreateRequest = z.input<typeof exerciseCreateRequestSchema>;

export const exerciseCreateResponseSchema = z.strictObject({
  id: z.string(),
  videoCopied: z.boolean(),
});

export type ExerciseCreateResponse = z.infer<typeof exerciseCreateResponseSchema>;

/** `PUT /api/exercises/:exerciseId`. */
export const exerciseChangeRequestSchema = exerciseFieldsSchema;

/** What is sent; once parsed, empty instructions are absent. */
export type ExerciseChangeRequest = z.input<typeof exerciseChangeRequestSchema>;

/** `GET /api/exercises/:exerciseId`; `canChange` says whether the caller may change it. */
export const exerciseResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  measure: z.enum(measures),
  instructions: z.string().nullable(),
  creatorName: z.string(),
  createdAt: z.iso.datetime(),
  archived: z.boolean(),
  favourite: z.boolean(),
  canChange: z.boolean(),
  video: z
    .union([
      youtubeLinkSchema.extend({ kind: z.literal('link') }),
      vimeoLinkSchema.extend({ kind: z.literal('link') }),
      z.strictObject({ kind: z.literal('upload'), state: z.enum(videoStates) }),
    ])
    .nullable(),
});

export type ExerciseResponse = z.infer<typeof exerciseResponseSchema>;

/** `PUT /api/exercises/:exerciseId/video-link`. */
export const videoLinkRequestSchema = z.strictObject({
  address: z.string().max(VIDEO_ADDRESS_MAX_LENGTH),
});

export type VideoLinkRequest = z.infer<typeof videoLinkRequestSchema>;

/**
 * `POST /api/exercises/:exerciseId/video-upload/check`. The size and the content type are the
 * server's to judge against its limits, so that it can say which one was passed.
 */
export const videoUploadCheckRequestSchema = z.strictObject({
  bytes: z.int().positive(),
  contentType: z.string().max(CONTENT_TYPE_MAX_LENGTH),
});

export type VideoUploadCheckRequest = z.infer<typeof videoUploadCheckRequestSchema>;
