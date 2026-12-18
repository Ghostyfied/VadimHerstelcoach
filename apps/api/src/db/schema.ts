import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  type PgPolicy,
  pgPolicy,
  pgRole,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Created outside the migrations, by the database setup; a migration never creates or alters it.
export const applicationRole = pgRole('herstelcoach_app').existing();

export function isolationPolicy(name: string, column: AnyPgColumn): PgPolicy {
  const sameOrganisation = sql`${column} = nullif(current_setting('app.organisation_id', true), '')::uuid`;
  return pgPolicy(name, {
    as: 'permissive',
    for: 'all',
    to: applicationRole,
    using: sameOrganisation,
    withCheck: sameOrganisation,
  });
}

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// A SHA-256 or HMAC-SHA256 hash.
const isHash = (column: AnyPgColumn) => sql`octet_length(${column}) = 32`;

export const organisations = pgTable(
  'organisations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    timeZone: text('time_zone').notNull().default('Europe/Amsterdam'),
    inactivityDays: smallint('inactivity_days').notNull().default(7),
  },
  (table) => [
    check('organisations_inactivity_days_range', sql`${table.inactivityDays} between 1 and 90`),
    isolationPolicy('organisations_isolation', table.id),
  ],
).enableRLS();

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    email: text('email').notNull(),
    name: text('name').notNull(),
    role: text('role').$type<'practitioner' | 'client'>().notNull(),
    isOwner: boolean('is_owner').notNull().default(false),
    roleLabel: text('role_label').$type<'physio' | 'strength_trainer' | 'technique_analyst'>(),
    language: text('language').$type<'nl' | 'en'>().notNull(),
    state: text('state').$type<'invited' | 'active' | 'withdrawn' | 'deactivated'>().notNull(),
    passwordHash: text('password_hash'),
    secondStepSecret: bytea('second_step_secret'),
    secondStepKeyId: text('second_step_key_id'),
    secondStepConfirmedAt: time('second_step_confirmed_at'),
    secondStepLastCounter: integer('second_step_last_counter'),
  },
  (table) => [
    uniqueIndex('accounts_email_unique').on(table.email),
    uniqueIndex('accounts_one_owner').on(table.organisationId).where(sql`${table.isOwner}`),
    unique('accounts_organisation_id_id_unique').on(table.organisationId, table.id),
    unique('accounts_organisation_id_id_role_unique').on(
      table.organisationId,
      table.id,
      table.role,
    ),
    check('accounts_email_lower_case', sql`${table.email} = lower(${table.email})`),
    check('accounts_name_length', sql`char_length(${table.name}) <= 100`),
    check('accounts_name_not_blank', sql`btrim(${table.name}) <> ''`),
    // Unicode's control characters (U+0001 to U+001F, U+007F to U+009F), the line and paragraph
    // separators, and the characters that turn the direction of text.
    check(
      'accounts_name_no_control',
      sql`${table.name} !~ '[\\x01-\\x1f\\x7f-\\x9f\\u061c\\u200e\\u200f\\u2028-\\u202e\\u2066-\\u2069]'`,
    ),
    check('accounts_role_values', sql`${table.role} in ('practitioner', 'client')`),
    check(
      'accounts_owner_practitioner',
      sql`not ${table.isOwner} or ${table.role} = 'practitioner'`,
    ),
    check(
      'accounts_role_label_values',
      sql`${table.roleLabel} in ('physio', 'strength_trainer', 'technique_analyst')`,
    ),
    check(
      'accounts_role_label_practitioners',
      sql`(${table.role} = 'practitioner') = (${table.roleLabel} is not null)`,
    ),
    check('accounts_language_values', sql`${table.language} in ('nl', 'en')`),
    check(
      'accounts_state_values',
      sql`${table.state} in ('invited', 'active', 'withdrawn', 'deactivated')`,
    ),
    check(
      'accounts_second_step_key',
      sql`(${table.secondStepSecret} is null) = (${table.secondStepKeyId} is null)`,
    ),
    check(
      'accounts_second_step_confirmed',
      sql`${table.secondStepConfirmedAt} is null or ${table.secondStepSecret} is not null`,
    ),
    // The last accepted step belongs to a secret: clearing the secret clears it too.
    check(
      'accounts_second_step_counter',
      sql`${table.secondStepLastCounter} is null or (${table.secondStepSecret} is not null and ${table.secondStepLastCounter} >= 0)`,
    ),
    isolationPolicy('accounts_isolation', table.organisationId),
  ],
).enableRLS();

