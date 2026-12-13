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
  people: ['db', 'access', 'audit', 'http', 'accounts'],
  cli: ['db', 'accounts', 'mail'],
  'errors.ts': [],
  'config.ts': [],
  'log.ts': [],
  'clock.ts': [],
  'background.ts': ['log.ts'],
  'app.ts': ['db', 'access', 'http', 'audit', 'mail', 'accounts', 'people'],
  'server.ts': ['db', 'access', 'http', 'audit', 'mail', 'accounts', 'people', 'app.ts'],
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
export const mayNotReadTheDatabaseClock = ['db/', 'accounts/'];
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
];
export const mayMakeAScope = ['access/'];
// The values beside the scopes that carry a client's id into a data function, each a class that
// its own file alone may make; like a scope, nothing may cast to one.
export const guardedValueClasses = [{ name: 'LockedClient', file: 'accounts/accounts.data.ts' }];
// A client's row is locked by the team service alone, and named where the lock is written.
export const mayNameLockClient = ['accounts/accounts.data.ts', 'people/teams.service.ts'];
// The account functions that take a bare account id, the file under accounts that holds each, and
// the files outside accounts that may import it: the services that put a check in front of it.
export const bareIdAccountFunctions = [
  {
    name: 'deactivateAccount',
    file: 'accounts/sessions.service.ts',
    mayImport: ['people/practitioners.service.ts'],
  },
  {
    name: 'resetSecondStep',
    file: 'accounts/second-step.service.ts',
    mayImport: ['people/practitioners.service.ts'],
  },
  {
    name: 'withdraw',
    file: 'accounts/account-states.service.ts',
    mayImport: ['people/practitioners.service.ts'],
  },
  {
    name: 'reactivate',
    file: 'accounts/account-states.service.ts',
    mayImport: ['people/practitioners.service.ts'],
  },
  {
    name: 'issueNewInvitation',
    file: 'accounts/invitations.service.ts',
    mayImport: ['people/practitioners.service.ts', 'people/clients.service.ts'],
  },
  { name: 'changeState', file: 'accounts/accounts.data.ts', mayImport: [] },
  { name: 'reopenPractitioner', file: 'accounts/accounts.data.ts', mayImport: [] },
];
// The membership check is asked by authorise alone, and written in the file that holds it.
export const mayNameIsActiveMember = ['access/authorise.ts', 'access/membership.data.ts'];
// The owner checks are named where they are made, the route helper that puts them before an owner
// route's handler, and the re-confirmation route, which checks the owner itself.
export const mayNameOwnerChecks = ['access/', 'http/routes.ts', 'accounts/account.routes.ts'];
// An actor's owner mark is read by the owner checks alone: a route that read it itself would be an
// owner route without the owner methods, their fresh code and their mark in the registry.
export const mayReadTheOwnerMark = ['access/'];
// A library that can make a database pool, and where it may be imported as a value: a statement
// that begins `import type` is the one import that is not a value import.
export const databaseLibraries = [
  { library: 'pg', mayImportAsValue: ['db/'] },
  { library: 'drizzle-orm/node-postgres', mayImportAsValue: ['db/', 'cli/'] },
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
const isActiveMemberPattern = /\bisActiveMember\b/g;
// Every use of authorise but two: one of the three checks any module may call, taken directly
// after a dot, and authorise as a plain name in an import list. What is left is an owner check, or
// authorise copied, handed on or renamed, which would hide one. A path that ends in authorise.ts
// is no use of it.
const ownerCheckPattern = new RegExp(
  [
    String.raw`(?<![\w$/])authorise(?![\w$])`,
    String.raw`(?!\s*\.\s*(?:client|clientAsPractitioner|practitioner)(?![\w$]))`,
    String.raw`(?!(?<=\bimport\s*(?:type\s+)?\{[^{}]*authorise)\s*(?:,[^{}]*)?\}\s*from\b)`,
  ].join(''),
  'g',
);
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
    checkWords(file.text, ownerCheckPattern, path, mayNameOwnerChecks, 19, report);
    checkWords(file.text, ownerMarkPattern, path, mayReadTheOwnerMark, 20, report);
    checkWords(file.text, lockClientPattern, path, mayNameLockClient, 21, report);
    checkBareIdAccountFunctions(file.text, path, imports, report);
    checkDatabaseLibraries(file.text, path, imports, report);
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

/**
 * Rule 22: a file outside accounts imports an account function that takes a bare account id —
 * by its name, under another name, or with its whole file — where no check stands in front of it.
 */
function checkBareIdAccountFunctions(
  text: string,
  path: string,
  imports: readonly Import[],
  report: Report,
): void {
  if (path.startsWith('accounts/')) {
    return;
  }
  for (const { index, specifier, resolved } of imports) {
    const statement = text.slice(statementStart(text, index), index);
    const whole = wholeModulePattern.test(statement);
    const taken = bareIdAccountFunctions
      .filter(({ file, mayImport }) => landsOn(resolved, file) && !mayImport.includes(path))
      .filter(
        ({ name }) => whole || new RegExp(String.raw`(?<![\w$])${name}(?![\w$])`).test(statement),
      )
      .map(({ name }) => name);
    if (taken.length > 0) {
      report(
        22,
        index,
        `imports ${taken.join(', ')} of ${specifier}, which take a bare account id`,
      );
    }
  }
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
