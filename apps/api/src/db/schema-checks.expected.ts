/** A privilege on a table, or on one of its columns. */
export type TablePrivilege =
  | 'SELECT'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'TRUNCATE'
  | 'REFERENCES'
  | 'TRIGGER';

export type ExpectedFunction = {
  /** The name with its argument types as PostgreSQL prints them, such as `find_account(text)`. */
  signature: string;
  securityDefiner: boolean;
  /** The roles besides the function's owner that may execute it; `PUBLIC` is everyone. */
  executableBy: readonly string[];
};

/** What the schema checks expect of the `public` schema, beyond the rules every table keeps. */
export type ExpectedSchema = {
  /** Tables that hold no organisation's data, and so carry no isolation policy. */
  exceptions: readonly string[];
  /** The application role's privileges on whole tables, by table. */
  tableGrants: Readonly<Record<string, readonly TablePrivilege[]>>;
  /** The application role's privileges on single columns, by table and then by column. */
  columnGrants: Readonly<Record<string, Readonly<Record<string, readonly TablePrivilege[]>>>>;
  /** Every function in `public`. */
  functions: readonly ExpectedFunction[];
};

const updatable = (...columns: string[]): Record<string, readonly TablePrivilege[]> =>
  Object.fromEntries(columns.map((column) => [column, ['UPDATE']]));

export const expectedSchema: ExpectedSchema = {
  exceptions: ['sign_in_attempts'],
  tableGrants: {
    organisations: ['SELECT'],
    accounts: ['SELECT', 'INSERT'],
    invitations: ['SELECT', 'INSERT'],
    password_resets: ['SELECT', 'INSERT'],
    second_step_links: ['SELECT', 'INSERT'],
    sessions: ['SELECT', 'INSERT'],
    recovery_codes: ['SELECT', 'INSERT', 'DELETE'],
    sign_in_attempts: ['SELECT', 'INSERT', 'DELETE'],
    team_memberships: ['SELECT', 'INSERT'],
    audit_log: ['SELECT', 'INSERT'],
    exercises: ['SELECT', 'INSERT'],
    exercise_favourites: ['SELECT', 'INSERT', 'DELETE'],
    schema_versions: ['SELECT', 'INSERT'],
    trainings: ['SELECT', 'INSERT'],
    training_lines: ['SELECT', 'INSERT'],
    training_sets: ['SELECT', 'INSERT'],
    client_updates_seen: ['SELECT', 'INSERT'],
    trajectories: ['SELECT', 'INSERT'],
    trajectory_changes: ['SELECT', 'INSERT'],
    handled_marks: ['SELECT', 'INSERT'],
    client_inactivity_days: ['SELECT', 'INSERT'],
  },
  columnGrants: {
    organisations: updatable('inactivity_days'),
    accounts: updatable(
      'email',
      'name',
      'role_label',
      'language',
      'state',
      'password_hash',
      'second_step_secret',
      'second_step_key_id',
      'second_step_confirmed_at',
      'second_step_last_counter',
    ),
    invitations: updatable('used_at', 'ended_at'),
    password_resets: updatable('used_at', 'ended_at'),
    second_step_links: updatable('used_at', 'ended_at'),
    sessions: updatable('ended_at', 'second_step_at', 'failed_checks'),
    recovery_codes: updatable('used_at'),
    team_memberships: updatable('ended_at', 'ended_by'),
    exercises: updatable(
      'name',
      'measure',
      'instructions',
      'archived_at',
      'video_site',
      'video_ref',
      'video_key',
      'video_id',
      'video_state',
      'video_uploaded_at',
    ),
    trainings: updatable('note', 'edited_at'),
    training_lines: updatable('effort', 'pain'),
    training_sets: updatable('amount', 'weight_kg', 'done', 'as_prescribed'),
    client_updates_seen: updatable('seen_at'),
    trajectories: updatable('slot', 'start_date', 'end_date', 'ended_by', 'ended_at'),
    handled_marks: updatable('undone_by', 'undone_at'),
    client_inactivity_days: updatable('days', 'set_by', 'set_at'),
  },
  functions: [
    // The functions of the triggers that refuse any update of an ended membership, of an ended
    // trajectory and of an undone handled mark. A trigger runs its function without asking
    // whether the role that fires it may execute it.
    ...[
      'team_membership_end_is_final()',
      'trajectory_end_is_final()',
      'handled_mark_undo_is_final()',
    ].map((signature) => ({ signature, securityDefiner: false, executableBy: [] })),
    ...[
      'account_by_email(text)',
      'session_by_token_hash(bytea)',
      'invitation_by_token_hash(bytea)',
      'password_reset_by_token_hash(bytea)',
      'second_step_link_by_token_hash(bytea)',
    ].map((signature) => ({
      signature,
      securityDefiner: true,
      executableBy: ['herstelcoach_app'],
    })),
  ],
};