// The columns every link table shares: a link belongs to one account of its organisation.
const linkColumns = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull(),
  accountId: uuid('account_id').notNull(),
  tokenHash: bytea('token_hash').notNull().unique(),
});

export const invitations = pgTable(
  'invitations',
  {
    ...linkColumns(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    endedAt: time('ended_at'),
  },
  (table) => [
    foreignKey({
      name: 'invitations_account_fk',
      columns: [table.organisationId, table.accountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('invitations_token_hash_length', isHash(table.tokenHash)),
    isolationPolicy('invitations_isolation', table.organisationId),
  ],
).enableRLS();

export const passwordResets = pgTable(
  'password_resets',
  {
    ...linkColumns(),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    endedAt: time('ended_at'),
  },
  (table) => [
    foreignKey({
      name: 'password_resets_account_fk',
      columns: [table.organisationId, table.accountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('password_resets_token_hash_length', isHash(table.tokenHash)),
    isolationPolicy('password_resets_isolation', table.organisationId),
  ],
).enableRLS();

export const secondStepLinks = pgTable(
  'second_step_links',
  {
    ...linkColumns(),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    endedAt: time('ended_at'),
  },
  (table) => [
    foreignKey({
      name: 'second_step_links_account_fk',
      columns: [table.organisationId, table.accountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('second_step_links_token_hash_length', isHash(table.tokenHash)),
    isolationPolicy('second_step_links_isolation', table.organisationId),
  ],
).enableRLS();

export const sessions = pgTable(
  'sessions',
  {
    ...linkColumns(),
    kind: text('kind').$type<'full' | 'second_step' | 'setup'>().notNull(),
    expiresAt: time('expires_at').notNull(),
    endedAt: time('ended_at'),
    secondStepAt: time('second_step_at'),
    failedChecks: integer('failed_checks').notNull().default(0),
  },
  (table) => [
    foreignKey({
      name: 'sessions_account_fk',
      columns: [table.organisationId, table.accountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('sessions_token_hash_length', isHash(table.tokenHash)),
    check('sessions_kind_values', sql`${table.kind} in ('full', 'second_step', 'setup')`),
    check('sessions_failed_checks_not_negative', sql`${table.failedChecks} >= 0`),
    isolationPolicy('sessions_isolation', table.organisationId),
  ],
).enableRLS();

export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    accountId: uuid('account_id').notNull(),
    codeHash: bytea('code_hash').notNull(),
    usedAt: time('used_at'),
  },
  (table) => [
    foreignKey({
      name: 'recovery_codes_account_fk',
      columns: [table.organisationId, table.accountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('recovery_codes_code_hash_length', isHash(table.codeHash)),
    isolationPolicy('recovery_codes_isolation', table.organisationId),
  ],
).enableRLS();

// A practitioner's place on a client's treatment team. Each reference to an account carries the
// organisation, and the two team references also the role, held by a column that is always that
// role. An end is written once: a trigger refuses every update of a membership that has ended.
export const teamMemberships = pgTable(
  'team_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    clientAccountId: uuid('client_account_id').notNull(),
    clientRole: text('client_role').$type<'client'>().notNull().default('client'),
    practitionerAccountId: uuid('practitioner_account_id').notNull(),
    practitionerRole: text('practitioner_role')
      .$type<'practitioner'>()
      .notNull()
      .default('practitioner'),
    startedAt: time('started_at').notNull(),
    endedAt: time('ended_at'),
    addedBy: uuid('added_by').notNull(),
    endedBy: uuid('ended_by'),
  },
  (table) => [
    foreignKey({
      name: 'team_memberships_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'team_memberships_practitioner_fk',
      columns: [table.organisationId, table.practitionerAccountId, table.practitionerRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'team_memberships_added_by_fk',
      columns: [table.organisationId, table.addedBy],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    foreignKey({
      name: 'team_memberships_ended_by_fk',
      columns: [table.organisationId, table.endedBy],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('team_memberships_client_role_value', sql`${table.clientRole} = 'client'`),
    check(
      'team_memberships_practitioner_role_value',
      sql`${table.practitionerRole} = 'practitioner'`,
    ),
    check(
      'team_memberships_end_complete',
      sql`(${table.endedAt} is null) = (${table.endedBy} is null)`,
    ),
    check(
      'team_memberships_end_not_before_start',
      sql`${table.endedAt} is null or ${table.endedAt} >= ${table.startedAt}`,
    ),
    uniqueIndex('team_memberships_one_open')
      .on(table.clientAccountId, table.practitionerAccountId)
      .where(sql`${table.endedAt} is null`),
    isolationPolicy('team_memberships_isolation', table.organisationId),
  ],
).enableRLS();

// What an owner did that reached a client without team membership. Written by the server, with
// the time from its clock; never changed or removed.
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    action: text('action').$type<'team_member_added' | 'team_member_removed'>().notNull(),
    actorAccountId: uuid('actor_account_id').notNull(),
    clientAccountId: uuid('client_account_id'),
    subjectAccountId: uuid('subject_account_id'),
    createdAt: time('created_at').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'audit_log_actor_fk',
      columns: [table.organisationId, table.actorAccountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    foreignKey({
      name: 'audit_log_client_fk',
      columns: [table.organisationId, table.clientAccountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    foreignKey({
      name: 'audit_log_subject_fk',
      columns: [table.organisationId, table.subjectAccountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    isolationPolicy('audit_log_isolation', table.organisationId),
  ],
).enableRLS();

// An exercise of the organisation's library. Its video is a link (site, video and, for an
// unlisted Vimeo video, a key) or an uploaded file named by `video_id`, never both. The link
// patterns are the shared `videoLinkSchema`'s; PostgreSQL's `$` matches only at the end of the
// text, so a trailing newline is refused as the schema refuses it.
export const exercises = pgTable(
  'exercises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    name: text('name').notNull(),
    measure: text('measure').$type<'repetitions' | 'weighted_repetitions' | 'seconds'>().notNull(),
    instructions: text('instructions'),
    createdBy: uuid('created_by').notNull(),
    createdAt: time('created_at').notNull(),
    archivedAt: time('archived_at'),
    videoSite: text('video_site').$type<'youtube' | 'vimeo'>(),
    videoRef: text('video_ref'),
    videoKey: text('video_key'),
    videoId: uuid('video_id').unique(),
    videoState: text('video_state').$type<'being_prepared' | 'ready' | 'failed'>(),
    videoUploadedAt: time('video_uploaded_at'),
  },
  (table) => [
    unique('exercises_organisation_id_id_unique').on(table.organisationId, table.id),
    foreignKey({
      name: 'exercises_created_by_fk',
      columns: [table.organisationId, table.createdBy],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    check('exercises_name_length', sql`char_length(${table.name}) between 1 and 100`),
    check(
      'exercises_measure_values',
      sql`${table.measure} in ('repetitions', 'weighted_repetitions', 'seconds')`,
    ),
    check(
      'exercises_instructions_length',
      sql`char_length(${table.instructions}) between 1 and 2000`,
    ),
    // `coalesce`: a key beside no site must be refused, not let through as unknown.
    check(
      'exercises_video_link_complete',
      sql`(${table.videoSite} is null) = (${table.videoRef} is null) and (${table.videoKey} is null or coalesce(${table.videoSite} = 'vimeo', false))`,
    ),
    // Also the check on the site: with a video, any site but the two matches no pattern.
    check(
      'exercises_video_ref_pattern',
      sql`${table.videoRef} is null or (${table.videoSite} = 'youtube' and ${table.videoRef} ~ '^[A-Za-z0-9_-]{11}$') or (${table.videoSite} = 'vimeo' and ${table.videoRef} ~ '^[0-9]{1,12}$')`,
    ),
    check('exercises_video_key_pattern', sql`${table.videoKey} ~ '^[a-z0-9]{1,32}$'`),
    check(
      'exercises_video_state_values',
      sql`${table.videoState} in ('being_prepared', 'ready', 'failed')`,
    ),
    check(
      'exercises_video_upload_complete',
      sql`(${table.videoId} is null) = (${table.videoState} is null) and (${table.videoId} is null) = (${table.videoUploadedAt} is null)`,
    ),
    check('exercises_one_video', sql`${table.videoSite} is null or ${table.videoId} is null`),
    isolationPolicy('exercises_isolation', table.organisationId),
  ],
).enableRLS();

// A practitioner's mark on an exercise: one per practitioner and exercise.
export const exerciseFavourites = pgTable(
  'exercise_favourites',
  {
    organisationId: uuid('organisation_id').notNull(),
    exerciseId: uuid('exercise_id').notNull(),
    practitionerAccountId: uuid('practitioner_account_id').notNull(),
    createdAt: time('created_at').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'exercise_favourites_pk',
      columns: [table.exerciseId, table.practitionerAccountId],
    }),
    foreignKey({
      name: 'exercise_favourites_exercise_fk',
      columns: [table.organisationId, table.exerciseId],
      foreignColumns: [exercises.organisationId, exercises.id],
    }),
    foreignKey({
      name: 'exercise_favourites_practitioner_fk',
      columns: [table.organisationId, table.practitionerAccountId],
      foreignColumns: [accounts.organisationId, accounts.id],
    }),
    isolationPolicy('exercise_favourites_isolation', table.organisationId),
  ],
).enableRLS();

// The client a row of the training tables belongs to. A reference to the client's account carries
// the organisation and the role, held by a column that is always `client`.
const clientColumns = () => ({
  organisationId: uuid('organisation_id').notNull(),
  clientAccountId: uuid('client_account_id').notNull(),
  clientRole: text('client_role').$type<'client'>().notNull().default('client'),
});

const weightKg = (name: string) => numeric(name, { precision: 5, scale: 1, mode: 'number' });

// A version of a client's schema, saved whole by a practitioner and never changed.
export const schemaVersions = pgTable(
  'schema_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...clientColumns(),
    number: integer('number').notNull(),
    document: jsonb('document').notNull(),
    savedBy: uuid('saved_by').notNull(),
    savedByRole: text('saved_by_role').$type<'practitioner'>().notNull().default('practitioner'),
    savedAt: time('saved_at').notNull(),
  },
  (table) => [
    unique('schema_versions_client_number_unique').on(
      table.organisationId,
      table.clientAccountId,
      table.number,
    ),
    unique('schema_versions_organisation_id_id_unique').on(table.organisationId, table.id),
    unique('schema_versions_client_id_unique').on(
      table.organisationId,
      table.clientAccountId,
      table.id,
    ),
    foreignKey({
      name: 'schema_versions_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'schema_versions_saved_by_fk',
      columns: [table.organisationId, table.savedBy, table.savedByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('schema_versions_client_role_value', sql`${table.clientRole} = 'client'`),
    check('schema_versions_saved_by_role_value', sql`${table.savedByRole} = 'practitioner'`),
    check('schema_versions_number_positive', sql`${table.number} >= 1`),
    isolationPolicy('schema_versions_isolation', table.organisationId),
  ],
).enableRLS();

// A training a client logged against one of their own schema versions. The workout's name is
// copied at "done"; the request id makes a retried "done" store the training once.
export const trainings = pgTable(
  'trainings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...clientColumns(),
    requestId: uuid('request_id').notNull(),
    schemaVersionId: uuid('schema_version_id').notNull(),
    workoutKey: uuid('workout_key').notNull(),
    workoutName: text('workout_name').notNull(),
    loggedAt: time('logged_at').notNull(),
    loggedOn: date('logged_on', { mode: 'string' }).notNull(),
    note: text('note'),
    editedAt: time('edited_at'),
  },
  (table) => [
    unique('trainings_request_id_unique').on(
      table.organisationId,
      table.clientAccountId,
      table.requestId,
    ),
    unique('trainings_client_id_unique').on(table.organisationId, table.clientAccountId, table.id),
    foreignKey({
      name: 'trainings_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'trainings_schema_version_fk',
      columns: [table.organisationId, table.clientAccountId, table.schemaVersionId],
      foreignColumns: [
        schemaVersions.organisationId,
        schemaVersions.clientAccountId,
        schemaVersions.id,
      ],
    }),
    check('trainings_client_role_value', sql`${table.clientRole} = 'client'`),
    check('trainings_note_length', sql`char_length(${table.note}) <= 2000`),
    isolationPolicy('trainings_isolation', table.organisationId),
  ],
).enableRLS();

// One exercise line of a training: the exercise's name, the line's measure and the prescription
// as they were at "done", and the client's effort and pain.
export const trainingLines = pgTable(
  'training_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    clientAccountId: uuid('client_account_id').notNull(),
    trainingId: uuid('training_id').notNull(),
    position: integer('position').notNull(),
    lineKey: uuid('line_key').notNull(),
    exerciseId: uuid('exercise_id').notNull(),
    exerciseName: text('exercise_name').notNull(),
    measure: text('measure').$type<'repetitions' | 'weighted_repetitions' | 'seconds'>().notNull(),
    prescribedSets: integer('prescribed_sets').notNull(),
    prescribedAmount: integer('prescribed_amount').notNull(),
    prescribedWeightKg: weightKg('prescribed_weight_kg'),
    effort: smallint('effort'),
    pain: text('pain').$type<'less' | 'same' | 'more'>(),
  },
  (table) => [
    unique('training_lines_training_position_unique').on(table.trainingId, table.position),
    unique('training_lines_client_id_unique').on(
      table.organisationId,
      table.clientAccountId,
      table.id,
    ),
    foreignKey({
      name: 'training_lines_training_fk',
      columns: [table.organisationId, table.clientAccountId, table.trainingId],
      foreignColumns: [trainings.organisationId, trainings.clientAccountId, trainings.id],
    }),
    foreignKey({
      name: 'training_lines_exercise_fk',
      columns: [table.organisationId, table.exerciseId],
      foreignColumns: [exercises.organisationId, exercises.id],
    }),
    check(
      'training_lines_measure_values',
      sql`${table.measure} in ('repetitions', 'weighted_repetitions', 'seconds')`,
    ),
    check('training_lines_prescribed_sets_range', sql`${table.prescribedSets} between 1 and 10`),
    check(
      'training_lines_prescribed_amount_range',
      sql`${table.prescribedAmount} between 1 and 3600`,
    ),
    check(
      'training_lines_prescribed_weight_kg_range',
      sql`${table.prescribedWeightKg} between 0 and 500`,
    ),
    check('training_lines_effort_range', sql`${table.effort} between 0 and 10`),
    check('training_lines_pain_values', sql`${table.pain} in ('less', 'same', 'more')`),
    isolationPolicy('training_lines_isolation', table.organisationId),
  ],
).enableRLS();

// One set of a training line, as the client performed it. "As prescribed" is the one value stored
// without being typed, and only for a set that was done.
export const trainingSets = pgTable(
  'training_sets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organisationId: uuid('organisation_id').notNull(),
    clientAccountId: uuid('client_account_id').notNull(),
    trainingLineId: uuid('training_line_id').notNull(),
    position: integer('position').notNull(),
    amount: integer('amount'),
    weightKg: weightKg('weight_kg'),
    done: boolean('done').notNull(),
    asPrescribed: boolean('as_prescribed').notNull(),
  },
  (table) => [
    unique('training_sets_line_position_unique').on(table.trainingLineId, table.position),
    foreignKey({
      name: 'training_sets_training_line_fk',
      columns: [table.organisationId, table.clientAccountId, table.trainingLineId],
      foreignColumns: [
        trainingLines.organisationId,
        trainingLines.clientAccountId,
        trainingLines.id,
      ],
    }),
    check('training_sets_position_range', sql`${table.position} between 1 and 10`),
    check('training_sets_amount_range', sql`${table.amount} between 1 and 3600`),
    check('training_sets_weight_kg_range', sql`${table.weightKg} between 0 and 500`),
    check('training_sets_as_prescribed_done', sql`not ${table.asPrescribed} or ${table.done}`),
    isolationPolicy('training_sets_isolation', table.organisationId),
  ],
).enableRLS();

// Up to when a client has marked the updates of their schema seen: one row per client.
export const clientUpdatesSeen = pgTable(
  'client_updates_seen',
  {
    ...clientColumns(),
    seenAt: time('seen_at').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'client_updates_seen_pk',
      columns: [table.organisationId, table.clientAccountId],
    }),
    foreignKey({
      name: 'client_updates_seen_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('client_updates_seen_client_role_value', sql`${table.clientRole} = 'client'`),
    isolationPolicy('client_updates_seen_isolation', table.organisationId),
  ],
).enableRLS();

// An author of a row of the overview tables: a practitioner's account of the row's organisation,
// held by a column that is always `practitioner`.
const authorRole = (name: string) =>
  text(name).$type<'practitioner'>().notNull().default('practitioner');

const dateOnly = (name: string) => date(name, { mode: 'string' });

// A client's trajectory: the current one or the next, its dates, and once a team member ends it,
// who ended it and when. An end is written once: a trigger refuses every update of an ended one.
export const trajectories = pgTable(
  'trajectories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...clientColumns(),
    slot: text('slot').$type<'current' | 'next'>().notNull(),
    startDate: dateOnly('start_date').notNull(),
    endDate: dateOnly('end_date').notNull(),
    startedBy: uuid('started_by').notNull(),
    startedByRole: authorRole('started_by_role'),
    startedAt: time('started_at').notNull(),
    endedBy: uuid('ended_by'),
    endedByRole: authorRole('ended_by_role'),
    endedAt: time('ended_at'),
  },
  (table) => [
    unique('trajectories_client_id_unique').on(
      table.organisationId,
      table.clientAccountId,
      table.id,
    ),
    uniqueIndex('trajectories_one_open_per_slot')
      .on(table.organisationId, table.clientAccountId, table.slot)
      .where(sql`${table.endedAt} is null`),
    foreignKey({
      name: 'trajectories_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'trajectories_started_by_fk',
      columns: [table.organisationId, table.startedBy, table.startedByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'trajectories_ended_by_fk',
      columns: [table.organisationId, table.endedBy, table.endedByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('trajectories_client_role_value', sql`${table.clientRole} = 'client'`),
    check('trajectories_started_by_role_value', sql`${table.startedByRole} = 'practitioner'`),
    check('trajectories_ended_by_role_value', sql`${table.endedByRole} = 'practitioner'`),
    check('trajectories_slot_values', sql`${table.slot} in ('current', 'next')`),
    check('trajectories_end_date_not_before_start', sql`${table.endDate} >= ${table.startDate}`),
    check(
      'trajectories_end_complete',
      sql`(${table.endedAt} is null) = (${table.endedBy} is null)`,
    ),
    isolationPolicy('trajectories_isolation', table.organisationId),
  ],
).enableRLS();

// A change of a trajectory's dates: the dates before and after, who changed them and when.
export const trajectoryChanges = pgTable(
  'trajectory_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...clientColumns(),
    trajectoryId: uuid('trajectory_id').notNull(),
    fromStartDate: dateOnly('from_start_date').notNull(),
    fromEndDate: dateOnly('from_end_date').notNull(),
    toStartDate: dateOnly('to_start_date').notNull(),
    toEndDate: dateOnly('to_end_date').notNull(),
    changedBy: uuid('changed_by').notNull(),
    changedByRole: authorRole('changed_by_role'),
    changedAt: time('changed_at').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'trajectory_changes_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'trajectory_changes_trajectory_fk',
      columns: [table.organisationId, table.clientAccountId, table.trajectoryId],
      foreignColumns: [trajectories.organisationId, trajectories.clientAccountId, trajectories.id],
    }),
    foreignKey({
      name: 'trajectory_changes_changed_by_fk',
      columns: [table.organisationId, table.changedBy, table.changedByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('trajectory_changes_client_role_value', sql`${table.clientRole} = 'client'`),
    check('trajectory_changes_changed_by_role_value', sql`${table.changedByRole} = 'practitioner'`),
    isolationPolicy('trajectory_changes_isolation', table.organisationId),
  ],
).enableRLS();

// A team member's "handled" mark on a client, up to the newest item time their screen showed. An
// undo is written once: a trigger refuses every update of an undone mark.
export const handledMarks = pgTable(
  'handled_marks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...clientColumns(),
    upTo: time('up_to').notNull(),
    markedBy: uuid('marked_by').notNull(),
    markedByRole: authorRole('marked_by_role'),
    markedAt: time('marked_at').notNull(),
    undoneBy: uuid('undone_by'),
    undoneByRole: authorRole('undone_by_role'),
    undoneAt: time('undone_at'),
  },
  (table) => [
    foreignKey({
      name: 'handled_marks_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'handled_marks_marked_by_fk',
      columns: [table.organisationId, table.markedBy, table.markedByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'handled_marks_undone_by_fk',
      columns: [table.organisationId, table.undoneBy, table.undoneByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('handled_marks_client_role_value', sql`${table.clientRole} = 'client'`),
    check('handled_marks_marked_by_role_value', sql`${table.markedByRole} = 'practitioner'`),
    check('handled_marks_undone_by_role_value', sql`${table.undoneByRole} = 'practitioner'`),
    check(
      'handled_marks_undo_complete',
      sql`(${table.undoneAt} is null) = (${table.undoneBy} is null)`,
    ),
    isolationPolicy('handled_marks_isolation', table.organisationId),
  ],
).enableRLS();

// A client's own inactivity days, in place of the practice's: one row per client, no days when
// cleared.
export const clientInactivityDays = pgTable(
  'client_inactivity_days',
  {
    ...clientColumns(),
    days: smallint('days'),
    setBy: uuid('set_by').notNull(),
    setByRole: authorRole('set_by_role'),
    setAt: time('set_at').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'client_inactivity_days_pk',
      columns: [table.organisationId, table.clientAccountId],
    }),
    foreignKey({
      name: 'client_inactivity_days_client_fk',
      columns: [table.organisationId, table.clientAccountId, table.clientRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    foreignKey({
      name: 'client_inactivity_days_set_by_fk',
      columns: [table.organisationId, table.setBy, table.setByRole],
      foreignColumns: [accounts.organisationId, accounts.id, accounts.role],
    }),
    check('client_inactivity_days_client_role_value', sql`${table.clientRole} = 'client'`),
    check('client_inactivity_days_set_by_role_value', sql`${table.setByRole} = 'practitioner'`),
    check('client_inactivity_days_days_range', sql`${table.days} between 1 and 90`),
    isolationPolicy('client_inactivity_days_isolation', table.organisationId),
  ],
).enableRLS();

// Holds no organisation's data: the schema checks' one named exception, without a policy.
export const signInAttempts = pgTable(
  'sign_in_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    addressHash: bytea('address_hash').notNull(),
    failedAt: time('failed_at').notNull(),
  },
  (table) => [
    check('sign_in_attempts_address_hash_length', isHash(table.addressHash)),
    index('sign_in_attempts_address_hash_failed_at_idx').on(table.addressHash, table.failedAt),
    index('sign_in_attempts_failed_at_idx').on(table.failedAt),
  ],
);
