import { posix } from 'node:path';

export type SourceFile = { readonly path: string; readonly text: string };

export type SourceViolation = {
  readonly rule: number;
  readonly path: string;
  readonly detail: string;
};

const sourceRoot = 'apps/api/src/';
const testSupportRoot = 'apps/api/test-support/';

// The parts of apps/api/src: a module is a directory, the files at the top are named by file name.
// Each part may import itself, the parts listed here, and the free files below.
const directions: Readonly<Record<string, readonly string[]>> = {
  db: [],
  access: ['db'],
  http: ['db', 'access', 'mail'],
  audit: ['db', 'access'],
  mail: [],
  accounts: ['db', 'access', 'mail', 'http'],
  // The client list asks overview for each client's row.
  people: ['db', 'access', 'audit', 'http', 'accounts', 'overview'],
  library: ['db', 'access', 'http', 'accounts'],
  // Rule 31 narrows what training takes of library to two names of one file.
  training: ['db', 'access', 'http', 'accounts', 'library'],
  // A provider of open items, training among them, never imports overview, which reads them.
  overview: ['db', 'access', 'http', 'accounts', 'training'],
  cli: ['db', 'accounts', 'mail'],
  'errors.ts': [],
  'config.ts': [],
  'log.ts': [],
  'clock.ts': [],
  'background.ts': ['log.ts'],
  'app.ts': [
    'db',
    'access',
    'http',
    'audit',
    'mail',
    'accounts',
    'people',
    'library',
    'training',
    'overview',
  ],
  'server.ts': [
    'db',
    'access',
    'http',
    'audit',
    'mail',
    'accounts',
    'people',
    'library',
    'training',
    'overview',
    'app.ts',
  ],
};

// Files that belong to no module: they import no part but what their own line names, and every
// other part may import them.
const freeFiles = ['errors.ts', 'config.ts', 'log.ts', 'clock.ts', 'background.ts'];

// Paths under apps/api/src; one ending in `/` stands for everything under that directory.
export const ownerPool = 'db/owner-pool.ts';
export const applicationPool = 'db/pool.ts';
export const organisationRefFile = 'db/organisation-ref.ts';
export const mayNameMintOrganisationRef = [
  'db/organisation-ref.ts',
  'db/identity.ts',
  'db/host-context.ts',
];
export const mayHoldOrganisationSetting = ['db/schema.ts', 'db/database.ts', 'db/migrations/'];
export const mayCastToAppPool = ['db/pool.ts'];
export const mayNotReadTheDatabaseClock = ['db/', 'accounts/', 'training/', 'overview/'];
export const actorFile = 'access/actor.ts';
export const mayNameMakeActor = ['access/actor.ts', 'http/session.ts'];
export const hostContextFile = 'db/host-context.ts';
export const mayNameOpenHostContext = ['db/host-context.ts', 'cli/'];
// The one way to a source for an organisation's id under a host context: the setup service gets
// one for the organisation it inserted. No command names it: a command holds no organisation's id.
export const mayNameHostOrganisationSource = ['db/host-context.ts', 'accounts/host.service.ts'];
// The host commands reach the database through the host service and the context and pool it runs
// on, and through nothing else; the migration command is the one file of cli that works on the
// database itself.
export const hostCommandsMayImportOfAccounts = ['accounts/host.service.ts'];
export const hostCommandsMayImportOfDb = ['db/host-context.ts', 'db/owner-pool.ts'];
export const cliFilesOnTheDatabaseItself = ['cli/migrate.ts'];
// An account is inserted by the invitation service and no other: that is where an owner is made.
export const mayNameInsertInvitedAccount = [
  'accounts/accounts.data.ts',
  'accounts/invitations.service.ts',
];
export const errorsFile = 'errors.ts';
export const passwordsFile = 'accounts/passwords.ts';
export const mayNameCheckWithinSlot = ['accounts/passwords.ts', 'accounts/sign-in.service.ts'];
// The hashing library and the slots are reached through passwords.ts and nothing else.
export const mayReachPasswordHashing = ['accounts/passwords.ts'];
// The classes of the scopes `authorise` gives, which a file of access alone may make.
export const scopeFile = 'access/authorise.ts';
export const scopeClasses = [
  'ClientScope',
  'ClientTeamScope',
  'PractitionerScope',
  'OwnerScope',
  'OwnerChangeScope',
  'ExerciseChangeScope',
  'ClientSelfScope',
];
export const mayMakeAScope = ['access/'];
// The values beside the scopes that carry a client's id into a data function, each a class that
// its own file alone may make; like a scope, nothing may cast to one.
export const guardedValueClasses = [
  { name: 'LockedClient', file: 'accounts/accounts.data.ts' },
  { name: 'NewClient', file: 'accounts/invitations.service.ts' },
];
// A client's row is locked by the team service alone, and named where the lock is written.
export const mayNameLockClient = ['accounts/accounts.data.ts', 'people/teams.service.ts'];
// The account functions that take a bare account id, the file under accounts that holds each, and
// the files outside accounts that may import it: the services that put a check in front of it.
const practitionersService = 'people/practitioners.service.ts';
const clientsService = 'people/clients.service.ts';
const noFile: readonly string[] = [];
export const bareIdAccountFunctions: readonly {
  readonly name: string;
  readonly file: string;
  readonly mayImport: readonly string[];
}[] = [
  {
    name: 'deactivateAccount',
    file: 'accounts/sessions.service.ts',
    mayImport: [practitionersService],
  },
  { name: 'resetSecondStep', file: 'accounts/second-step.service.ts', mayImport: noFile },
  {
    name: 'withdraw',
    file: 'accounts/account-states.service.ts',
    mayImport: [practitionersService],
  },
  {
    name: 'reactivate',
    file: 'accounts/account-states.service.ts',
    mayImport: [practitionersService],
  },
  {
    name: 'resetActiveSecondStep',
    file: 'accounts/account-states.service.ts',
    mayImport: [practitionersService],
  },
  {
    name: 'issueNewInvitation',
    file: 'accounts/invitations.service.ts',
    mayImport: [practitionersService, clientsService],
  },
  {
    name: 'inviteAccount',
    file: 'accounts/invitations.service.ts',
    mayImport: [practitionersService, clientsService],
  },
  { name: 'createInvitedAccount', file: 'accounts/invitations.service.ts', mayImport: noFile },
  { name: 'endOpenInvitations', file: 'accounts/invitations.data.ts', mayImport: noFile },
  { name: 'endOpenPasswordResets', file: 'accounts/password-resets.data.ts', mayImport: noFile },
  {
    name: 'endOpenSecondStepLinks',
    file: 'accounts/second-step-links.data.ts',
    mayImport: noFile,
  },
];
// The data file of accounts holds the writes that take a bare account id — a state, a password, an
// address, a second step — so it is closed to every file outside accounts but for these names: the
// reads and the lock that take a scope, the class the lock gives and its check, and their types.
export const accountsDataFile = 'accounts/accounts.data.ts';
export const mayImportOfAccountsData = [
  'listPractitioners',
  'listActivePractitioners',
  'clientSummaryFields',
  'practitionerNames',
  'lockClient',
  'LockedClient',
  'isLockedClient',
  'Practitioner',
  'ListedPractitioner',
  'ActivePractitioner',
];
// A client's team is written through the data file of team members, which the team service imports,
// and the clients service, for the first member of the client it has just created.
export const teamMembersDataFile = 'people/team-members.data.ts';
export const mayImportTeamMembersData = ['people/teams.service.ts', 'people/clients.service.ts'];
// The membership check is asked by authorise alone, and written in the file that holds it.
export const mayNameIsActiveMember = ['access/authorise.ts', 'access/membership.data.ts'];
// The owner checks are named where they are made, the route helper that puts them before an owner
// route's handler, and the re-confirmation route, which checks the owner itself.
export const mayNameOwnerChecks = ['access/', 'http/routes.ts', 'accounts/account.routes.ts'];
// The check that lets the owner change another's exercise is named where it is made and in
// library, which changes exercises; a file of library names no other owner check.
export const mayNameExerciseChange = ['access/', 'library/'];
// An actor's owner mark is read by the owner checks alone: a route that read it itself would be an
// owner route without the owner methods, their fresh code and their mark in the registry.
export const mayReadTheOwnerMark = ['access/'];
// The route files of the owner's pages, which register every route with the owner methods, so that
// none of their routes runs without the owner check, a change without its fresh code, or any of
// them without its owner mark in the registry. The methods a route set registers a route with are
// listed beside them.
export const ownerRouteFiles = [
  'people/practitioners.routes.ts',
  'people/team-overview.routes.ts',
  'overview/practice-settings.routes.ts',
];
export const ownerRouteMethods = ['ownerRead', 'ownerChange'];
export const routeSetMethods = [
  'public',
  'full',
  'secondStep',
  'setup',
  'anySession',
  'ownerRead',
  'ownerChange',
  'fullStream',
];
// An audit-log entry is appended by the owner's team change alone: the file that appends one is
// imported or passed on by the team service and no other file.
export const auditDataFile = 'audit/audit.data.ts';
export const mayImportAuditData = ['people/teams.service.ts'];
// The audit log's table is named — by its identifier in the schema or by its SQL name — by the
// file that appends to it, and where the table and its grants are made: the schema, the
// migrations, and the schema checks' expected description of the grants.
export const mayNameTheAuditLog = [
  'audit/audit.data.ts',
  'db/schema.ts',
  'db/migrations/',
  'db/schema-checks.expected.ts',
];
// A library that can make a database pool, and where it may be imported as a value: a statement
// that begins `import type` is the one import that is not a value import.
export const databaseLibraries = [
  { library: 'pg', mayImportAsValue: ['db/'] },
  { library: 'drizzle-orm/node-postgres', mayImportAsValue: ['db/', 'cli/'] },
];

// A module of Node that starts programs, and the files that may import it in any form, a type
// alone included: every program the server starts is started in one place.
export const programLibraries = [
  { library: 'child_process', mayImport: ['library/video-converter.ts'] },
];

// Within library, the one file that imports the file system module and reads an organisation's
// id, so that every path to a video is built there.
export const videoStoreFile = 'library/video-store.ts';

// All that library takes of accounts: the session read again before an upload is stored. The
// rest of accounts — the sessions' data file with its writes by a bare id among it — stays out of
// its reach.
export const libraryMayTakeOfAccounts = {
  file: 'accounts/sessions.service.ts',
  names: ['sessionStillUsable'],
} as const;

// All that training takes of library: a video link and an upload's state, for the exercises a
// client trains. The library's data files, its routes and its video files stay out of its reach.
export const trainingMayTakeOfLibrary = {
  file: 'library/videos.rules.ts',
  names: ['linkOf', 'stateOf'],
} as const;

// The schema's file, whose tables a file takes by their identifiers.
export const schemaFile = 'db/schema.ts';
// The library's table of exercises is used by the library and by the one reader of it in training,
// beside where the table and its grants are made: the schema, the migrations, and the schema
// checks' expected description of the grants. A file that names the word for another reason, such
// as a parameter, uses no table.
export const exercisesTable = 'exercises';
export const mayUseTheExercisesTable = [
  'library/',
  'training/exercise-reads.data.ts',
  'db/schema.ts',
  'db/migrations/',
  'db/schema-checks.expected.ts',
];

// The tables of a client's record, by the schema's identifier and the SQL name, which no file but a
// test deletes from; the grants give no DELETE on them either.
export const clientRecordTables = [
  { identifier: 'schemaVersions', sqlName: 'schema_versions' },
  { identifier: 'trainings', sqlName: 'trainings' },
  { identifier: 'trainingLines', sqlName: 'training_lines' },
  { identifier: 'trainingSets', sqlName: 'training_sets' },
  { identifier: 'trajectories', sqlName: 'trajectories' },
  { identifier: 'trajectoryChanges', sqlName: 'trajectory_changes' },
  { identifier: 'handledMarks', sqlName: 'handled_marks' },
] as const;
// The removals of a client's record a feature has built: the file that deletes, and the table, by
// its identifier, it may delete from. Each is the only exception to the rule above.
export const allowedClientRecordRemovals: readonly {
  readonly file: string;
  readonly table: (typeof clientRecordTables)[number]['identifier'];
}[] = [];

// The tables of a logged training, by the schema's identifier and the SQL name, which one file
// alone updates, so that every edit marks the training edited in the statement that checks it —
// beside where the tables and their grants are made, as for the table of exercises.
export const trainingTables = [
  { identifier: 'trainings', sqlName: 'trainings' },
  { identifier: 'trainingLines', sqlName: 'training_lines' },
  { identifier: 'trainingSets', sqlName: 'training_sets' },
] as const;
export const mayUpdateTheTrainingTables = [
  'training/trainings.data.ts',
  'db/schema.ts',
  'db/migrations/',
  'db/schema-checks.expected.ts',
];

// Tables, by the schema's identifier and the SQL name, which one file alone inserts into and
// updates, so that every write of them passes that file's checks — beside where the tables and
// their grants are made, as for the tables of a training.
export const onlyWriters: readonly {
  readonly tables: readonly Table[];
  readonly mayWrite: readonly string[];
}[] = [
  {
    tables: [
      { identifier: 'trajectories', sqlName: 'trajectories' },
      { identifier: 'trajectoryChanges', sqlName: 'trajectory_changes' },
    ],
    mayWrite: [
      'training/trajectories.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ],
  },
  {
    // The organisations hold the practice's settings, the inactivity days among them.
    tables: [{ identifier: 'organisations', sqlName: 'organisations' }],
    mayWrite: [
      'accounts/organisations.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ],
  },
  {
    tables: [{ identifier: 'clientInactivityDays', sqlName: 'client_inactivity_days' }],
    mayWrite: [
      'overview/inactivity-days.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ],
  },
  {
    tables: [{ identifier: 'handledMarks', sqlName: 'handled_marks' }],
    mayWrite: [
      'overview/handled-marks.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ],
  },
];

// An import by this name, followed by a path, names a file under apps/api.
export const apiPackageName = '@herstelcoach/api';

const moduleNamePatterns = [/\bfrom\s*(['"])([^'"\n]*)\1/g, /\bimport\s*(['"])([^'"\n]*)\1/g];
const wholeImportPattern =
  /\b(?:import|export)\s+(?:type\s+)?\*\s*(?:as\s+[\w$]+\s*)?from\s*(['"])([^'"\n]*)\1/g;
// A module a test loads while it runs, named by a string literal; read in test files only.
const dynamicImportPattern = /\b(?:import|importActual)\s*\(\s*(['"])([^'"\n]*)\1/g;
const unfollowablePattern = /\b(?:import|require)\s*\(/g;
const organisationRefPatterns = [/\bnew\s+OrganisationRef(?![\w$])/g, /\bOrganisationRef\s+as\b/g];
const mintPattern = /\bmintOrganisationRef\b/g;
const organisationSettingPattern = /set_config|app\.organisation_id/gi;
// A file named `<name>.routes.ts` or `<name>.service.ts`, its tests included.
const routesOrServicesPattern = /\.(?:routes|service)\./;
const appPoolCastPattern = /\bas\s+AppPool(?![\w$])/g;
const makeActorPattern = /\bmakeActor\b/g;
const actorCastPattern = /\bas\s+Actor(?![\w$])/g;
const openHostContextPattern = /\bopenHostContext\b/g;
const hostContextCastPattern = /\bas\s+HostContext(?![\w$])/g;
const hostOrganisationSourcePattern = /\bhostOrganisationSource\b/g;
const insertInvitedAccountPattern = /\binsertInvitedAccount\b/g;
const databaseLibraryPattern = /^(?:pg|drizzle-orm)(?:\/|$)/;
// Node's file system module, by either name, or one of its parts.
const fileSystemModulePattern = /^(?:node:)?fs(?:\/|$)/;
const organisationIdOfPattern = /(?<![\w$])organisationIdOf(?![\w$])/g;
// A statement written out, or the transaction of a context, in a host command.
const statementInCommandPattern = /\bsql`|\.query\(|\.tx\b/g;
const errorClassPattern = /\bexport\s+class\s+([A-Za-z_$][\w$]*)/g;
const checkWithinSlotPattern = /\bcheckWithinSlot\b/g;
const hashingLibraryPattern = /@node-rs\/argon2/g;
const passwordSlotsPattern = /\bpasswordSlots\b/g;
// One of `names`, a class, by its name or reached through a namespace.
const guardedClass = (names: readonly string[]): string =>
  String.raw`(?:[\w$]+\s*\.\s*)*(?:${names.join('|')})(?![\w$])`;
// One of the classes `names` made: constructed, extended, its prototype taken, or the class
// imported under another name, which would hide the rest.
const makingPattern = (names: readonly string[]): RegExp =>
  new RegExp(
    [
      String.raw`\bnew\s+${guardedClass(names)}`,
      String.raw`\bextends\s+${guardedClass(names)}`,
      String.raw`\bReflect\s*\.\s*construct\s*\(\s*${guardedClass(names)}`,
      String.raw`(?<![\w$])${guardedClass(names)}\s*\.\s*prototype\b`,
      String.raw`(?<![\w$.])(?:${names.join('|')})\s+as\b`,
    ].join('|'),
    'g',
  );
// A cast to one of the classes `names` in either form TypeScript has. With `as`: to the class, to
// a list of it, or to a generic type that wraps it (`as Promise<X>`, `as readonly X[]`). With angle
// brackets before a value (`<X>value`): the bracket follows no name, which is what tells it from
// the arguments of a generic type or call (`Promise<X>`, `first<X>(…)`).
const castPattern = (names: readonly string[]): RegExp =>
  new RegExp(
    [
      String.raw`\bas\s+(?:readonly\s+)?(?:[\w$.]+\s*<\s*(?:readonly\s+)?)*${guardedClass(names)}`,
      String.raw`(?<![\w$)\]>.])<\s*(?:readonly\s+)?${guardedClass(names)}\s*(?:\[\s*\]\s*)?>\s*[\w$({[]`,
    ].join('|'),
    'g',
  );
// Rule 16: the scopes, which the files of access alone may make, and each value beside them, which
// its own file alone may make; nothing may cast to any of them.
const guardedClasses = [
  { making: makingPattern(scopeClasses), cast: castPattern(scopeClasses), mayMake: mayMakeAScope },
  ...guardedValueClasses.map(({ name, file }) => ({
    making: makingPattern([name]),
    cast: castPattern([name]),
    mayMake: [file],
  })),
];
const lockClientPattern = /(?<![\w$])lockClient(?![\w$])/g;
// What an import or export statement takes all of its module with.
const wholeModulePattern = /\*/;
// A statement that passes on what it takes of its module: `export … from`.
const passedOnPattern = /^export(?![\w$])/;
// An import statement, up to its `from`, that takes names listed in braces and nothing beside them.
const namedImportOnlyPattern = /^import\s*(?:type\s+)?\{[^{}]*\}\s*$/;
const isActiveMemberPattern = /\bisActiveMember\b/g;
// The audit log's table: the schema's identifier or the SQL name, in any case, as SQL folds an
// unquoted name; a longer name, such as one of the table's constraints, is not the table.
const auditLogPattern = /(?<![\w$])(?:auditLog|audit_log)(?![\w$])/gi;
// Every use of authorise but two: one of `checks`, taken directly after a dot, and authorise as a
// plain name in an import list. What is left is an owner check, or authorise copied, handed on or
// renamed, which would hide one. A path that ends in authorise.ts is no use of it.
const authoriseBeyond = (checks: readonly string[]): RegExp =>
  new RegExp(
    [
      String.raw`(?<![\w$/])authorise(?![\w$])`,
      String.raw`(?!\s*\.\s*(?:${checks.join('|')})(?![\w$]))`,
      String.raw`(?!(?<=\bimport\s*(?:type\s+)?\{[^{}]*authorise)\s*(?:,[^{}]*)?\}\s*from\b)`,
    ].join(''),
    'g',
  );
// The four checks any module may call.
const openChecks = ['client', 'clientAsPractitioner', 'practitioner', 'clientSelf'];
const ownerCheckPattern = authoriseBeyond(openChecks);
const ownerCheckBesideExerciseChangePattern = authoriseBeyond([...openChecks, 'exerciseChange']);
// The exercise check by its name, in any form: the files that may name every other owner check
// still may not name this one.
const exerciseChangePattern = /(?<![\w$])exerciseChange(?![\w$])/g;
// The owner mark of an actor's account: read after a dot or an optional chain, by a quoted key, or
// taken out of an account that is itself a member of something. A row's own mark, such as
// `account.isOwner` on a variable or `{ isOwner } = found`, is no actor's.
const ownerMarkPattern = new RegExp(
  [
    String.raw`\.\s*account\s*\??\.\s*isOwner(?![\w$])`,
    String.raw`\.\s*account\s*(?:\?\.\s*)?\[\s*(['"\`])isOwner\1\s*\]`,
    String.raw`\{[^{}]*(?<![\w$])isOwner(?![\w$])[^{}]*\}\s*=[^;=\n]*\.\s*account(?![\w$])(?!\s*[.?[(])`,
  ].join('|'),
  'g',
);
// Rule 23: a registration of a route set that is not an owner method — called or taken after a dot
// or an optional chain (a block comment between them included), by a quoted key, or taken out by
// destructuring.
const otherRegistrations = routeSetMethods.filter((method) => !ownerRouteMethods.includes(method));
const otherRegistrationPattern = new RegExp(
  [
    String.raw`\.(?:\s|/\*[^]*?\*/)*(?:${otherRegistrations.join('|')})(?![\w$])`,
    String.raw`\[\s*(['"\`])(?:${otherRegistrations.join('|')})\1\s*\]`,
    String.raw`\{[^{}]*(?<![\w$])(?:${otherRegistrations.join('|')})(?![\w$])[^{}]*\}\s*=(?!=)`,
  ].join('|'),
  'g',
);
// Where an import or export statement may begin, and the one beginning that imports types alone:
// `import type`, unless `type` is the name of a default import.
const statementStartPattern = /(?<![\w$.])(?:import|export)(?![\w$])/g;
const typeOnlyStatementPattern = /^import\s+type(?![\w$])(?!\s*(?:,|from\s*['"]))/;
// SQL that reads the database's own clock. A `now(` after a dot is a call on an object, such as
// the injected clock or Date, unless the object is PostgreSQL's catalogue.
const databaseClockPattern = new RegExp(
  [
    String.raw`\bpg_catalog\s*\.\s*now\s*\(`,
    String.raw`(?<![\w$])(?<!\.\s*)now\s*\(`,
    String.raw`\b(?:current_timestamp|current_date|current_time|localtimestamp|localtime)\b`,
    String.raw`\b(?:clock_timestamp|statement_timestamp|transaction_timestamp|timeofday)\s*\(`,
    "'(?:now|today|tomorrow|yesterday)'",
  ].join('|'),
  'gi',
);

// An argument of an error may be a string literal with no escape, a template with no placeholder
// and no escape, or a bare name.
const allowedArgumentPatterns = [
  /^'[^'\\\n]*'$/,
  /^"[^"\\\n]*"$/,
  /^`[^`\\$]*(?:\$(?!\{)[^`\\$]*)*`$/,
  /^[A-Za-z_$][\w$]*$/,
];

type Import = { readonly index: number; readonly specifier: string; readonly resolved?: string };

/** The classes `apps/api/src/errors.ts` exports, read from its text among `files`. */
export function errorClassesIn(files: readonly SourceFile[]): string[] {
  const errors = files.find((file) => file.path === `${sourceRoot}${errorsFile}`);
  return errors ? [...errors.text.matchAll(errorClassPattern)].map((match) => match[1] ?? '') : [];
}

/** The violations of the source rules in `files`, each of which must be under `apps/api/src`. */
export function findSourceViolations(files: readonly SourceFile[]): SourceViolation[] {
  for (const file of files) {
    if (!file.path.startsWith(sourceRoot)) {
      throw new Error(`${file.path} is not under ${sourceRoot}; the source rules judge only that.`);
    }
  }
  const errorClasses = errorClassesIn(files);
  return files.flatMap((file) => violationsIn(file, errorClasses));
}

function violationsIn(file: SourceFile, errorClasses: readonly string[]): SourceViolation[] {
  const path = file.path.slice(sourceRoot.length);
  const isTest = path.endsWith('.test.ts');
  const found: SourceViolation[] = [];
  const report = (rule: number, index: number, detail: string): void => {
    found.push({ rule, path: file.path, detail: `line ${lineAt(file.text, index)}: ${detail}` });
  };
  const imports = importsIn(file, isTest);

  if (!isTest) {
    checkDirections(path, imports, report);
    checkOrganisationRef(file.text, path, report);
    checkWords(file.text, organisationSettingPattern, path, mayHoldOrganisationSetting, 5, report);
    checkWords(file.text, unfollowablePattern, path, [], 6, report);
    checkWords(file.text, appPoolCastPattern, path, mayCastToAppPool, 7, report);
    checkWords(file.text, makeActorPattern, path, mayNameMakeActor, 10, report);
    checkWords(file.text, actorCastPattern, path, [], 10, report);
    checkWords(file.text, openHostContextPattern, path, mayNameOpenHostContext, 11, report);
    checkWords(file.text, hostContextCastPattern, path, [], 11, report);
    checkWords(
      file.text,
      hostOrganisationSourcePattern,
      path,
      mayNameHostOrganisationSource,
      13,
      report,
    );
    checkWords(
      file.text,
      insertInvitedAccountPattern,
      path,
      mayNameInsertInvitedAccount,
      15,
      report,
    );
    checkHostCommand(file.text, path, imports, report);
    checkWords(file.text, checkWithinSlotPattern, path, mayNameCheckWithinSlot, 12, report);
    checkWords(file.text, hashingLibraryPattern, path, mayReachPasswordHashing, 12, report);
    checkWords(file.text, passwordSlotsPattern, path, mayReachPasswordHashing, 12, report);
    for (const { making, cast, mayMake } of guardedClasses) {
      checkWords(file.text, making, path, mayMake, 16, report);
      checkWords(file.text, cast, path, [], 16, report);
    }
    checkWords(file.text, isActiveMemberPattern, path, mayNameIsActiveMember, 17, report);
    checkOwnerChecks(file.text, path, report);
    checkWords(file.text, ownerMarkPattern, path, mayReadTheOwnerMark, 20, report);
    checkWords(file.text, lockClientPattern, path, mayNameLockClient, 21, report);
    checkBareIdAccountFunctions(file.text, path, imports, report);
    checkWhatIsTaken(file.text, path, imports, 'library', libraryMayTakeOfAccounts, 29, report);
    checkWhatIsTaken(file.text, path, imports, 'training', trainingMayTakeOfLibrary, 31, report);
    checkImportedOnlyBy(path, imports, teamMembersDataFile, mayImportTeamMembersData, 24, report);
    checkImportedOnlyBy(path, imports, auditDataFile, mayImportAuditData, 25, report);
    checkWords(file.text, auditLogPattern, path, mayNameTheAuditLog, 26, report);
    checkDatabaseLibraries(file.text, path, imports, report);
    checkVideoFiles(file.text, path, imports, report);
    checkProgramLibraries(path, imports, report);
    checkClientRecordRemovals(file, report);
    checkTableTaken(file.text, path, imports, exercisesTable, mayUseTheExercisesTable, 32, report);
    checkTrainingTableUpdates(file.text, path, imports, report);
    checkOnlyWriters(file.text, path, imports, report);
    if (isUnder(path, ownerRouteFiles)) {
      checkWords(file.text, otherRegistrationPattern, path, [], 23, report);
    }
    if (isUnder(path, mayNotReadTheDatabaseClock)) {
      for (const match of file.text.matchAll(databaseClockPattern)) {
        report(9, match.index, `holds "${match[0]}"`);
      }
    }
  }

  for (const { index, resolved } of imports) {
    if (landsOn(resolved, ownerPool) && !path.startsWith('cli/')) {
      report(2, index, 'imports the owner pool outside cli');
    }
    if (landsOn(resolved, applicationPool) && routesOrServicesPattern.test(path)) {
      report(3, index, 'a routes or services file imports the application pool');
    }
  }
  checkErrorArguments(file.text, errorClasses, report);

  return found;
}

type Report = (rule: number, index: number, detail: string) => void;

function checkDirections(path: string, imports: readonly Import[], report: Report): void {
  const from = partOf(path);
  const allowed = directions[from];
  if (allowed === undefined) {
    report(1, 0, `${from} is a part of apps/api/src that the table does not name`);
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    if (resolved === undefined) {
      continue;
    }
    if (`${resolved}/`.startsWith(testSupportRoot)) {
      report(1, index, `imports ${specifier}, test support, which only a test file may import`);
      continue;
    }
    if (!resolved.startsWith(sourceRoot)) {
      continue;
    }
    const to = partOf(resolved.slice(sourceRoot.length));
    const free = freeFiles.includes(to) && !freeFiles.includes(from);
    if (to !== from && !free && !allowed.includes(to)) {
      report(1, index, `imports ${to}, which ${from} may not import`);
    }
  }
}

/** Rule 14: what a host command — a file of cli that is not the migration command — may reach. */
function checkHostCommand(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  if (!path.startsWith('cli/') || cliFilesOnTheDatabaseItself.includes(path)) {
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    if (resolved === undefined) {
      if (databaseLibraryPattern.test(specifier)) {
        report(14, index, `a host command imports ${specifier}, a database library`);
      }
      continue;
    }
    if (!resolved.startsWith(sourceRoot)) {
      continue;
    }
    const to = partOf(resolved.slice(sourceRoot.length));
    const allowed =
      to === 'accounts'
        ? hostCommandsMayImportOfAccounts
        : to === 'db'
          ? hostCommandsMayImportOfDb
          : undefined;
    if (allowed !== undefined && !allowed.some((file) => landsOn(resolved, file))) {
      report(14, index, `a host command imports ${specifier}, past the host service`);
    }
  }
  for (const match of text.matchAll(statementInCommandPattern)) {
    report(14, match.index, `a host command holds "${match[0]}"`);
  }
}

/**
 * Rule 19: the owner checks, named only where `mayNameOwnerChecks` lets them be, and the exercise
 * check only where `mayNameExerciseChange` does; a file of library may name that one and no other.
 */
function checkOwnerChecks(text: string, path: string, report: Report): void {
  // A file that may name the exercise check is judged by the pattern that lets that one through;
  // `access/` is among them, and `mayNameOwnerChecks` admits every check there anyway.
  const mayNameExerciseCheck = isUnder(path, mayNameExerciseChange);
  const pattern = mayNameExerciseCheck ? ownerCheckBesideExerciseChangePattern : ownerCheckPattern;
  checkWords(text, pattern, path, mayNameOwnerChecks, 19, report);
  if (isUnder(path, mayNameOwnerChecks)) {
    checkWords(text, exerciseChangePattern, path, mayNameExerciseChange, 19, report);
  }
}

/** Rule 18: a library that can make a pool, imported as a value where no pool may be made. */
function checkDatabaseLibraries(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  for (const { index, specifier, resolved } of imports) {
    const entry = databaseLibraries.find(
      ({ library }) => specifier === library || specifier.startsWith(`${library}/`),
    );
    if (
      resolved !== undefined ||
      entry === undefined ||
      isUnder(path, entry.mayImportAsValue) ||
      typeOnlyStatementPattern.test(text.slice(statementStart(text, index)))
    ) {
      continue;
    }
    report(18, index, `imports ${specifier} as a value, where no pool may be made`);
  }
}

/** Rule 28: a module that starts programs, by either of its names, imported outside its files. */
function checkProgramLibraries(path: string, imports: readonly Import[], report: Report): void {
  for (const { index, specifier, resolved } of imports) {
    const entry = programLibraries.find(
      ({ library }) => specifier === library || specifier === `node:${library}`,
    );
    if (resolved === undefined && entry !== undefined && !isUnder(path, entry.mayImport)) {
      report(28, index, `imports ${specifier}, which only ${entry.mayImport.join(', ')} imports`);
    }
  }
}

/**
 * Rule 27: within library, the file system module — imported in any form — and `organisationIdOf`
 * — by its name, which also catches it imported, renamed or handed on — belong to the video store.
 */
function checkVideoFiles(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  if (!path.startsWith('library/') || path === videoStoreFile) {
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    if (resolved === undefined && fileSystemModulePattern.test(specifier)) {
      report(
        27,
        index,
        `imports ${specifier}, which within library only ${videoStoreFile} imports`,
      );
    }
  }
  for (const match of text.matchAll(organisationIdOfPattern)) {
    report(27, match.index, `holds "${match[0]}"`);
  }
}

/**
 * Rule 22: what takes a bare account id is reached only where a check stands in front of it. A
 * file outside accounts imports a named account function only if the table lets it, and of the
 * data file of accounts only the names on its list — by a name, under another name, or with the
 * whole file. A file of accounts may import all of it, and passes none of it on: a re-export
 * would hand it to every file that may import accounts, under whatever name.
 */
function checkBareIdAccountFunctions(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  const inAccounts = path.startsWith('accounts/');
  for (const { index, specifier, resolved } of imports) {
    const statement = text.slice(statementStart(text, index), index);
    if (inAccounts && !passedOnPattern.test(statement)) {
      continue;
    }
    const whole = wholeModulePattern.test(statement);
    const names = namesTakenIn(statement);
    const taken = bareIdAccountFunctions
      .filter(({ file }) => landsOn(resolved, file))
      .filter(({ mayImport }) => inAccounts || !mayImport.includes(path))
      .filter(({ name }) => whole || names.includes(name))
      .map(({ name }) => name);
    if (landsOn(resolved, accountsDataFile)) {
      taken.push(
        ...(whole
          ? ['all of it']
          : names.filter((name) => !mayImportOfAccountsData.includes(name))),
      );
    }
    if (taken.length > 0) {
      report(
        22,
        index,
        `takes ${taken.join(', ')} of ${specifier}, past the check on a bare account id`,
      );
    }
  }
}

/**
 * Rules 29 and 31: what a file of the module `taker` takes of the module that holds
 * `allowance.file` — the names on `allowance`, of that file, by an import that lists them in braces
 * and nothing beside them. A whole file, a default or bare import, another name or another file of
 * that module is reported, and so is passing any of it on, which would hand it to every file that
 * may import `taker`. Rule 29 is library taking of accounts, rule 31 training taking of library.
 */
function checkWhatIsTaken(
  text: string,
  path: string,
  imports: readonly Import[],
  taker: string,
  allowance: { readonly file: string; readonly names: readonly string[] },
  rule: number,
  report: Report,
): void {
  if (!path.startsWith(`${taker}/`)) {
    return;
  }
  const { file, names: allowed } = allowance;
  const takenOf = `${sourceRoot}${partOf(file)}/`;
  for (const { index, specifier, resolved } of imports) {
    if (resolved === undefined || !resolved.startsWith(takenOf)) {
      continue;
    }
    const statement = text.slice(statementStart(text, index), index);
    const names = namesTakenIn(statement);
    const takesListedNames =
      landsOn(resolved, file) &&
      namedImportOnlyPattern.test(statement) &&
      names.length > 0 &&
      names.every((name) => allowed.includes(name));
    if (!takesListedNames) {
      report(rule, index, `takes of ${specifier} more than ${allowed.join(', ')} of ${file}`);
    }
  }
}

/**
 * Rule 32: the schema's table `table`, used by a file not on `mayUse` — named in the list of an
 * import or a re-export of the schema, under another name or as a type included, or reached through
 * the schema taken whole (`import * as schema`), after a dot or by a quoted key. The word alone, such
 * as a parameter of that name, is no use of the table.
 */
function checkTableTaken(
  text: string,
  path: string,
  imports: readonly Import[],
  table: string,
  mayUse: readonly string[],
  rule: number,
  report: Report,
): void {
  if (isUnder(path, mayUse)) {
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    if (!landsOn(resolved, schemaFile)) {
      continue;
    }
    const statement = text.slice(statementStart(text, index), index);
    if (namesTakenIn(statement).includes(table)) {
      report(rule, index, `takes ${table} of ${specifier}, a table this file may not use`);
    }
    const namespace = /\*\s*as\s+([\w$]+)/.exec(statement)?.[1]?.replaceAll('$', '\\$');
    if (namespace === undefined) {
      continue;
    }
    const reached = new RegExp(
      [
        String.raw`(?<![\w$.])${namespace}\s*\??\.\s*${table}(?![\w$])`,
        String.raw`(?<![\w$.])${namespace}\s*(?:\?\.)?\[\s*(['"\`])${table}\1\s*\]`,
      ].join('|'),
      'g',
    );
    for (const match of text.matchAll(reached)) {
      report(rule, match.index, `reaches ${table} of ${specifier}, a table this file may not use`);
    }
  }
}

function checkClientRecordRemovals(file: SourceFile, report: Report): void {
  for (const { index, detail } of clientRecordRemovalsIn(file)) {
    report(30, index, detail);
  }
}

// What may stand between the words that rules 30 and 33 look for. A block comment stops at its
// first `*/`, so a run of comments is read one way only.
const blockComment = String.raw`/\*(?:(?!\*/)[^])*\*/`;
const gap = String.raw`(?:\s|${blockComment}|//[^\n]*\n)*`;
const sqlGap = String.raw`(?:\s|${blockComment}|--[^\n]*\n)+`;

/**
 * Rule 30: what removes rows of a client's record in a file that is not a test, unless `allowed`
 * lists that very file (never a folder) for that table — the query builder's `.delete(` of the
 * table, by its identifier, reached through a namespace or a quoted key; in SQL text, `delete from`,
 * `truncate`, `drop table` or `merge into` naming the table or placing its identifier in a template,
 * with comments allowed between the words; and an import or re-export that renames the table, which
 * would hide it from the rest of this rule. Comments and strings are read like code, so a comment
 * quoting such a statement is reported too.
 */
export function clientRecordRemovalsIn(
  file: SourceFile,
  allowed: typeof allowedClientRecordRemovals = allowedClientRecordRemovals,
): { index: number; detail: string }[] {
  const { text } = file;
  const path = file.path.slice(sourceRoot.length);
  const guarded = clientRecordTables.filter(
    ({ identifier }) => !allowed.some((entry) => entry.file === path && entry.table === identifier),
  );
  if (guarded.length === 0) {
    return [];
  }
  const identifiers = guarded.map(({ identifier }) => identifier).join('|');
  const sqlNames = guarded.map(({ sqlName }) => sqlName).join('|');
  const found: { index: number; detail: string }[] = [];

  const renamePattern = new RegExp(String.raw`(?<![\w$])(?:${identifiers})\s+as\s+[\w$]+`, 'g');
  for (const { index } of importsIn(file, false)) {
    const start = statementStart(text, index);
    const list = /\{([^{}]*)\}/.exec(text.slice(start, index));
    for (const match of list?.[1]?.matchAll(renamePattern) ?? []) {
      found.push({
        index: start + (list?.index ?? 0) + 1 + match.index,
        detail: `renames a table of a client's record: "${match[0]}"`,
      });
    }
  }

  const builderPattern = new RegExp(
    [
      String.raw`(?:\.${gap}delete|\[\s*(['"\`])delete\1\s*\])${gap}\(${gap}`,
      String.raw`(?:(?:[\w$]+\s*\.\s*)*(?:${identifiers})`,
      String.raw`|[\w$]+\s*(?:\.\s*)?\[\s*(['"\`])(?:${identifiers})\2\s*\])(?![\w$])`,
    ].join(''),
    'g',
  );
  const sqlPattern = new RegExp(
    [
      String.raw`\b(?:delete${sqlGap}from|truncate(?:${sqlGap}table)?`,
      `|drop${sqlGap}table(?:${sqlGap}if${sqlGap}exists)?|merge${sqlGap}into)`,
      String.raw`${sqlGap}(?:only${sqlGap})?(?:[\w$."]+\s*,\s*)*`,
      String.raw`(?:(?:"?[\w$]+"?\s*\.\s*)?"?(?:${sqlNames})"?`,
      String.raw`|\$\{\s*(?:[\w$]+\s*\.\s*)*(?:${identifiers})\s*\})(?![\w$])`,
    ].join(''),
    'gi',
  );
  for (const pattern of [builderPattern, sqlPattern]) {
    for (const match of text.matchAll(pattern)) {
      found.push({ index: match.index, detail: `deletes from a client record: "${match[0]}"` });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/**
 * Rule 33: what updates a table of a logged training in a file not on `mayUpdateTheTrainingTables`
 * — the query builder's `.update(` of the table, by its identifier, under the name an import of the
 * schema gives it, reached through a namespace or by a quoted key, or its `.insert(` with
 * `.onConflictDoUpdate` later in the same statement; in SQL text, `update` naming the table or
 * placing it in a template, or `insert into` it with `do update` later in the same statement, with
 * comments allowed between the words. Comments and strings are read like code, as rule 30 reads
 * them.
 */
type Table = { readonly identifier: string; readonly sqlName: string };

/**
 * The ways a file names one of `tables` when it writes it: `call(method)`, the query builder's
 * `.method(` or `['method'](` with the table by a name the file gives it — its identifier, or the
 * name an import of the schema renames it to — after a dot, or by a quoted key; and
 * `statement(words)`, SQL text of `words` naming the table, with its schema or quoted, or placing
 * it in a template, with comments allowed between the words.
 */
function tableWritePatterns(
  text: string,
  imports: readonly Import[],
  tables: readonly Table[],
): { call: (method: string) => string; statement: (words: string) => string } {
  const identifiers = tables.map(({ identifier }) => identifier).join('|');
  const aliases = imports
    .filter(({ resolved }) => landsOn(resolved, schemaFile))
    .flatMap(({ index }) => aliasesIn(text.slice(statementStart(text, index), index), tables))
    .map((alias) => alias.replaceAll('$', '\\$'));
  const names = [identifiers, ...aliases].join('|');
  const sqlNames = tables.map(({ sqlName }) => sqlName).join('|');
  return {
    call: (method) =>
      [
        String.raw`(?:\.${gap}${method}|\[\s*(['"\`])${method}\1\s*\])${gap}\(${gap}`,
        String.raw`(?:(?:[\w$]+\s*\.\s*)*(?:${names})`,
        String.raw`|[\w$]+\s*(?:\.\s*)?\[\s*(['"\`])(?:${identifiers})\2\s*\])(?![\w$])`,
      ].join(''),
    statement: (words) =>
      [
        String.raw`\b${words}${sqlGap}(?:only${sqlGap})?`,
        String.raw`(?:(?:"?[\w$]+"?\s*\.\s*)?"?(?:${sqlNames})"?`,
        String.raw`|\$\{\s*(?:[\w$]+\s*\.\s*)*(?:${names})\s*\})(?![\w$])`,
      ].join(''),
  };
}

/** Reports, under `rule`, each match of `patterns` in `text`, in the order they stand. */
function reportMatches(
  text: string,
  patterns: readonly (readonly [RegExp, string])[],
  rule: number,
  report: Report,
): void {
  const found = patterns.flatMap(([pattern, what]) =>
    [...text.matchAll(pattern)].map((match) => ({
      index: match.index,
      detail: `${what}: "${match[0]}"`,
    })),
  );
  for (const { index, detail } of found.sort((a, b) => a.index - b.index)) {
    report(rule, index, detail);
  }
}

function checkTrainingTableUpdates(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  if (isUnder(path, mayUpdateTheTrainingTables)) {
    return;
  }
  const { call: builderCall, statement: sqlStatement } = tableWritePatterns(
    text,
    imports,
    trainingTables,
  );
  const patterns: readonly (readonly [RegExp, string])[] = [
    [new RegExp(builderCall('update'), 'g'), 'updates a table of a training'],
    [
      new RegExp(
        String.raw`${builderCall('insert')}(?=[^;]*?\.${gap}onConflictDoUpdate(?![\w$]))`,
        'g',
      ),
      'updates a table of a training on a conflict',
    ],
    [new RegExp(sqlStatement('update'), 'gi'), 'updates a table of a training'],
    [
      new RegExp(
        String.raw`${sqlStatement(`insert${sqlGap}into`)}(?=[^;]*?\bdo${sqlGap}update\b)`,
        'gi',
      ),
      'updates a table of a training on a conflict',
    ],
  ];
  reportMatches(text, patterns, 33, report);
}

/**
 * Rule 34: what writes a table of `onlyWriters` in a file not on that entry's `mayWrite` — the
 * query builder's `.insert(` or `.update(` of the table, by its identifier, under the name an
 * import of the schema gives it, reached through a namespace or by a quoted key; in SQL text,
 * `insert into` or `update` naming the table or placing it in a template, with comments allowed
 * between the words. Comments and strings are read like code, as rules 30 and 33 read them.
 */
function checkOnlyWriters(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  for (const { tables, mayWrite } of onlyWriters) {
    if (isUnder(path, mayWrite)) {
      continue;
    }
    const { call, statement } = tableWritePatterns(text, imports, tables);
    const what = `writes a table that only ${mayWrite[0]} writes`;
    reportMatches(
      text,
      [
        [new RegExp(call('insert'), 'g'), what],
        [new RegExp(call('update'), 'g'), what],
        [new RegExp(statement(`insert${sqlGap}into`), 'gi'), what],
        [new RegExp(statement('update'), 'gi'), what],
      ],
      34,
      report,
    );
  }
}

/** The names `statement`, an import or re-export of the schema, gives the tables `tables`. */
function aliasesIn(statement: string, tables: readonly Table[]): string[] {
  const renamed: readonly string[] = tables.map(({ identifier }) => identifier);
  const list = /\{([^{}]*)\}/.exec(statement)?.[1] ?? '';
  return list.split(',').flatMap((taken) => {
    const [, name = '', alias] = /^\s*(?:type\s+)?([\w$]+)\s+as\s+([\w$]+)\s*$/.exec(taken) ?? [];
    return alias !== undefined && renamed.includes(name) ? [alias] : [];
  });
}

/**
 * Rule 24: the file `target`, imported or passed on — by a name, as a type or whole — by a file
 * that is not one of `mayImport`.
 */
function checkImportedOnlyBy(
  path: string,
  imports: readonly Import[],
  target: string,
  mayImport: readonly string[],
  rule: number,
  report: Report,
): void {
  if (isUnder(path, mayImport)) {
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    if (landsOn(resolved, target)) {
      report(rule, index, `imports ${specifier}, which only ${mayImport.join(' and ')} import`);
    }
  }
}

/** The names an import or export statement takes of its module, as the module exports them. */
function namesTakenIn(statement: string): string[] {
  const list = /\{([^{}]*)\}/.exec(statement)?.[1] ?? '';
  return list
    .split(',')
    .map((taken) => /^\s*(?:type\s+(?!as\s|\s*$))?([\w$]+)/.exec(taken)?.[1] ?? '')
    .filter((name) => name !== '');
}

/** Where the import or export statement that holds `index` begins: its last keyword before it. */
function statementStart(text: string, index: number): number {
  let start = index;
  for (const match of text.matchAll(statementStartPattern)) {
    if (match.index > index) {
      break;
    }
    start = match.index;
  }
  return start;
}

function checkOrganisationRef(text: string, path: string, report: Report): void {
  checkWords(text, mintPattern, path, mayNameMintOrganisationRef, 4, report);
  for (const pattern of organisationRefPatterns) {
    checkWords(text, pattern, path, [organisationRefFile], 4, report);
  }
  for (const match of text.matchAll(wholeImportPattern)) {
    if (landsOn(resolve(path, match[2] ?? ''), organisationRefFile)) {
      report(4, match.index, `takes ${organisationRefFile} as a whole: ${match[0]}`);
    }
  }
}

/** Whether `path` is one of `paths`, or under one of them that ends in `/`. */
function isUnder(path: string, paths: readonly string[]): boolean {
  return paths.some((listed) => (listed.endsWith('/') ? path.startsWith(listed) : path === listed));
}

/** Reports each match of `pattern` in a file that is not on `allowedPaths`. */
function checkWords(
  text: string,
  pattern: RegExp,
  path: string,
  allowedPaths: readonly string[],
  rule: number,
  report: Report,
): void {
  if (isUnder(path, allowedPaths)) {
    return;
  }
  for (const match of text.matchAll(pattern)) {
    report(rule, match.index, `holds "${match[0]}"`);
  }
}

function checkErrorArguments(text: string, errorClasses: readonly string[], report: Report): void {
  if (errorClasses.length === 0) {
    return;
  }
  const names = errorClasses.map((name) => name.replaceAll('$', '\\$')).join('|');
  // One `name.` may stand before the class, for a class reached through `import * as name`.
  const pattern = new RegExp(
    String.raw`\bnew\s+(?:[A-Za-z_$][\w$]*\.)?(${names})(?![\w$])\s*\(`,
    'g',
  );
  for (const match of text.matchAll(pattern)) {
    const args = argumentsAt(text, match.index + match[0].length - 1);
    if (args === undefined) {
      report(8, match.index, `the arguments of ${match[1]} do not close`);
      continue;
    }
    for (const arg of args) {
      if (!allowedArgumentPatterns.some((allowed) => allowed.test(arg))) {
        report(8, match.index, `${match[1]} is given ${arg}, not a string literal or a bare name`);
      }
    }
  }
}

/**
 * The arguments, trimmed, of the call whose `(` is at `open`; a comma after the last argument
 * makes no argument. Undefined when the list does not close.
 */
function argumentsAt(text: string, open: number): string[] | undefined {
  const args: string[] = [];
  let start = open + 1;
  let depth = 0;
  let index = open + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === "'" || char === '"') {
      index = endOfString(text, index);
      continue;
    }
    if (char === '`') {
      index = endOfTemplate(text, index);
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
    } else if (char === ')' || char === ']' || char === '}') {
      if (depth === 0) {
        args.push(text.slice(start, index).trim());
        if (args.at(-1) === '') {
          args.pop();
        }
        return args;
      }
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      args.push(text.slice(start, index).trim());
      start = index + 1;
    }
    index += 1;
  }
  return undefined;
}

/** The index after the string literal that starts at `start`, or after the line it leaves open. */
function endOfString(text: string, start: number): number {
  const quote = text[start];
  let index = start + 1;
  while (index < text.length && text[index] !== '\n') {
    if (text[index] === '\\') {
      index += 2;
      continue;
    }
    if (text[index] === quote) {
      return index + 1;
    }
    index += 1;
  }
  return index;
}

/** The index after the template that starts at `start`, placeholders included. */
function endOfTemplate(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char === '`') {
      return index + 1;
    }
    if (char === '$' && text[index + 1] === '{') {
      index = endOfPlaceholder(text, index + 1);
      continue;
    }
    index += 1;
  }
  return index;
}

/** The index after the `}` that closes the `{` at `open`. */
function endOfPlaceholder(text: string, open: number): number {
  let depth = 0;
  let index = open;
  while (index < text.length) {
    const char = text[index];
    if (char === "'" || char === '"') {
      index = endOfString(text, index);
      continue;
    }
    if (char === '`') {
      index = endOfTemplate(text, index);
      continue;
    }
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return index;
}

/**
 * Every module a file names, with the repository path a relative one or one under the api package
 * lands on; in a test file also each module it loads while it runs.
 */
function importsIn(file: SourceFile, isTest: boolean): Import[] {
  const path = file.path.slice(sourceRoot.length);
  const patterns = isTest ? [...moduleNamePatterns, dynamicImportPattern] : moduleNamePatterns;
  return patterns.flatMap((pattern) =>
    [...file.text.matchAll(pattern)].map((match) => {
      const specifier = match[2] ?? '';
      return { index: match.index, specifier, resolved: resolve(path, specifier) };
    }),
  );
}

/** The repository path `specifier` lands on from the file at `path` under the root, if any. */
function resolve(path: string, specifier: string): string | undefined {
  if (specifier.startsWith(`${apiPackageName}/`)) {
    return posix.join('apps/api', specifier.slice(apiPackageName.length + 1));
  }
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return undefined;
  }
  return posix.join(posix.dirname(`${sourceRoot}${path}`), specifier);
}

/** Whether `resolved` names the file at `path` under the root, with or without an extension. */
function landsOn(resolved: string | undefined, path: string): boolean {
  const withoutExtension = (name: string): string => name.replace(/\.[cm]?[jt]sx?$/, '');
  return (
    resolved !== undefined &&
    withoutExtension(resolved) === withoutExtension(`${sourceRoot}${path}`)
  );
}

/** The part of apps/api/src a path under it belongs to: its directory, or its own name at the top. */
function partOf(path: string): string {
  const slash = path.indexOf('/');
  return slash === -1 ? path : path.slice(0, slash);
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}
