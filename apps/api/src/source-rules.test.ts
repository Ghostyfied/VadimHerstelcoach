import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  accountsDataFile,
  actorFile,
  allowedClientRecordRemovals,
  apiPackageName,
  applicationPool,
  auditDataFile,
  bareIdAccountFunctions,
  clientRecordRemovalsIn,
  clientRecordTables,
  cliFilesOnTheDatabaseItself,
  databaseLibraries,
  errorClassesIn,
  errorsFile,
  exercisesTable,
  findSourceViolations,
  guardedValueClasses,
  hostCommandsMayImportOfAccounts,
  hostCommandsMayImportOfDb,
  hostContextFile,
  libraryMayTakeOfAccounts,
  mayCastToAppPool,
  mayHoldOrganisationSetting,
  mayImportAuditData,
  mayImportOfAccountsData,
  mayImportTeamMembersData,
  mayMakeAScope,
  mayNameCheckWithinSlot,
  mayNameExerciseChange,
  mayNameHostOrganisationSource,
  mayNameInsertInvitedAccount,
  mayNameIsActiveMember,
  mayNameLockClient,
  mayNameMakeActor,
  mayNameMintOrganisationRef,
  mayNameOpenHostContext,
  mayNameOwnerChecks,
  mayNameTheAuditLog,
  mayNotReadTheDatabaseClock,
  mayReachPasswordHashing,
  mayReadTheOwnerMark,
  mayUpdateTheTrainingTables,
  mayUseTheExercisesTable,
  onlyWriters,
  organisationRefFile,
  ownerPool,
  ownerRouteFiles,
  ownerRouteMethods,
  passwordsFile,
  programLibraries,
  routeSetMethods,
  type SourceFile,
  schemaFile,
  scopeClasses,
  scopeFile,
  teamMembersDataFile,
  trainingMayTakeOfLibrary,
  trainingTables,
  videoStoreFile,
} from '../test-support/source-rules.ts';
import { defineRoutes } from './http/routes.ts';

// This file is one of the files the real-files case reads, and it is held to rules 2, 3 and 8 like
// any test file. So its example sources that break those rules are built by the two functions
// below from a module's path or a class's name given as a value: this file's own text then holds
// no import of a module and no `new` of an error class in a form the checker reads.

/** A line that imports `module` in one of the forms the checker reads. */
type ImportForm = (module: string) => string;

const importForms: readonly (readonly [string, ImportForm])[] = [
  ['import … from', (module) => `import { thing } from '${module}';`],
  [
    'import … from, over several lines',
    (module) => `import {\n  thing,\n  other,\n} from '${module}';`,
  ],
  ['import type … from', (module) => `import type { Thing } from '${module}';`],
  ['a bare import', (module) => `import '${module}';`],
  ['export … from', (module) => `export { thing } from '${module}';`],
  ['export * from', (module) => `export * from '${module}';`],
];

const importing: ImportForm = (module) => `import { thing } from '${module}';`;

/** A line that makes an error of `className` with `args`, the text between the parentheses. */
function throwing(className: string, args: string): string {
  return `throw new ${className}(${args});`;
}

const loading: ImportForm = (module) => `const loaded = await import('${module}');`;

/** Lines that load `module` while the program runs, as a test may. */
const dynamicImportForms: readonly (readonly [string, ImportForm])[] = [
  ['import(', loading],
  ['vi.importActual(', (module) => `const actual = await vi.importActual("${module}");`],
];

/** The names of the classes `text` declares, whatever stands before the word `class`. */
function classesDeclaredIn(text: string): string[] {
  return [...text.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)].map((match) => match[1] ?? '');
}

// The table of directions of the design, written out again so that a change to the checker's own
// table fails the tests of rule 1.
const designModules = [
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
  'cli',
];
const freeFiles = ['errors.ts', 'config.ts', 'log.ts', 'clock.ts', 'background.ts'];
const modulesButCli = designModules.filter((module) => module !== 'cli');
const designDirections: Record<string, readonly string[]> = {
  db: [],
  access: ['db'],
  http: ['db', 'access', 'mail'],
  audit: ['db', 'access'],
  mail: [],
  accounts: ['db', 'access', 'mail', 'http'],
  people: ['db', 'access', 'audit', 'http', 'accounts', 'overview'],
  library: ['db', 'access', 'http', 'accounts'],
  // Rule 31 narrows what a file of training takes of library to two names of one file.
  training: ['db', 'access', 'http', 'accounts', 'library'],
  overview: ['db', 'access', 'http', 'accounts', 'training'],
  cli: ['db', 'accounts', 'mail'],
  'errors.ts': [],
  'config.ts': [],
  'log.ts': [],
  'clock.ts': [],
  'background.ts': ['log.ts'],
  'app.ts': modulesButCli,
  'server.ts': [...modulesButCli, 'app.ts'],
};

const repositoryRoot = join(import.meta.dirname, '..', '..', '..');

function readSourceFiles(): SourceFile[] {
  return readdirSync(join(repositoryRoot, 'apps', 'api', 'src'), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const fullPath = join(entry.parentPath, entry.name);
      return {
        path: relative(repositoryRoot, fullPath).split(sep).join('/'),
        text: readFileSync(fullPath, 'utf8'),
      };
    });
}

/** An example file at `path` under `apps/api/src`. */
function file(path: string, text: string): SourceFile {
  return { path: `apps/api/src/${path}`, text };
}

/** The rule of each violation found in the given files, in the order found. */
function rulesBroken(...files: SourceFile[]): number[] {
  return findSourceViolations(files).map((violation) => violation.rule);
}

describe('the source rules, on the files under apps/api/src', () => {
  const files = readSourceFiles();

  it('reads this test file too', () => {
    expect(files.map((source) => source.path)).toContain('apps/api/src/source-rules.test.ts');
  });

  it('reads the classes errors.ts exports, so the rule on their arguments has classes to look for', () => {
    const classes = errorClassesIn(files);

    expect(classes).not.toEqual([]);
    expect(classes).toContain('AppError');
  });

  it('reads every class errors.ts declares, so none escapes the rule on their arguments', () => {
    const errors = files.find((source) => source.path === `apps/api/src/${errorsFile}`);
    const declared = classesDeclaredIn(errors?.text ?? '');

    expect(declared).not.toEqual([]);
    expect(errorClassesIn(files)).toEqual(expect.arrayContaining(declared));
  });

  const pathsNamed = [
    ownerPool,
    applicationPool,
    organisationRefFile,
    errorsFile,
    ...mayNameMintOrganisationRef,
    ...mayHoldOrganisationSetting,
    ...mayCastToAppPool,
    actorFile,
    ...mayNameMakeActor,
    hostContextFile,
    ...mayNameOpenHostContext,
    ...mayNameHostOrganisationSource,
    passwordsFile,
    ...mayNameCheckWithinSlot,
    ...mayReachPasswordHashing,
    scopeFile,
    ...mayMakeAScope,
    ...mayNameIsActiveMember,
    ...mayNameOwnerChecks,
    ...mayNameExerciseChange,
    ...mayReadTheOwnerMark,
    ...guardedValueClasses.map(({ file: path }) => path),
    ...mayNameLockClient.filter((path) => path.startsWith('accounts/')),
    ...bareIdAccountFunctions.map(({ file: path }) => path),
    accountsDataFile,
    ...ownerRouteFiles,
    teamMembersDataFile,
    auditDataFile,
    ...mayImportAuditData,
    ...mayNameTheAuditLog,
    videoStoreFile,
    ...programLibraries.flatMap(({ mayImport }) => mayImport),
    libraryMayTakeOfAccounts.file,
    trainingMayTakeOfLibrary.file,
    ...allowedClientRecordRemovals.map(({ file: path }) => path),
    schemaFile,
    ...mayUseTheExercisesTable,
    ...mayUpdateTheTrainingTables,
    ...onlyWriters.flatMap(({ mayWrite }) => mayWrite),
  ];

  it.each(pathsNamed)('reads %s, which a rule names', (path) => {
    const under = `apps/api/src/${path}`;
    const read = files.filter((source) =>
      path.endsWith('/') ? source.path.startsWith(under) : source.path === under,
    );

    expect(read).not.toEqual([]);
  });

  it.each([
    [ownerPool, 'createOwnerPool'],
    [applicationPool, 'createAppPool'],
    [organisationRefFile, 'mintOrganisationRef'],
    [actorFile, 'makeActor'],
    [hostContextFile, 'openHostContext'],
    [hostContextFile, 'hostOrganisationSource'],
    [passwordsFile, 'checkWithinSlot'],
    ['access/membership.data.ts', 'isActiveMember'],
    ['accounts/accounts.data.ts', 'lockClient'],
    [teamMembersDataFile, 'addFirstMember'],
    [auditDataFile, 'appendAuditEntry'],
    [organisationRefFile, 'organisationIdOf'],
    ...bareIdAccountFunctions.map(({ file: path, name }) => [path, name]),
    ...libraryMayTakeOfAccounts.names.map((name) => [libraryMayTakeOfAccounts.file, name]),
    ...trainingMayTakeOfLibrary.names.map((name) => [trainingMayTakeOfLibrary.file, name]),
  ])('finds %s exporting %s, which its rule is about', (path, name) => {
    const text = files.find((source) => source.path === `apps/api/src/${path}`)?.text ?? '';

    expect(text).toMatch(new RegExp(`\\bexport (?:async )?function ${name}[<(]`));
  });

  it.each(mayNotReadTheDatabaseClock)(
    'applies the rule on the database clock to %s, a module of the table of directions',
    (path) => {
      expect(path.endsWith('/')).toBe(true);
      expect(designModules).toContain(path.slice(0, -1));
    },
  );

  it('finds access/authorise.ts exporting the scope classes the rule on scopes names, and no other class', () => {
    const text = files.find((source) => source.path === `apps/api/src/${scopeFile}`)?.text ?? '';
    const exported = [...text.matchAll(/\bexport\s+class\s+([A-Za-z_$][\w$]*)/g)].map(
      (match) => match[1],
    );

    expect([...exported].sort()).toEqual([...scopeClasses].sort());
  });

  it.each(clientRecordTables)(
    'finds db/schema.ts declaring $identifier as the table $sqlName, which the honest-record scan names',
    ({ identifier, sqlName }) => {
      const text = files.find((source) => source.path === 'apps/api/src/db/schema.ts')?.text ?? '';

      expect(text).toMatch(
        new RegExp(`\\bexport const ${identifier} = pgTable\\(\\s*'${sqlName}'`),
      );
    },
  );

  it.each(onlyWriters.flatMap(({ tables }) => tables))(
    'finds db/schema.ts declaring $identifier as the table $sqlName, which the rule on its one writer names',
    ({ identifier, sqlName }) => {
      const text = files.find((source) => source.path === `apps/api/src/${schemaFile}`)?.text ?? '';

      expect(text).toMatch(
        new RegExp(`\\bexport const ${identifier} = pgTable\\(\\s*'${sqlName}'`),
      );
    },
  );

  it('finds db/schema.ts declaring the table of exercises by the identifier the rule on its use names', () => {
    const text = files.find((source) => source.path === `apps/api/src/${schemaFile}`)?.text ?? '';

    expect(text).toMatch(
      new RegExp(`\\bexport const ${exercisesTable} = pgTable\\(\\s*'exercises'`),
    );
  });

  it.each(guardedValueClasses)(
    'finds $file exporting the class $name, which the rule on scopes and locked values names',
    ({ name, file: path }) => {
      const text = files.find((source) => source.path === `apps/api/src/${path}`)?.text ?? '';

      expect(text).toMatch(new RegExp(`\\bexport class ${name}\\s*\\{`));
    },
  );

  it.each(databaseLibraries.flatMap(({ mayImportAsValue }) => mayImportAsValue))(
    'lets a database library be imported as a value under %s, a module of the table of directions',
    (path) => {
      expect(path.endsWith('/')).toBe(true);
      expect(designModules).toContain(path.slice(0, -1));
    },
  );

  it('follows imports by the name apps/api/package.json gives the package', () => {
    const packageJson = readFileSync(join(repositoryRoot, 'apps', 'api', 'package.json'), 'utf8');

    expect(JSON.parse(packageJson).name).toBe(apiPackageName);
  });

  it('finds no violation', () => {
    expect(findSourceViolations(files)).toEqual([]);
  });
});

describe('findSourceViolations, on what it is given', () => {
  it('refuses a file outside apps/api/src, which it does not judge', () => {
    expect(() =>
      findSourceViolations([{ path: 'apps/api/test-support/databases.ts', text: '' }]),
    ).toThrow('apps/api/test-support/databases.ts is not under apps/api/src/');
  });

  it('names the file, the rule and the line of a violation', () => {
    expect(
      findSourceViolations([
        file('db/schema.ts', `// first line\n${importing('../http/routes.ts')}`),
      ]),
    ).toEqual([
      {
        rule: 1,
        path: 'apps/api/src/db/schema.ts',
        detail: 'line 2: imports http, which db may not import',
      },
    ]);
  });
});

// Each case breaks one rule by an import, and its closest allowed example does not.
const importCases = [
  {
    breaks: 'a direction (rule 1)',
    rule: 1,
    path: 'db/schema.ts',
    module: '../http/routes.ts',
    allowed: { path: 'http/routes.ts', module: '../db/schema.ts' },
  },
  {
    breaks: 'a direction, climbing two directories (rule 1)',
    rule: 1,
    path: 'accounts/sign-in/session.ts',
    module: '../../people/clients.ts',
    allowed: { path: 'people/clients/client.ts', module: '../../accounts/session.ts' },
  },
  {
    breaks: 'test support imported by a file that is not a test (rule 1)',
    rule: 1,
    path: 'http/create-app.ts',
    module: '../../test-support/log-capture.ts',
    allowed: { path: 'http/create-app.test.ts', module: '../../test-support/log-capture.ts' },
  },
  {
    breaks: 'the owner pool imported outside cli (rule 2)',
    rule: 2,
    path: 'http/create-app.ts',
    module: '../db/owner-pool.ts',
    allowed: { path: 'cli/migrate.ts', module: '../db/owner-pool.ts' },
  },
  {
    breaks: 'the owner pool imported inside db (rule 2)',
    rule: 2,
    path: 'db/database.ts',
    module: './owner-pool.ts',
    allowed: { path: 'cli/setup.ts', module: '../db/owner-pool.ts' },
  },
  {
    breaks: 'the application pool imported by a routes file (rule 3)',
    rule: 3,
    path: 'http/health.routes.ts',
    module: '../db/pool.ts',
    allowed: { path: 'http/health.routes.ts', module: '../db/database.ts' },
  },
  {
    breaks: 'the application pool imported by a services file (rule 3)',
    rule: 3,
    path: 'accounts/sign-in.service.ts',
    module: '../db/pool.ts',
    allowed: { path: 'server.ts', module: './db/pool.ts' },
  },
];

describe.each(importForms)('findSourceViolations, on the form "%s"', (_form, form) => {
  it.each(importCases)('reports $breaks', ({ rule, path, module }) => {
    expect(rulesBroken(file(path, form(module)))).toEqual([rule]);
  });

  it.each(importCases)('reports nothing for the closest allowed to $breaks', ({ allowed }) => {
    expect(rulesBroken(file(allowed.path, form(allowed.module)))).toEqual([]);
  });

  it('reports nothing for an import of a package', () => {
    expect(rulesBroken(file('db/schema.ts', form('drizzle-orm/pg-core')))).toEqual([]);
  });
});

describe('findSourceViolations, on an import by the name of the api package', () => {
  it.each([
    [
      'test support, from a file that is not a test (rule 1)',
      '@herstelcoach/api/test-support/databases.ts',
      1,
    ],
    ['the owner pool, outside cli (rule 2)', '@herstelcoach/api/src/db/owner-pool.ts', 2],
  ])('reports %s', (_what, module, rule) => {
    expect(rulesBroken(file('http/create-app.ts', importing(module)))).toEqual([rule]);
  });

  it.each(['@herstelcoach/api', '@herstelcoach/shared', 'hono'])(
    'reports nothing for the package %s',
    (module) => {
      expect(rulesBroken(file('http/create-app.ts', importing(module)))).toEqual([]);
    },
  );
});

describe('findSourceViolations, on the directions (rule 1)', () => {
  const modules = designModules;
  const parts = Object.keys(designDirections);
  const allowed = (from: string, to: string): boolean =>
    (designDirections[from] ?? []).includes(to) ||
    (freeFiles.includes(to) && !freeFiles.includes(from));

  // A file of `part`, and the path from it to a file of another part.
  const fileOf = (part: string): string => (part.endsWith('.ts') ? part : `${part}/example.ts`);
  const pathTo = (from: string, to: string): string =>
    `${from.endsWith('.ts') ? '.' : '..'}/${fileOf(to)}`;

  const pairs = parts.flatMap((from) =>
    parts.filter((to) => to !== from).map((to) => ({ from, to, allowed: allowed(from, to) })),
  );

  it.each(pairs)('$from importing $to: allowed $allowed', ({ from, to, allowed }) => {
    // Rule 14 narrows what a file of cli may import of db and accounts, rule 29 what a file of
    // library may take of accounts, and rule 31 what a file of training may take of library; each
    // has its own cases.
    const broken = rulesBroken(file(fileOf(from), importing(pathTo(from, to))));

    expect(broken.filter((rule) => ![14, 29, 31].includes(rule))).toEqual(allowed ? [] : [1]);
  });

  // The job code lives in cli and background.ts; neither reaching training is how no scheduled job
  // has a path to changing a schema, and neither reaching overview or training is how none stores
  // or sets an open item, a signal, a mark or a trajectory.
  describe.each(importForms)('on the form "%s"', (_form, form) => {
    it.each([
      ['cli/setup.ts', '../training/client-schema.service.ts', 'cli', 'training'],
      ['cli/jobs/run.ts', '../../training/client-schema.service.ts', 'cli', 'training'],
      ['background.ts', './training/client-schema.service.ts', 'background.ts', 'training'],
      ['cli/setup.ts', '../training/trajectories.service.ts', 'cli', 'training'],
      ['background.ts', './training/trajectories.data.ts', 'background.ts', 'training'],
      ['cli/setup.ts', '../overview/overview.service.ts', 'cli', 'overview'],
      ['cli/jobs/run.ts', '../../overview/handled-marks.data.ts', 'cli', 'overview'],
      ['background.ts', './overview/overview.service.ts', 'background.ts', 'overview'],
    ])('reports %s importing %s, where job code lives', (from, module, part, to) => {
      const text = form(module);
      // The module's name stands on the last line of the statement.
      const line = text.split('\n').length;

      expect(findSourceViolations([file(from, text)])).toEqual([
        {
          rule: 1,
          path: `apps/api/src/${from}`,
          detail: `line ${line}: imports ${to}, which ${part} may not import`,
        },
      ]);
    });
  });

  it.each([
    ['training/me.service.ts', '../overview/overview.service.ts'],
    ['training/trajectories.data.ts', '../overview/overview.rules.ts'],
  ])('reports %s, a provider of open items, importing overview', (from, module) => {
    expect(findSourceViolations([file(from, importing(module))])).toEqual([
      {
        rule: 1,
        path: `apps/api/src/${from}`,
        detail: 'line 1: imports overview, which training may not import',
      },
    ]);
  });

  it.each([
    ['../db/database.ts'],
    ['../access/authorise.ts'],
    ['../http/routes.ts'],
    ['../accounts/organisations.data.ts'],
    ['../training/trainings.data.ts'],
  ])('lets overview import %s', (module) => {
    expect(rulesBroken(file('overview/overview.service.ts', importing(module)))).toEqual([]);
  });

  it.each([
    ['app.ts', './overview/practice-settings.routes.ts'],
    ['server.ts', './overview/overview.service.ts'],
    ['people/clients.service.ts', '../overview/overview.service.ts'],
  ])('lets %s import overview', (from, module) => {
    expect(rulesBroken(file(from, importing(module)))).toEqual([]);
  });

  it.each(modules)('reports nothing for %s importing a file of its own', (module) => {
    expect(
      rulesBroken(
        file(`${module}/a.ts`, importing('./b.ts')),
        file(`${module}/inner/a.ts`, importing(`../../${module}/b.ts`)),
      ),
    ).toEqual([]);
  });

  it('reports a directory the table does not name', () => {
    expect(rulesBroken(file('utils/strings.ts', ''))).toEqual([1]);
  });

  it('reports a file at the top that the table does not name', () => {
    expect(rulesBroken(file('utils.ts', ''))).toEqual([1]);
  });

  it('reports nothing for a directory the table names before it has been built', () => {
    expect(rulesBroken(file('mail/mailer.ts', ''))).toEqual([]);
  });

  it('reports nothing for background.ts importing log.ts', () => {
    expect(rulesBroken(file('background.ts', importing('./log.ts')))).toEqual([]);
  });

  it('lets cli import mail, for the mailer the settings choose, and reports mail importing cli', () => {
    expect(rulesBroken(file('cli/setup.ts', importing('../mail/mailer.ts')))).toEqual([]);
    expect(findSourceViolations([file('mail/mailer.ts', importing('../cli/setup.ts'))])).toEqual([
      {
        rule: 1,
        path: 'apps/api/src/mail/mailer.ts',
        detail: 'line 1: imports cli, which mail may not import',
      },
    ]);
  });

  it("lets http import mail, for the mailer's type in the handlers' dependencies, and reports mail importing http", () => {
    expect(rulesBroken(file('http/routes.ts', importing('../mail/mailer.ts')))).toEqual([]);
    expect(findSourceViolations([file('mail/mailer.ts', importing('../http/routes.ts'))])).toEqual([
      {
        rule: 1,
        path: 'apps/api/src/mail/mailer.ts',
        detail: 'line 1: imports http, which mail may not import',
      },
    ]);
  });

  it.each([
    ['clock.ts', './log.ts', 'log.ts'],
    ['background.ts', './clock.ts', 'clock.ts'],
    ['background.ts', './errors.ts', 'errors.ts'],
    ['background.ts', './db/database.ts', 'db'],
  ])('reports %s importing %s, which its line does not name', (from, module, to) => {
    expect(findSourceViolations([file(from, importing(module))])).toEqual([
      {
        rule: 1,
        path: `apps/api/src/${from}`,
        detail: `line 1: imports ${to}, which ${from} may not import`,
      },
    ]);
  });

  it('reports an import of a directory the table does not name', () => {
    expect(rulesBroken(file('http/routes.ts', importing('../utils/strings.ts')))).toEqual([1]);
  });
});

describe('findSourceViolations, on which files are routes or services files (rule 3)', () => {
  it.each(['accounts/account.routes.ts', 'accounts/sign-in.service.ts'])(
    'reports %s importing the application pool',
    (path) => {
      expect(rulesBroken(file(path, importing('../db/pool.ts')))).toEqual([3]);
    },
  );

  it('reports nothing for http/routes.ts, the route helper, importing the application pool', () => {
    expect(rulesBroken(file('http/routes.ts', importing('../db/pool.ts')))).toEqual([]);
  });
});

describe('findSourceViolations, on making an OrganisationRef (rule 4)', () => {
  it.each([
    ['the name mintOrganisationRef', 'const ref = mintOrganisationRef(id);'],
    [
      'mintOrganisationRef imported under another name',
      "import { mintOrganisationRef as mint } from './organisation-ref.ts';",
    ],
    ['new OrganisationRef', 'const ref = new OrganisationRef(key, id);'],
    ['new OrganisationRef over two lines', 'const ref = new\n  OrganisationRef(key, id);'],
    [
      'OrganisationRef imported under another name',
      "import { OrganisationRef as Ref } from './organisation-ref.ts';",
    ],
  ])('reports %s outside its file', (_what, text) => {
    expect(rulesBroken(file('db/database.ts', text))).toEqual([4]);
  });

  it.each([
    ['import * as', "import * as ref from '../db/organisation-ref.ts';"],
    ['import type * as', "import type * as ref from '../db/organisation-ref.ts';"],
    ['export *', "export * from '../db/organisation-ref.ts';"],
    ['export * as', "export * as ref from '../db/organisation-ref.ts';"],
  ])('reports organisation-ref.ts taken as a whole with %s', (_form, text) => {
    expect(rulesBroken(file('http/routes.ts', text))).toEqual([4]);
  });

  it('reports nothing for each of these in organisation-ref.ts itself', () => {
    const text = [
      'make = (id) => new OrganisationRef(mintKey, id);',
      'export function mintOrganisationRef(id: string): OrganisationRef {',
      'export { OrganisationRef as Ref };',
    ].join('\n');

    expect(rulesBroken(file('db/organisation-ref.ts', text))).toEqual([]);
  });

  it('lets db/identity.ts, the identity lookups, and db/host-context.ts name mintOrganisationRef, and nothing else of organisation-ref.ts', () => {
    const minting = [
      "import { mintOrganisationRef } from './organisation-ref.ts';",
      'const organisation = mintOrganisationRef(row.organisation_id);',
    ].join('\n');

    expect(mayNameMintOrganisationRef).toEqual([
      'db/organisation-ref.ts',
      'db/identity.ts',
      'db/host-context.ts',
    ]);
    for (const path of ['db/identity.ts', 'db/host-context.ts']) {
      expect(rulesBroken(file(path, minting)), path).toEqual([]);
      expect(rulesBroken(file(path, 'const ref = new OrganisationRef(key, id);')), path).toEqual([
        4,
      ]);
    }
    expect(rulesBroken(file('db/attempts.ts', minting))).toEqual([4, 4]);
    expect(rulesBroken(file('db/database.ts', minting))).toEqual([4, 4]);
  });

  it("finds the minter in the real db/host-context.ts only where it is imported and where the organisation row's own id is handed to it", () => {
    const text = readFileSync(join(import.meta.dirname, 'db', 'host-context.ts'), 'utf8');
    const lines = text.split('\n').filter((line) => /\bmintOrganisationRef\b/.test(line));
    const allowed = (line: string) =>
      /^import \{[^}]*\} from '\.\/organisation-ref\.ts';$/.test(line) ||
      /^\s*return \{ organisation: mintOrganisationRef\(row\.id\) \};$/.test(line);

    // One call, on the id of the row the host context's transaction read: an export, an alias or
    // a call with another value would let a caller make a reference for an organisation of its
    // choosing.
    expect(lines).toHaveLength(2);
    expect(lines.filter((line) => !allowed(line))).toEqual([]);
  });

  it("finds the minter in the real db/identity.ts only where it is imported and where a row's own organisation is handed to it", () => {
    const text = readFileSync(join(import.meta.dirname, 'db', 'identity.ts'), 'utf8');
    const lines = text.split('\n').filter((line) => /\bmintOrganisationRef\b/.test(line));
    const allowed = (line: string) =>
      /^import \{[^}]*\} from '\.\/organisation-ref\.ts';$/.test(line) ||
      /^\s*organisation: mintOrganisationRef\(row\.organisation_id\),$/.test(line);

    // An export, an alias or a call with another value would let a caller make a reference for
    // an organisation of its choosing.
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.filter((line) => !allowed(line))).toEqual([]);
  });

  it('reports nothing for the type and the other names imported from organisation-ref.ts', () => {
    const text = "import { type OrganisationRef, organisationIdOf } from './organisation-ref.ts';";

    expect(rulesBroken(file('db/database.ts', text))).toEqual([]);
  });

  it('reports nothing for another module taken as a whole', () => {
    expect(rulesBroken(file('http/routes.ts', "import * as z from 'zod';"))).toEqual([]);
  });
});

describe('findSourceViolations, on the organisation setting (rule 5)', () => {
  const setting = "select set_config('organisation', $1, true)";
  const reading = "select current_setting('app.organisation_id', true)";

  it.each([
    ['set_config', 'http/routes.ts', setting],
    ['app.organisation_id', 'http/routes.ts', reading],
    ['set_config in a db file not on the list', 'db/pool.ts', setting],
    ['app.organisation_id in a db file not on the list', 'db/pool.ts', reading],
    ['SET_CONFIG in upper case', 'http/routes.ts', "SELECT SET_CONFIG('organisation', $1, true)"],
    [
      'the setting named in upper case',
      'http/routes.ts',
      "select current_setting('APP.ORGANISATION_ID', true)",
    ],
  ])('reports %s', (_what, path, text) => {
    expect(rulesBroken(file(path, text))).toEqual([5]);
  });

  it.each(['db/schema.ts', 'db/database.ts', 'db/migrations/0002_example.sql'])(
    'reports nothing for either in %s',
    (path) => {
      expect(rulesBroken(file(path, `${setting}\n${reading}`))).toEqual([]);
    },
  );
});

describe('findSourceViolations, on imports the scan could not follow (rule 6)', () => {
  it.each([
    "const routes = await import('./routes.ts');",
    "const routes = await import ('./routes.ts');",
    "const routes = require('./routes.ts');",
  ])('reports %s', (text) => {
    expect(rulesBroken(file('http/create-app.ts', text))).toEqual([6]);
  });

  it('reports nothing for an import it can follow, or for import.meta', () => {
    const text = `${importing('./routes.ts')}\nconst here = import.meta.dirname;`;

    expect(rulesBroken(file('http/create-app.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on a cast to the application pool (rule 7)', () => {
  it.each([
    ['one space', 'return pool as AppPool;'],
    ['a line break', 'return pool as\n    AppPool;'],
    ['a tab and two spaces', 'return pool as\t  AppPool;'],
    ['a cast through unknown', 'return pool as unknown as AppPool;'],
  ])('reports the cast with %s between the words', (_what, text) => {
    expect(rulesBroken(file('http/create-app.ts', text))).toEqual([7]);
  });

  it('reports nothing for the cast in db/pool.ts', () => {
    expect(rulesBroken(file('db/pool.ts', 'return pool as AppPool;'))).toEqual([]);
  });

  it('reports nothing for the type named without a cast, or a longer name', () => {
    const text = 'const pool: AppPool = createAppPool(url, log);\nconst o = x as AppPoolOptions;';

    expect(rulesBroken(file('http/create-app.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on the arguments of an error (rule 8)', () => {
  // errors.ts as the checker is given it: the class list comes from this text, and one class here
  // is not in the real errors.ts while one real class is missing.
  const errors = file(
    'errors.ts',
    [
      'export class AppError extends Error {',
      '  constructor(code: ErrorCode, message: string) {',
      '    super(message);',
      '  }',
      '}',
      'export class NotFoundError extends AppError {}',
      'export class TakenError extends AppError {}',
    ].join('\n'),
  );
  const classes = ['AppError', 'NotFoundError', 'TakenError'];

  // The arguments of a `new` of `className` whose message is `message`, on one line or one per
  // line as the formatter writes a long call.
  const argumentsWith = (className: string, message: string, multiline = false): string => {
    const all = className === 'AppError' ? ["'not_found'", message] : [message];
    return multiline ? `\n  ${all.join(',\n  ')},\n` : all.join(', ');
  };

  const forbidden = [
    ['a template with a placeholder', `\`No client \${id}.\``],
    ['strings joined with +', "'No client ' + id"],
    ['a call', 'messageFor(id)'],
    ['a member of an object', 'request.id'],
    // An escape is refused rather than read: a message that needs one is a named constant.
    ['a string literal holding a backslash', "'Taken.\\n'"],
    ['a template holding a backslash', '`Taken.\\n`'],
  ];
  const allowed = [
    ['a string literal', "'No such client.'"],
    ['a string literal in double quotes', '"No such client."'],
    ['a template without a placeholder', '`No such client, costs $5.`'],
    ['a bare name', 'message'],
    ['a string literal holding a comma', "'Taken, try again.'"],
    ['a string literal holding parentheses', '"Done (ok)."'],
    ['a string literal holding one closing parenthesis', "'Step 1) done.'"],
    ['a string literal that reads like a call', "'call(x, y)'"],
    ['an apostrophe in double quotes', `"It's taken."`],
  ];

  it('reads the classes from the text of errors.ts', () => {
    expect(errorClassesIn([errors, file('http/routes.ts', 'export class OtherError {}')])).toEqual(
      classes,
    );
  });

  it('leaves out a class declared in a form it does not read, which the count of classes shows', () => {
    const abstract = file('errors.ts', `export abstract class BaseError {}\n${errors.text}`);

    expect(classesDeclaredIn(abstract.text)).toContain('BaseError');
    expect(errorClassesIn([abstract])).not.toContain('BaseError');
  });

  it('reports a class reached through a namespace import, given a template', () => {
    const text = throwing('errors.NotFoundError', `\`No client \${id}.\``);

    expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([8]);
  });

  it('reports nothing for a class reached through a namespace import, given a literal', () => {
    const text = throwing('errors.NotFoundError', "'No such client.'");

    expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([]);
  });

  describe.each(classes)('for %s', (className) => {
    it.each(forbidden)('reports %s', (_what, message) => {
      const source = file('http/routes.ts', throwing(className, argumentsWith(className, message)));

      expect(rulesBroken(errors, source)).toEqual([8]);
    });

    it.each(forbidden)('reports %s on the line after the parenthesis', (_what, message) => {
      const text = throwing(className, argumentsWith(className, message, true));

      expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([8]);
    });

    it.each(allowed)('reports nothing for %s', (_what, message) => {
      const text = throwing(className, argumentsWith(className, message));

      expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([]);
    });

    it.each(allowed)('reports nothing for %s on the line after the parenthesis', (_w, message) => {
      const text = throwing(className, argumentsWith(className, message, true));

      expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([]);
    });
  });

  it.each([
    ['a template with a placeholder', `\`\${kind}\`, 'Taken.'`],
    ['a call', "codeFor(kind), 'Taken.'"],
  ])('reports %s as the first argument of AppError', (_what, args) => {
    expect(rulesBroken(errors, file('http/routes.ts', throwing('AppError', args)))).toEqual([8]);
  });

  it('reports each offending argument of one AppError', () => {
    const text = throwing('AppError', "codeFor(kind), 'Taken: ' + name");

    expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([8, 8]);
  });

  it('reports an argument list that does not close', () => {
    const text = throwing('NotFoundError', "'No such client.'").slice(0, -2);

    expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([8]);
  });

  it.each([
    ['a plain Error', 'Error'],
    ['a real class that this errors.ts does not export', 'ConflictError'],
    ['a class no errors.ts exports', 'OtherError'],
    ['a longer name that starts with an exported one', 'NotFoundErrorish'],
  ])('reports nothing for a template given to %s', (_what, className) => {
    const text = throwing(className, `\`No client \${id}.\``);

    expect(rulesBroken(errors, file('http/routes.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on SQL that reads the database clock (rule 9)', () => {
  it.each([
    [
      'now()',
      'db/identity.ts',
      'const expired = sql`select * from sessions where expires_at < now()`;',
    ],
    ['NOW() in capitals', 'db/attempts.ts', 'DELETE FROM sign_in_attempts WHERE failed_at < NOW()'],
    ['now () with a space', 'accounts/sessions.data.ts', 'update sessions set ended_at = now ()'],
    ['now() over a line break', 'accounts/sessions.data.ts', 'set ended_at = now(\n)'],
    ['pg_catalog.now()', 'db/identity.ts', 'where expires_at > pg_catalog.now()'],
    [
      'now() in a function a migration makes',
      'db/migrations/0002_example.sql',
      'CREATE FUNCTION live() RETURNS SETOF sessions AS $$ SELECT * FROM sessions WHERE expires_at > now() $$ LANGUAGE sql;',
    ],
    [
      'a default of now() in a migration',
      'db/migrations/0002_example.sql',
      'ALTER TABLE "x" ADD COLUMN "at" timestamp with time zone DEFAULT now() NOT NULL;',
    ],
    [
      'a default of now() in a snapshot',
      'db/migrations/meta/0002_snapshot.json',
      '{ "default": "now()" }',
    ],
    [
      'a default computed from now() in a migration',
      'db/migrations/0002_example.sql',
      `"expires_at" timestamptz DEFAULT now() + interval '1 hour' NOT NULL`,
    ],
    [
      'a default of current_timestamp in a migration',
      'db/migrations/0002_example.sql',
      'ALTER TABLE "x" ADD COLUMN "at" timestamp with time zone DEFAULT current_timestamp NOT NULL;',
    ],
    [
      'a default of now() outside the migrations',
      'db/identity.ts',
      'sql`ALTER TABLE x ALTER COLUMN at SET DEFAULT now()`',
    ],
    ['current_timestamp', 'accounts/invitations.data.ts', 'and expires_at > current_timestamp'],
    ['CURRENT_TIMESTAMP in capitals', 'db/identity.ts', 'AND expires_at > CURRENT_TIMESTAMP'],
    ['current_date', 'db/identity.ts', 'where created_on = current_date'],
    ['current_time', 'db/identity.ts', 'select current_time'],
    ['localtimestamp', 'db/identity.ts', 'select localtimestamp'],
    ['localtime', 'db/identity.ts', 'select localtime'],
    ['clock_timestamp()', 'db/identity.ts', 'select clock_timestamp()'],
    ['statement_timestamp()', 'db/identity.ts', 'select statement_timestamp()'],
    ['transaction_timestamp()', 'db/identity.ts', 'select transaction_timestamp()'],
    ['timeofday()', 'db/identity.ts', 'select timeofday()'],
    ["the input 'now'", 'db/identity.ts', "where expires_at > 'now'::timestamptz"],
    ["the input 'today'", 'db/identity.ts', "where created_on = 'today'::date"],
    ["the input 'tomorrow'", 'db/identity.ts', "where expires_at < 'tomorrow'::timestamptz"],
    ["the input 'yesterday'", 'accounts/sessions.data.ts', "where failed_at > 'YESTERDAY'"],
    ['now() in a file of training', 'training/trainings.data.ts', 'where logged_at < now()'],
    ['current_date in a file of training', 'training/a/b.ts', 'where logged_on = current_date'],
    ['now() in a file of overview', 'overview/handled-marks.data.ts', 'where up_to <= now()'],
    ["the input 'today' in a file of overview", 'overview/a/b.ts', "where d <= 'today'::date"],
    ['current_date in the overview service', 'overview/overview.service.ts', 'select current_date'],
  ])('reports %s in a file of db, accounts, training or overview', (_what, path, text) => {
    expect(rulesBroken(file(path, text))).toEqual([9]);
  });

  it('names the file, the rule and the line', () => {
    expect(
      findSourceViolations([file('db/identity.ts', '// first line\nwhere expires_at < now()')]),
    ).toEqual([{ rule: 9, path: 'apps/api/src/db/identity.ts', detail: 'line 2: holds "now("' }]);
  });

  it.each([
    ['the injected clock', 'const now = clock.now();'],
    ['the injected clock, optionally called', 'const now = deps.clock?.now();'],
    ['a clock on this', 'return this.clock.now();'],
    ['the clock split over a line', 'const now = clock\n  .now();'],
    ["JavaScript's own clock", 'const started = Date.now();'],
    ['a timer', 'const start = performance.now();'],
    ['drizzle-orm defaultNow', "at: timestamp('at').defaultNow()"],
    ['a time passed as a parameter', `sql\`where expires_at > \${now}\``],
    ['longer words', 'const snow = knownow(); const nowhere = current_timestamps;'],
  ])('reports nothing for %s', (_what, text) => {
    expect(rulesBroken(file('accounts/sessions.data.ts', text))).toEqual([]);
    expect(rulesBroken(file('db/identity.ts', text))).toEqual([]);
    expect(rulesBroken(file('training/me.service.ts', text))).toEqual([]);
    expect(rulesBroken(file('overview/overview.service.ts', text))).toEqual([]);
  });

  it('applies to db, accounts, training and overview', () => {
    expect(mayNotReadTheDatabaseClock).toEqual(['db/', 'accounts/', 'training/', 'overview/']);
  });

  it.each(['http/session.ts', 'cli/setup.ts', 'server.ts', 'mail/mailer.ts'])(
    'reports nothing for now() in %s, outside db, accounts, training and overview',
    (path) => {
      expect(rulesBroken(file(path, 'select now()'))).toEqual([]);
    },
  );

  it.each(['db/identity.int.test.ts', 'accounts/sessions.data.test.ts'])(
    'reports nothing for now() in the test file %s',
    (path) => {
      expect(rulesBroken(file(path, 'select now()'))).toEqual([]);
    },
  );
});

describe('findSourceViolations, on making an Actor (rule 10)', () => {
  it('lets access/actor.ts and http/session.ts name makeActor, and no other file', () => {
    expect(mayNameMakeActor).toEqual(['access/actor.ts', 'http/session.ts']);
  });

  it.each([
    ['the name makeActor', 'const actor = makeActor(fields);'],
    ['makeActor imported', "import { isActor, makeActor } from '../access/actor.ts';"],
    [
      'makeActor imported under another name',
      "import { makeActor as make } from '../access/actor.ts';",
    ],
    ['makeActor reached through a namespace', 'const actor = access.makeActor(fields);'],
  ])('reports %s outside those two files', (_what, text) => {
    for (const path of [
      'http/create-app.ts',
      'access/authorise.ts',
      'accounts/sign-in.service.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([10]);
    }
  });

  it.each(['access/actor.ts', 'http/session.ts'])('reports nothing for makeActor in %s', (path) => {
    const text = [
      "import { makeActor } from '../access/actor.ts';",
      'export function makeActor(fields: ActorFields): Actor {',
      'return makeActor({ organisation, account, session });',
    ].join('\n');

    expect(rulesBroken(file(path, text))).toEqual([]);
  });

  it.each([
    ['one space', 'return value as Actor;'],
    ['a line break', 'return value as\n    Actor;'],
    ['a cast through unknown', 'return value as unknown as Actor;'],
    ['a cast to a list of actors', 'return values as Actor[];'],
  ])('reports a cast to Actor with %s, in every file, those two included', (_what, text) => {
    for (const path of ['http/routes.ts', 'access/actor.ts', 'http/session.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([10]);
    }
  });

  it('reports nothing for the type named without a cast, a longer name, or isActor', () => {
    const text = [
      'const actor: Actor = resolved;',
      'const fields = input as ActorFields;',
      'if (isActor(value)) {',
      'function makeActors() {}',
    ].join('\n');

    expect(rulesBroken(file('http/routes.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on opening a host context (rule 11)', () => {
  it('lets db/host-context.ts and the files under cli name openHostContext, and no other file', () => {
    expect(mayNameOpenHostContext).toEqual(['db/host-context.ts', 'cli/']);
  });

  it.each([
    ['the name openHostContext', 'await openHostContext(ownerPool, run);'],
    [
      'openHostContext imported',
      "import { HostContext, openHostContext } from '../db/host-context.ts';",
    ],
    [
      'openHostContext imported under another name',
      "import { openHostContext as open } from '../db/host-context.ts';",
    ],
    ['openHostContext reached through a namespace', 'await host.openHostContext(pool, run);'],
  ])('reports %s outside those files', (_what, text) => {
    for (const path of [
      'accounts/host.service.ts',
      'accounts/invitations.service.ts',
      'db/database.ts',
      'server.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([11]);
    }
  });

  it.each(['db/host-context.ts', 'cli/setup.ts', 'cli/owner-recovery.ts'])(
    'reports nothing for openHostContext in %s',
    (path) => {
      const text = [
        "import { openHostContext } from '../db/host-context.ts';",
        'export async function openHostContext<T>(ownerPool: Pool, fn: Run<T>): Promise<T> {',
        'await openHostContext(ownerPool, (context) => createOrganisationWithOwner(context, input));',
      ].join('\n');

      expect(rulesBroken(file(path, text))).toEqual([]);
    },
  );

  it.each([
    ['one space', 'return value as HostContext;'],
    ['a line break', 'return value as\n    HostContext;'],
    ['a cast through unknown', 'return value as unknown as HostContext;'],
  ])(
    'reports a cast to HostContext with %s, in every file, those that may open one included',
    (_what, text) => {
      for (const path of [
        'accounts/invitations.service.ts',
        'db/host-context.ts',
        'cli/setup.ts',
      ]) {
        expect(rulesBroken(file(path, text)), path).toEqual([11]);
      }
    },
  );

  it('reports nothing for the type named without a cast, a longer name, or isHostContext', () => {
    const text = [
      "import { type HostContext, isHostContext } from '../db/host-context.ts';",
      'function run(ctx: OrganisationContext | HostContext) {}',
      'const fields = input as HostContextFields;',
      'if (isHostContext(ctx)) {',
      'function openHostContexts() {}',
    ].join('\n');

    expect(rulesBroken(file('accounts/invitations.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on naming an organisation under a host context (rule 13)', () => {
  it('lets db/host-context.ts and accounts/host.service.ts name hostOrganisationSource, and no other file', () => {
    expect(mayNameHostOrganisationSource).toEqual([
      'db/host-context.ts',
      'accounts/host.service.ts',
    ]);
  });

  it.each([
    ['the name hostOrganisationSource', 'const source = await hostOrganisationSource(ctx, id);'],
    [
      'hostOrganisationSource imported',
      "import { type HostContext, hostOrganisationSource } from '../db/host-context.ts';",
    ],
    [
      'hostOrganisationSource imported under another name',
      "import { hostOrganisationSource as sourceOf } from '../db/host-context.ts';",
    ],
    [
      'hostOrganisationSource reached through a namespace',
      'const source = await host.hostOrganisationSource(ctx, id);',
    ],
  ])('reports %s outside those files', (_what, text) => {
    for (const path of [
      'accounts/invitations.service.ts',
      'accounts/organisations.data.ts',
      'db/database.ts',
      'db/identity.ts',
      'http/routes.ts',
      'server.ts',
      // A command holds no organisation's id to name.
      'cli/setup.ts',
      'cli/owner-recovery.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([13]);
    }
  });

  it.each(['db/host-context.ts', 'accounts/host.service.ts'])(
    'reports nothing for hostOrganisationSource in %s',
    (path) => {
      const text = [
        "import { hostOrganisationSource } from '../db/host-context.ts';",
        'export async function hostOrganisationSource(context: HostContext, id: string) {',
        'const source = await hostOrganisationSource(ctx, inserted.id);',
      ].join('\n');

      expect(rulesBroken(file(path, text))).toEqual([]);
    },
  );

  it('reports nothing for a longer name, or for the source helper of test support', () => {
    const text = [
      'function hostOrganisationSources() {}',
      'const source = organisationSource(organisation);',
    ].join('\n');

    expect(rulesBroken(file('accounts/invitations.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on what a host command reaches (rule 14)', () => {
  const commands = [
    'cli/setup.ts',
    'cli/owner-recovery.ts',
    'cli/command-io.ts',
    'cli/host-commands.ts',
    'cli/a-later-command.ts',
  ];

  it('lets a host command import of accounts the host service alone, and of db the host context and the owner pool; the migration command is the one file of cli on the database itself', () => {
    expect(hostCommandsMayImportOfAccounts).toEqual(['accounts/host.service.ts']);
    expect(hostCommandsMayImportOfDb).toEqual(['db/host-context.ts', 'db/owner-pool.ts']);
    expect(cliFilesOnTheDatabaseItself).toEqual(['cli/migrate.ts']);
  });

  it.each([
    ['another data file of accounts', importing('../accounts/invitations.data.ts')],
    ['another service of accounts', importing('../accounts/invitations.service.ts')],
    ['the database object', importing('../db/database.ts')],
    ['the attempt store', importing('../db/attempts.ts')],
    ['the tables', importing('../db/schema.ts')],
    ['the query builder', importing('drizzle-orm')],
    ['a part of the query builder', importing('drizzle-orm/node-postgres')],
    ['a statement sent on a pool', 'await ownerPool.query(statement);'],
    ['a statement written out', 'const one = sql`select 1`;'],
    ['the transaction of the host context', 'await ctx.tx.execute(statement);'],
  ])('reports %s in a host command', (_what, text) => {
    for (const path of commands) {
      expect(rulesBroken(file(path, text)), path).toEqual([14]);
    }
  });

  it('reports the data file of accounts in a host command, which is closed to every file outside accounts too', () => {
    for (const path of commands) {
      expect(rulesBroken(file(path, importing('../accounts/accounts.data.ts'))), path).toEqual([
        14, 22,
      ]);
    }
  });

  it('reports the database driver in a host command, which no file outside db imports as a value either', () => {
    for (const path of commands) {
      expect(rulesBroken(file(path, importing('pg'))), path).toEqual([14, 18]);
    }
  });

  it.each([
    ['the host service', importing('../accounts/host.service.ts')],
    ['the host context', importing('../db/host-context.ts')],
    ['the owner pool', importing('../db/owner-pool.ts')],
    ['the mailer', importing('../mail/mailer.ts')],
    [
      'the settings, the clock, the log and the errors',
      ['../config.ts', '../clock.ts', '../log.ts', '../errors.ts'].map(importing).join('\n'),
    ],
    ['another file of cli', importing('./command-io.ts')],
    ['a package that is no database library', importing('node:util')],
  ])('reports nothing for a host command importing %s', (_what, text) => {
    for (const path of commands) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it('leaves the migration command, the test files of cli and every file outside cli as they were', () => {
    const text = [
      importing('drizzle-orm/node-postgres'),
      importing('../db/schema.ts'),
      'await client.query(statement);',
      'await ctx.tx.execute(statement);',
    ].join('\n');

    expect(rulesBroken(file('cli/migrate.ts', text))).toEqual([]);
    expect(rulesBroken(file('cli/setup.int.test.ts', text))).toEqual([]);
    expect(
      rulesBroken(
        file(
          'accounts/host.service.ts',
          [importing('./accounts.data.ts'), 'const rows = await ctx.tx.select();'].join('\n'),
        ),
      ),
    ).toEqual([]);
  });
});

describe('findSourceViolations, on inserting an account (rule 15)', () => {
  it('lets accounts/accounts.data.ts and accounts/invitations.service.ts name insertInvitedAccount, and no other file', () => {
    expect(mayNameInsertInvitedAccount).toEqual([
      'accounts/accounts.data.ts',
      'accounts/invitations.service.ts',
    ]);
  });

  it.each([
    ['the name insertInvitedAccount', 'await insertInvitedAccount(ctx, organisationId, account);'],
    [
      'insertInvitedAccount reached through a namespace',
      'await data.insertInvitedAccount(ctx, organisationId, account);',
    ],
  ])('reports %s outside those files', (_what, text) => {
    for (const path of [
      'accounts/host.service.ts',
      'accounts/sign-in.service.ts',
      'accounts/organisations.data.ts',
      'cli/setup.ts',
      'http/routes.ts',
      'server.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([15]);
    }
  });

  it.each(['accounts/accounts.data.ts', 'accounts/invitations.service.ts'])(
    'reports nothing for insertInvitedAccount in %s',
    (path) => {
      const text = [
        'export async function insertInvitedAccount(ctx: Context, id: string) {',
        'const { id } = await insertInvitedAccount(ctx, organisationId, account);',
      ].join('\n');

      expect(rulesBroken(file(path, text))).toEqual([]);
    },
  );

  it('reports nothing for a longer name', () => {
    expect(
      rulesBroken(file('accounts/host.service.ts', 'function insertInvitedAccounts() {}')),
    ).toEqual([]);
  });
});

describe('findSourceViolations, on password hashing outside its slots (rule 12)', () => {
  it('lets accounts/passwords.ts and accounts/sign-in.service.ts name checkWithinSlot, and passwords.ts alone the hashing library and the slots', () => {
    expect(passwordsFile).toBe('accounts/passwords.ts');
    expect(mayNameCheckWithinSlot).toEqual([
      'accounts/passwords.ts',
      'accounts/sign-in.service.ts',
    ]);
    expect(mayReachPasswordHashing).toEqual(['accounts/passwords.ts']);
  });

  it.each([
    ['checkWithinSlot imported', "import { checkWithinSlot } from './passwords.ts';"],
    [
      'checkWithinSlot imported under another name',
      "import { checkWithinSlot as quietly } from './passwords.ts';",
    ],
    ['checkWithinSlot passed on', "export { checkWithinSlot } from './passwords.ts';"],
    [
      'checkWithinSlot reached through the whole file',
      "import * as passwords from './passwords.ts';\nawait passwords.checkWithinSlot(stored, given);",
    ],
    ['the hashing library imported', "import { verify } from '@node-rs/argon2';"],
    ['the slots imported', "import { passwordSlots } from './passwords.ts';"],
    ['the slots used', 'await passwordSlots.run(work);'],
  ])('reports %s in a file that is not on its list', (_what, text) => {
    expect(rulesBroken(file('accounts/account.service.ts', text))).toEqual([12]);
    expect(rulesBroken(file('cli/setup.ts', text))).toEqual([12]);
  });

  it('reports the hashing library and the slots in accounts/sign-in.service.ts too, which may name checkWithinSlot alone', () => {
    const path = 'accounts/sign-in.service.ts';

    expect(
      rulesBroken(file(path, "import { checkWithinSlot, withSlot } from './passwords.ts';")),
    ).toEqual([]);
    expect(rulesBroken(file(path, "import { verify } from '@node-rs/argon2';"))).toEqual([12]);
    expect(rulesBroken(file(path, 'await passwordSlots.run(work);'))).toEqual([12]);
  });

  it('reports nothing in accounts/passwords.ts itself', () => {
    const text = [
      "import { hash as argon2Hash } from '@node-rs/argon2';",
      'export const passwordSlots = createSlots({ size: 4, waitMs: 2000 });',
      'export async function checkWithinSlot(stored: string | null, password: string) {}',
    ].join('\n');

    expect(rulesBroken(file('accounts/passwords.ts', text))).toEqual([]);
  });

  it.each([
    [
      'other names of passwords.ts',
      "import { commonPasswords, hash, verify, withSlot } from './passwords.ts';",
    ],
    ['a name that starts the same', "import { checkNewPassword } from './passwords.rules.ts';"],
    ['the word check', 'const check = (value: string) => value.length > 0;\ncheck(text);'],
    ['the word slots', '// every hash runs in one of the four slots'],
  ])('reports nothing for %s', (_what, text) => {
    expect(rulesBroken(file('accounts/account.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on making a scope or casting to one (rule 16)', () => {
  it('names the seven scope classes of access/authorise.ts, which only a file of access may make', () => {
    expect(scopeFile).toBe('access/authorise.ts');
    expect(scopeClasses).toEqual([
      'ClientScope',
      'ClientTeamScope',
      'PractitionerScope',
      'OwnerScope',
      'OwnerChangeScope',
      'ExerciseChangeScope',
      'ClientSelfScope',
    ]);
    expect(mayMakeAScope).toEqual(['access/']);
  });

  const makings = (name: string): string[] => [
    `const scope = new ${name}(key, actor);`,
    `const scope = new\n  ${name}(key, actor);`,
    `const scope = new access.${name}(key, actor);`,
    `const scope = Reflect.construct(${name}, [key, actor]);`,
    `const scope = Reflect.construct(access.${name}, [key, actor]);`,
    `const scope = Object.create(${name}.prototype);`,
    `Object.setPrototypeOf(fields, access.${name}.prototype);`,
    `class Forged extends ${name} {}`,
    `import { ${name} as Scope } from '../access/authorise.ts';`,
  ];

  it.each(scopeClasses)('reports a %s made outside access, in each form', (name) => {
    for (const path of [
      'http/routes.ts',
      'accounts/account.routes.ts',
      'people/teams.service.ts',
    ]) {
      for (const text of makings(name)) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it.each(scopeClasses)('reports nothing for a %s made in a file of access', (name) => {
    for (const path of ['access/authorise.ts', 'access/membership.data.ts']) {
      expect(rulesBroken(file(path, makings(name).join('\n'))), path).toEqual([]);
    }
  });

  const castsTo = (name: string): string[] => [
    `return value as ${name};`,
    `return value as\n    ${name};`,
    `return value as unknown as ${name};`,
    `return values as ${name}[];`,
    `return value as access.${name};`,
    `return values as readonly ${name}[];`,
    `return answer as Promise<${name}>;`,
    `return values as Array<${name}>;`,
    `return values as ReadonlyArray<access.${name}>;`,
    `return answer as Promise<readonly ${name}[]>;`,
    `return <${name}>value;`,
    `const scope = <${name}>value;`,
    `take(<access.${name}>value);`,
    `return <${name}[]>values;`,
    `return <readonly ${name}[]>values;`,
  ];

  it.each(scopeClasses)('reports a cast to %s in every file, those of access included', (name) => {
    for (const path of ['http/routes.ts', 'people/teams.service.ts', 'access/authorise.ts']) {
      for (const text of castsTo(name)) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it('reports an ExerciseChangeScope made or cast to in a file of library, the module that takes it', () => {
    const path = 'library/exercises.service.ts';

    for (const text of [...makings('ExerciseChangeScope'), ...castsTo('ExerciseChangeScope')]) {
      expect(rulesBroken(file(path, text)), text).toEqual([16]);
    }
  });

  it('reports nothing for a scope class named as a type, a longer name, or its check', () => {
    const text = [
      "import { type OwnerScope, isOwnerScope } from '../access/authorise.ts';",
      'function list(ctx: OrganisationContext, scope: PractitionerScope): Promise<ClientScope[]> {}',
      'const scope: OwnerChangeScope = scopes.change;',
      'if (isClientTeamScope(value)) {',
      'const fields = input as OwnerScopeFields;',
      'const many = new OwnerScopes();',
      'type Target = { readonly owner: OwnerChangeScope; readonly clientId: string };',
      'async function reach(ctx: OrganisationContext): Promise<ClientScope> {}',
      'function reads(): Promise<\n  ClientTeamScope\n> {}',
      'function take(scope: ClientScope, others: readonly ClientScope[]): void {}',
      'const scopes: ClientScope[] = [];',
      'const listed: Array<PractitionerScope> = [];',
      'const found = first<ClientScope>(scopes);',
      'const byClient = new Map<string, OwnerScope>();',
    ].join('\n');

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });

  it('names LockedClient, which accounts/accounts.data.ts alone may make, and NewClient, which accounts/invitations.service.ts alone may make', () => {
    expect(guardedValueClasses).toEqual([
      { name: 'LockedClient', file: 'accounts/accounts.data.ts' },
      { name: 'NewClient', file: 'accounts/invitations.service.ts' },
    ]);
  });

  it('reports a LockedClient made outside accounts/accounts.data.ts, in each form, in the files of access too', () => {
    for (const path of [
      'people/teams.service.ts',
      'people/team-members.data.ts',
      'accounts/invitations.service.ts',
      'access/authorise.ts',
      'access/membership.data.ts',
    ]) {
      for (const text of makings('LockedClient')) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it('reports nothing for a LockedClient made in accounts/accounts.data.ts, and reports a scope made there', () => {
    const path = 'accounts/accounts.data.ts';

    expect(rulesBroken(file(path, makings('LockedClient').join('\n')))).toEqual([]);
    expect(rulesBroken(file(path, 'const scope = new OwnerScope(key, actor);'))).toEqual([16]);
  });

  it('reports a cast to LockedClient in every file, accounts/accounts.data.ts included', () => {
    for (const path of [
      'people/teams.service.ts',
      'people/team-members.data.ts',
      'access/authorise.ts',
      'accounts/accounts.data.ts',
    ]) {
      for (const text of castsTo('LockedClient')) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it('reports nothing for LockedClient named as a type, a longer name, or its check', () => {
    const text = [
      "import { type LockedClient, isLockedClient, lockClient } from '../accounts/accounts.data.ts';",
      'async function addMember(ctx: OrganisationContext, locked: LockedClient): Promise<void> {}',
      'const locked: LockedClient = await lockClient(ctx, scope);',
      'if (isLockedClient(value)) {}',
      'const fields = input as LockedClientFields;',
      'const many = new LockedClients();',
      'const byId = new Map<string, LockedClient>();',
    ].join('\n');

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });

  it('reports a NewClient made outside accounts/invitations.service.ts, in each form, in the data file of accounts and the files of access too', () => {
    for (const path of [
      'people/clients.service.ts',
      'people/team-members.data.ts',
      'accounts/accounts.data.ts',
      'accounts/host.service.ts',
      'access/authorise.ts',
    ]) {
      for (const text of makings('NewClient')) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it('reports nothing for a NewClient made in accounts/invitations.service.ts, and reports a LockedClient or a scope made there', () => {
    const path = 'accounts/invitations.service.ts';

    expect(rulesBroken(file(path, makings('NewClient').join('\n')))).toEqual([]);
    expect(rulesBroken(file(path, 'const locked = new LockedClient(key, tx);'))).toEqual([16]);
    expect(rulesBroken(file(path, 'const scope = new PractitionerScope(key, actor);'))).toEqual([
      16,
    ]);
  });

  it('reports a cast to NewClient in every file, accounts/invitations.service.ts included', () => {
    for (const path of [
      'people/clients.service.ts',
      'people/team-members.data.ts',
      'access/authorise.ts',
      'accounts/invitations.service.ts',
    ]) {
      for (const text of castsTo('NewClient')) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([16]);
      }
    }
  });

  it('reports nothing for NewClient named as a type, a longer name, or its check', () => {
    const text = [
      "import { inviteAccount, isNewClient, type NewClient } from '../accounts/invitations.service.ts';",
      'async function addFirstMember(ctx: OrganisationContext, newClient: NewClient): Promise<void> {}',
      'const { newClient } = await inviteAccount(ctx, scope, input, clock);',
      'if (isNewClient(value, ctx)) {}',
      'const fields = input as NewClientFields;',
      'const many = new NewClients();',
      'const byId = new Map<string, NewClient>();',
    ].join('\n');

    expect(rulesBroken(file('people/clients.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on asking whether someone is an active member (rule 17)', () => {
  it('lets access/authorise.ts and the file that writes the check name isActiveMember, and no other file', () => {
    expect(mayNameIsActiveMember).toEqual(['access/authorise.ts', 'access/membership.data.ts']);
  });

  it.each([
    ['imported', "import { isActiveMember } from '../access/membership.data.ts';"],
    [
      'imported under another name',
      "import { isActiveMember as onTeam } from '../access/membership.data.ts';",
    ],
    ['passed on', "export { isActiveMember } from '../access/membership.data.ts';"],
    [
      'reached through the whole file',
      "import * as membership from '../access/membership.data.ts';\nawait membership.isActiveMember(ctx, a, b);",
    ],
  ])('reports isActiveMember %s outside those files', (_what, text) => {
    for (const path of ['http/routes.ts', 'people/teams.service.ts', 'audit/audit.data.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([17]);
    }
    expect(rulesBroken(file('access/scopes.ts', text.replaceAll('../access/', './')))).toEqual([
      17,
    ]);
  });

  it.each(['access/authorise.ts', 'access/membership.data.ts'])(
    'reports nothing for isActiveMember in %s',
    (path) => {
      const text = [
        "import { isActiveMember } from './membership.data.ts';",
        'export async function isActiveMember(ctx: OrganisationContext, a: string, b: string) {}',
        'if (await isActiveMember(ctx, actor.account.id, clientId)) {',
      ].join('\n');

      expect(rulesBroken(file(path, text))).toEqual([]);
    },
  );

  it('reports nothing for a longer name', () => {
    expect(rulesBroken(file('people/teams.service.ts', 'function isActiveMembers() {}'))).toEqual(
      [],
    );
  });
});

describe('findSourceViolations, on naming the owner checks (rule 19)', () => {
  it('lets the files of access, the route helper and the account routes use authorise for more than its four open checks, and no other file', () => {
    expect(mayNameOwnerChecks).toEqual(['access/', 'http/routes.ts', 'accounts/account.routes.ts']);
  });

  it('lets the files of access and of library name authorise.exerciseChange, and no other file', () => {
    expect(mayNameExerciseChange).toEqual(['access/', 'library/']);
  });

  it('finds access/authorise.ts giving owner, ownerChange and exerciseChange, which the rule is about', () => {
    const text = readFileSync(
      join(repositoryRoot, 'apps', 'api', 'src', 'access', 'authorise.ts'),
      'utf8',
    );

    expect(text).toMatch(/\n {2}owner\(actor: Actor\)/);
    expect(text).toMatch(/\n {2}ownerChange\(actor: Actor, clock: Clock\)/);
    expect(text).toMatch(/\n {2}exerciseChange\(\s*actor: Actor,/);
  });

  const namings = [
    ['called', 'const owner = authorise.owner(actor);'],
    ['called, for a change', 'const scope = authorise.ownerChange(actor, clock);'],
    ['called across a line', 'const scope = authorise\n  .ownerChange(actor, clock);'],
    ['through an optional chain', 'const scope = authorise?.owner(actor);'],
    ['reached through a namespace', 'const scope = access.authorise.ownerChange(actor, clock);'],
    ['taken without a call', 'const check = authorise.owner;'],
    ['by a quoted key', "const scope = authorise['owner'](actor);"],
    ['by a double-quoted key', 'const scope = authorise["ownerChange"](actor, clock);'],
    ['by a template key', 'const scope = authorise[`ownerChange`](actor, clock);'],
    ['by a key through an optional chain', "const scope = authorise?.['owner'](actor);"],
    ['taken out by destructuring', 'const { owner } = authorise;'],
    ['taken out under another name', 'const { ownerChange: check } = authorise;'],
    ['taken out beside another', 'const {\n  practitioner,\n  owner,\n} = authorise;'],
    [
      'hidden by importing authorise under another name',
      "import { authorise as access } from '../access/authorise.ts';",
    ],
    ['through brackets around authorise', 'const scope = (authorise).owner(actor);'],
    ['through a non-null mark', 'const scope = authorise!.owner(actor);'],
    ['with a comment before the dot', 'const scope = authorise/**/.owner(actor);'],
    ['taken out by a computed key', 'const { [key]: check } = authorise;'],
    ['read with Reflect.get', "const check = Reflect.get(authorise, 'owner');"],
    ['after authorise was copied into a variable', 'const checks = authorise;'],
    ['after authorise was handed on', 'register(authorise);'],
    ['after authorise was put in an object', 'const checks = { authorise };'],
    ['by a longer name that is no check', 'const many = authorise.owners;'],
    ['by a check any module may call, taken out of authorise', 'const { client } = authorise;'],
    ['by a check any module may call, through an optional chain', 'authorise?.practitioner(a);'],
    ['by the client check, taken out of authorise', 'const { clientSelf } = authorise;'],
    ['by a longer name than the client check', 'const scope = authorise.clientSelfs(actor);'],
    ['passed on by a re-export', "export { authorise } from '../access/authorise.ts';"],
  ] as const;

  it.each(namings)('reports the owner check %s outside those files', (_how, text) => {
    for (const path of [
      'http/create-app.ts',
      'http/session.ts',
      'people/practitioners.routes.ts',
      'people/practitioners.service.ts',
      'accounts/second-step.service.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([19]);
    }
  });

  it.each(namings)('reports nothing for the owner check %s in those files', (_how, text) => {
    for (const path of [
      'access/authorise.ts',
      'access/membership.data.ts',
      'http/routes.ts',
      'accounts/account.routes.ts',
    ]) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([]);
    }
  });

  it('reports nothing for the import of authorise, the four checks any module may call, a longer name, a scope or its check, or a team target', () => {
    const text = [
      "import { authorise, isOwnerScope } from '../access/authorise.ts';",
      "import {\n  authorise,\n  type ClientScope,\n} from '../access/authorise.ts';",
      "import { isOwnerScope, authorise } from '@herstelcoach/api/src/access/authorise.ts';",
      'const scope = authorise.practitioner(actor);',
      'const reach = await authorise.client(ctx, actor, clientId);',
      'const team = await authorise.clientAsPractitioner(ctx, actor, clientId);',
      'const self = authorise.clientSelf(actor);',
      'const split = await authorise\n  .client(ctx, actor, clientId);',
      'const done = authorised.owner;',
      'const again = reauthorise.owner(actor);',
      'if (isOwnerScope(value)) {}',
      'function change(ctx: OrganisationContext, owner: OwnerChangeScope): void {}',
      'const target = { owner: scope, clientId };',
      'const { owner, clientId } = target;',
    ].join('\n');

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });

  const exerciseChangeNamings = [
    ['called', 'const scope = authorise.exerciseChange(actor, exercise);'],
    ['called across a line', 'const scope = authorise\n  .exerciseChange(actor, exercise);'],
    ['reached through a namespace', 'const scope = access.authorise.exerciseChange(a, e);'],
    ['taken without a call', 'const check = authorise.exerciseChange;'],
    ['by a quoted key', "const scope = authorise['exerciseChange'](actor, exercise);"],
    ['taken out by destructuring', 'const { exerciseChange } = authorise;'],
    ['taken out under another name', 'const { exerciseChange: check } = authorise;'],
    ['read with Reflect.get', "const check = Reflect.get(authorise, 'exerciseChange');"],
  ] as const;

  it.each(exerciseChangeNamings)(
    'reports authorise.exerciseChange %s outside access and library, in the files that may name the other owner checks too',
    (_how, text) => {
      for (const path of [
        'http/create-app.ts',
        'people/practitioners.service.ts',
        'app.ts',
        'http/routes.ts',
        'accounts/account.routes.ts',
      ]) {
        expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([19]);
      }
    },
  );

  it('reports nothing for authorise.exerciseChange called in a file of library or of access', () => {
    const text = [
      "import { authorise, isExerciseChangeScope } from '../access/authorise.ts';",
      'const scope = authorise.exerciseChange(actor, exercise);',
      'const split = authorise\n  .exerciseChange(actor, exercise);',
      'const reading = authorise.practitioner(actor);',
    ].join('\n');

    for (const path of ['library/exercises.routes.ts', 'library/exercises.service.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
    for (const path of ['access/authorise.ts', 'access/membership.data.ts']) {
      expect(rulesBroken(file(path, text.replaceAll('../access/', './'))), path).toEqual([]);
    }
  });

  it.each(namings)('reports the owner check %s in a file of library', (_how, text) => {
    for (const path of ['library/exercises.routes.ts', 'library/exercises.service.ts']) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([19]);
    }
  });

  const clientSelfCalls = [
    "import { authorise, type ClientSelfScope } from '../access/authorise.ts';",
    'const scope = authorise.clientSelf(actor);',
    'const split = authorise\n  .clientSelf(actor);',
    'const spaced = authorise . clientSelf(actor);',
  ].join('\n');

  it('reports nothing for authorise.clientSelf called in a file of training, of library or of any other module', () => {
    const text = clientSelfCalls;

    for (const path of [
      'training/trainings.routes.ts',
      'training/trainings.service.ts',
      'library/video-file.routes.ts',
      'library/exercises.service.ts',
      'people/clients.routes.ts',
      'http/routes.ts',
      'accounts/account.routes.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it('reports a longer name than exerciseChange in a file of library', () => {
    const text = 'const scope = authorise.exerciseChanges(actor, exercise);';

    expect(rulesBroken(file('library/exercises.service.ts', text))).toEqual([19]);
  });
});

describe("findSourceViolations, on reading the actor's owner mark (rule 20)", () => {
  it('lets the files of access read the owner mark of an actor, and no other file', () => {
    expect(mayReadTheOwnerMark).toEqual(['access/']);
  });

  const readings = [
    ['after a dot', 'if (actor.account.isOwner) {}'],
    ['after a dot, across a line', 'const owner = actor.account\n  .isOwner;'],
    ['through an optional chain', 'const owner = session?.account?.isOwner;'],
    ['by a quoted key', "const owner = actor.account['isOwner'];"],
    ['by a template key', 'const owner = actor.account[`isOwner`];'],
    ['by a key through an optional chain', 'const owner = actor.account?.["isOwner"];'],
    ['taken out by destructuring', 'const { isOwner } = actor.account;'],
    ['taken out beside others', 'const { id, isOwner, role } = trusted(actor).account;'],
    ['taken out under another name', 'const { isOwner: mayChange } = actor.account;'],
  ] as const;

  it.each(readings)('reports the owner mark read %s outside access', (_how, text) => {
    for (const path of [
      'http/routes.ts',
      'accounts/account.routes.ts',
      'people/practitioners.routes.ts',
      'people/teams.service.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([20]);
    }
  });

  it.each(readings)('reports nothing for the owner mark read %s in access', (_how, text) => {
    for (const path of ['access/authorise.ts', 'access/actor.ts']) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([]);
    }
  });

  it("reports nothing for a row's own owner mark, a field of that name, or another field of an actor's account", () => {
    const text = [
      'if (account.isOwner || row.isOwner || locked.isOwner) {}',
      'const { isOwner } = found;',
      'const { id, name, role, isOwner, language } = account;',
      'const fields = { account: { id: account.id, isOwner: account.isOwner } };',
      'const mine = actor.account.id === id;',
      'const { id: ownId, role } = actor.account;',
      'const marks = accounts.isOwner;',
      'const longer = actor.account.isOwnerOf;',
    ].join('\n');

    expect(rulesBroken(file('people/practitioners.service.ts', text))).toEqual([]);
  });
});

describe("findSourceViolations, on locking a client's row (rule 21)", () => {
  it('lets accounts/accounts.data.ts, which writes the lock, and people/teams.service.ts name lockClient, and no other file', () => {
    expect(mayNameLockClient).toEqual(['accounts/accounts.data.ts', 'people/teams.service.ts']);
  });

  it.each([
    ['imported', "import { lockClient } from '../accounts/accounts.data.ts';"],
    [
      'imported under another name',
      "import { lockClient as hold } from '../accounts/accounts.data.ts';",
    ],
    [
      'imported beside others, over several lines',
      "import {\n  listPractitioners,\n  lockClient,\n} from '../accounts/accounts.data.ts';",
    ],
    ['passed on', "export { lockClient } from '../accounts/accounts.data.ts';"],
    ['reached through a namespace', 'await data.lockClient(ctx, scope);'],
    ['reached by a quoted key', "await data['lockClient'](ctx, scope);"],
  ])('reports lockClient %s outside those files', (_what, text) => {
    for (const path of [
      'people/clients.service.ts',
      'people/team-members.data.ts',
      'people/practitioners.service.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([21]);
    }
    expect(
      rulesBroken(
        file('accounts/account-states.service.ts', text.replaceAll('../accounts/', './')),
      ),
    ).toEqual([21]);
  });

  it.each(['accounts/accounts.data.ts', 'people/teams.service.ts'])(
    'reports nothing for lockClient in %s',
    (path) => {
      const text = [
        "import { lockClient } from '../accounts/accounts.data.ts';",
        'export async function lockClient(ctx: OrganisationContext, target: unknown) {}',
        'const locked = await lockClient(ctx, scope);',
      ].join('\n');

      expect(rulesBroken(file(path, text))).toEqual([]);
    },
  );

  it('reports nothing for a longer name, the locked value, its check, or the lock of an account', () => {
    const text = [
      'function lockClients() {}',
      'async function add(locked: LockedClient): Promise<void> {}',
      'if (isLockedClient(value)) {}',
      'const account = await lockAccount(ctx, id);',
    ].join('\n');

    expect(rulesBroken(file('people/clients.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on the account functions that take a bare account id (rule 22)', () => {
  it('names each function, the file that holds it, and the services outside accounts that may import it', () => {
    const practitionersService = ['people/practitioners.service.ts'];
    expect(bareIdAccountFunctions).toEqual([
      {
        name: 'deactivateAccount',
        file: 'accounts/sessions.service.ts',
        mayImport: practitionersService,
      },
      { name: 'resetSecondStep', file: 'accounts/second-step.service.ts', mayImport: [] },
      {
        name: 'withdraw',
        file: 'accounts/account-states.service.ts',
        mayImport: practitionersService,
      },
      {
        name: 'reactivate',
        file: 'accounts/account-states.service.ts',
        mayImport: practitionersService,
      },
      {
        name: 'resetActiveSecondStep',
        file: 'accounts/account-states.service.ts',
        mayImport: practitionersService,
      },
      {
        name: 'issueNewInvitation',
        file: 'accounts/invitations.service.ts',
        mayImport: ['people/practitioners.service.ts', 'people/clients.service.ts'],
      },
      {
        name: 'inviteAccount',
        file: 'accounts/invitations.service.ts',
        mayImport: ['people/practitioners.service.ts', 'people/clients.service.ts'],
      },
      { name: 'createInvitedAccount', file: 'accounts/invitations.service.ts', mayImport: [] },
      { name: 'endOpenInvitations', file: 'accounts/invitations.data.ts', mayImport: [] },
      { name: 'endOpenPasswordResets', file: 'accounts/password-resets.data.ts', mayImport: [] },
      { name: 'endOpenSecondStepLinks', file: 'accounts/second-step-links.data.ts', mayImport: [] },
    ]);
  });

  it('names the data file of accounts and all that a file outside accounts may import of it', () => {
    expect(accountsDataFile).toBe('accounts/accounts.data.ts');
    expect(mayImportOfAccountsData).toEqual([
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
    ]);
  });

  /** Lines that import `name` from `module`, by name, in each form the rule reads. */
  const namedImports = (name: string, module: string): readonly (readonly [string, string])[] => [
    ['imported', `import { ${name} } from '${module}';`],
    ['imported under another name', `import { ${name} as quietly } from '${module}';`],
    [
      'imported beside others, over several lines',
      `import {\n  type Thing,\n  ${name},\n  other,\n} from '${module}';`,
    ],
    ['imported as a type', `import type { ${name} } from '${module}';`],
    ['imported as a type beside others', `import { other, type ${name} } from '${module}';`],
    [
      'imported by the name of the api package',
      `import { ${name} } from '@herstelcoach/api/src/${module.replace('../', '')}';`,
    ],
  ];

  /** Lines that pass `name` of `module` on to whoever imports the file that holds them. */
  const namedReExports = (name: string, module: string): readonly (readonly [string, string])[] => [
    ['passed on', `export { ${name} } from '${module}';`],
    ['passed on under another name', `export { ${name} as quietly } from '${module}';`],
    ['passed on as a type', `export type { ${name} } from '${module}';`],
  ];

  /** Lines that import all of `module`, which holds `name`, whatever is used of it after. */
  const wholeImports = (name: string, module: string): readonly (readonly [string, string])[] => [
    [
      'reached through a namespace import',
      `import * as s from '${module}';\nawait s.${name}(ctx, id, clock);`,
    ],
    ['taken as a namespace with nothing used of it', `import * as s from '${module}';`],
  ];

  /** Lines that pass on all of `module`. */
  const wholeReExports = (module: string): readonly (readonly [string, string])[] => [
    ['passed on as a whole', `export * from '${module}';`],
    ['passed on as a namespace', `export * as s from '${module}';`],
  ];

  const outsideAccounts = [
    'people/practitioners.service.ts',
    'people/practitioners.routes.ts',
    'people/clients.service.ts',
    'people/teams.service.ts',
    'app.ts',
  ];
  const otherFilesOfAccounts = ['accounts/account.routes.ts', 'accounts/host.service.ts'];

  /** `text`, written for a file at `path`: the module it names is one of accounts. */
  const from = (path: string, text: string): string =>
    path === 'app.ts'
      ? text.replaceAll("'../", "'./")
      : path.startsWith('accounts/')
        ? text.replaceAll("'../accounts/", "'./")
        : text;

  describe.each(bareIdAccountFunctions)('$name, of $file', ({ name, file: holder, mayImport }) => {
    const module = `../${holder}`;
    const imported = [...namedImports(name, module), ...wholeImports(name, module)];
    const passedOn = [...namedReExports(name, module), ...wholeReExports(module)];
    const notAllowed = outsideAccounts.filter((path) => !mayImport.includes(path));

    it.each([...imported, ...passedOn])(
      'reports it %s by a file outside accounts that may not import it',
      (_how, text) => {
        for (const path of notAllowed) {
          const source = from(path, text);
          expect(rulesBroken(file(path, source)), `${path}: ${source}`).toEqual([22]);
        }
      },
    );

    it.each([...namedImports(name, module), ...namedReExports(name, module)])(
      'reports nothing for it %s by a file that may import it',
      (_how, text) => {
        for (const path of mayImport) {
          expect(rulesBroken(file(path, text)), path).toEqual([]);
        }
      },
    );

    // The whole of a file is every guarded function it holds: a file that may import this one
    // may take the file whole only when it may import the others too.
    it.each([...wholeImports(name, module), ...wholeReExports(module)])(
      'reports it %s by a file that may import it only when the file holds a function that file may not import',
      (_how, text) => {
        for (const path of mayImport) {
          const mayTakeAllOfIt = bareIdAccountFunctions
            .filter(({ file: other }) => other === holder)
            .every((other) => other.mayImport.includes(path));
          expect(rulesBroken(file(path, text)), path).toEqual(mayTakeAllOfIt ? [] : [22]);
        }
      },
    );

    it.each(imported)('reports nothing for it %s by a file of accounts', (_how, text) => {
      for (const path of otherFilesOfAccounts) {
        expect(rulesBroken(file(path, from(path, text))), path).toEqual([]);
      }
    });

    it.each(passedOn)(
      'reports it %s by a file of accounts, which would hand it to every file that may import accounts',
      (_how, text) => {
        for (const path of otherFilesOfAccounts) {
          const source = from(path, text);
          expect(rulesBroken(file(path, source)), `${path}: ${source}`).toEqual([22]);
        }
      },
    );
  });

  const dataModule = `../${accountsDataFile}`;
  // The writes of the data file that take a bare account id, and two of its other names: nothing
  // of it is open to a file outside accounts but what the list names.
  const closedNames = [
    'changeState',
    'reopenPractitioner',
    'setAccountState',
    'clearSecondStep',
    'setActiveAccountPassword',
    'activateInvitedAccount',
    'setAccountEmail',
    'setAccountLanguage',
    'practitionerById',
    'recipientOf',
    'lockAccount',
    'LockedAccount',
  ];

  describe.each(closedNames)('%s, of the data file of accounts', (name) => {
    const imported = [...namedImports(name, dataModule), ...wholeImports(name, dataModule)];
    const passedOn = [...namedReExports(name, dataModule), ...wholeReExports(dataModule)];

    it.each([...imported, ...passedOn])(
      'reports it %s by any file outside accounts',
      (_how, text) => {
        for (const path of outsideAccounts) {
          const source = from(path, text);
          expect(rulesBroken(file(path, source)), `${path}: ${source}`).toEqual([22]);
        }
      },
    );

    it.each(imported)('reports nothing for it %s by a file of accounts', (_how, text) => {
      for (const path of otherFilesOfAccounts) {
        expect(rulesBroken(file(path, from(path, text))), path).toEqual([]);
      }
    });

    it.each(passedOn)('reports it %s by a file of accounts', (_how, text) => {
      for (const path of otherFilesOfAccounts) {
        const source = from(path, text);
        expect(rulesBroken(file(path, source)), `${path}: ${source}`).toEqual([22]);
      }
    });
  });

  // lockClient is on the list, and named by the team service alone (rule 21).
  const openNames = mayImportOfAccountsData.filter((name) => name !== 'lockClient');

  it.each(openNames)(
    'reports nothing for %s of the data file, which the list names, by a file outside accounts',
    (name) => {
      for (const text of [
        `import { ${name} } from '${dataModule}';`,
        `import type { ${name} } from '${dataModule}';`,
        `import {\n  listPractitioners,\n  type ${name},\n} from '${dataModule}';`,
        `import { ${name} } from '@herstelcoach/api/src/${accountsDataFile}';`,
      ]) {
        for (const path of outsideAccounts) {
          const source = from(path, text);
          expect(rulesBroken(file(path, source)), `${path}: ${source}`).toEqual([]);
        }
      }
    },
  );

  it('reports nothing for a function the list names imported under another name', () => {
    const text = `import { listPractitioners as everyPractitioner } from '${dataModule}';`;

    expect(rulesBroken(file('people/practitioners.service.ts', text))).toEqual([]);
  });

  it('reports nothing for the lock of the data file imported by the team service', () => {
    const text = `import { type LockedClient, isLockedClient, lockClient } from '${dataModule}';`;

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });

  it('reports a name the list holds only when it is what the data file exports, not the name it is given', () => {
    const text = `import { setAccountState as listPractitioners } from '${dataModule}';`;

    expect(rulesBroken(file('people/practitioners.service.ts', text))).toEqual([22]);
  });

  it('reports one violation for a statement that takes several closed names, and one for the whole data file', () => {
    const several = `import { changeState, setAccountState, listPractitioners } from '${dataModule}';`;
    const whole = `import * as data from '${dataModule}';`;

    expect(rulesBroken(file('people/teams.service.ts', several))).toEqual([22]);
    expect(rulesBroken(file('people/teams.service.ts', whole))).toEqual([22]);
  });

  it('reports nothing for the other names of the service files, a longer name, or a function of the same name from another file', () => {
    const text = [
      "import { requirePractitioner } from '../accounts/account-states.service.ts';",
      "import { endAllSessions } from '../accounts/sessions.service.ts';",
      "import { listActivePractitioners, listPractitioners } from '../accounts/accounts.data.ts';",
      "import { inspectInvitation, issueNewInvitations } from '../accounts/invitations.service.ts';",
      "import { withdraw, reactivate, resetSecondStep } from './practitioners.service.ts';",
      "import { deactivateAccount } from '../accounts/sessions.rules.ts';",
      "import { insertInvitation } from '../accounts/invitations.data.ts';",
      "export { addressRefused, nameRefused } from '../accounts/invitations.service.ts';",
    ].join('\n');

    expect(rulesBroken(file('people/practitioners.routes.ts', text))).toEqual([]);
  });

  it('reports nothing for a file of accounts that passes on another name of a file that holds one', () => {
    const text = "export { addressRefused, nameRefused } from './invitations.service.ts';";

    expect(rulesBroken(file('accounts/host.service.ts', text))).toEqual([]);
  });
});

describe("findSourceViolations, on how the owner's route files register a route (rule 23)", () => {
  it('holds people/practitioners.routes.ts, people/team-overview.routes.ts and overview/practice-settings.routes.ts to the owner methods', () => {
    expect(ownerRouteFiles).toEqual([
      'people/practitioners.routes.ts',
      'people/team-overview.routes.ts',
      'overview/practice-settings.routes.ts',
    ]);
    expect(ownerRouteMethods).toEqual(['ownerRead', 'ownerChange']);
  });

  it('names every method a route set registers a route with, and nothing else', () => {
    const set = defineRoutes();
    const methods = Object.keys(set).filter((key) => key !== 'routes');

    expect([...routeSetMethods].sort()).toEqual([...methods].sort());
    for (const method of ownerRouteMethods) {
      expect(routeSetMethods).toContain(method);
    }
  });

  const registrations = [
    ['a full route, chained', "  .full('GET', '/practitioners/mine', handler)"],
    ['a full route, across a line', "defineRoutes()\n  .full(\n    'GET', '/x', handler)"],
    ['a public route', "  .public('POST', '/practitioners/invite', handler)"],
    ['a second-step route', "  .secondStep('POST', '/practitioners/step', handler)"],
    ['a setup route', "  .setup('POST', '/practitioners/setup', handler)"],
    ['a route of any session', "  .anySession('GET', '/practitioners/any', handler)"],
    ['a stream route', "  .fullStream('PUT', '/practitioners/:id/photo', handler, body)"],
    ['a stream route by a quoted key', "set['fullStream']('PUT', '/x', handler, body);"],
    ['through an optional chain', "set?.full('GET', '/x', handler);"],
    ['with a comment before the name', "set./**/full('GET', '/x', handler);"],
    ['by a quoted key', "set['full']('GET', '/x', handler);"],
    ['by a double-quoted key', 'set["public"]("GET", "/x", handler);'],
    ['by a template key', "set[`anySession`]('GET', '/x', handler);"],
    ['taken out by destructuring', "const { full } = defineRoutes();\nfull('GET', '/x', h);"],
    ['taken out under another name', 'const { public: open } = defineRoutes();'],
  ] as const;

  it.each(registrations)('reports %s in each of those files', (_what, text) => {
    for (const path of ownerRouteFiles) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([23]);
    }
  });

  it.each(registrations)('reports nothing for %s in another routes file', (_what, text) => {
    for (const path of [
      'people/clients.routes.ts',
      'accounts/account.routes.ts',
      'overview/overview.routes.ts',
    ]) {
      expect(rulesBroken(file(path, text)), `${path}: ${text}`).toEqual([]);
    }
  });

  it('reports nothing for the owner methods, the route set, a full session named in a comment, or a longer name', () => {
    const text = [
      '// Every route here takes a full session; a fresh code is asked for a change.',
      'export const practitionersRoutes = defineRoutes()',
      "  .ownerRead('GET', '/practitioners', handler)",
      "  .ownerChange('POST', '/practitioners', handler)",
      "  .ownerChange('POST', '/practitioners/:id/second-step/reset', handler);",
      'const later = practitioner.fullName;',
      'const label = account.setupLink;',
      "const kind = 'full';",
    ].join('\n');

    expect(rulesBroken(file('people/practitioners.routes.ts', text))).toEqual([]);
  });

  it("reports a full route in the practice settings' route file, and nothing for its owner methods", () => {
    const owner = [
      'export const practiceSettingsRoutes = defineRoutes()',
      "  .ownerRead('GET', '/practice-settings', handler)",
      "  .ownerChange('PUT', '/practice-settings', handler);",
    ].join('\n');
    const full = "defineRoutes().full('PUT', '/practice-settings', handler);";

    expect(rulesBroken(file('overview/practice-settings.routes.ts', owner))).toEqual([]);
    expect(findSourceViolations([file('overview/practice-settings.routes.ts', full)])).toEqual([
      {
        rule: 23,
        path: 'apps/api/src/overview/practice-settings.routes.ts',
        detail: 'line 1: holds ".full"',
      },
    ]);
  });
});

describe("findSourceViolations, on who writes a client's team (rule 24)", () => {
  it('lets people/teams.service.ts and people/clients.service.ts import people/team-members.data.ts, and no other file', () => {
    expect(teamMembersDataFile).toBe('people/team-members.data.ts');
    expect(mayImportTeamMembersData).toEqual([
      'people/teams.service.ts',
      'people/clients.service.ts',
    ]);
  });

  const imports = [
    ['imported', "import { addFirstMember } from './team-members.data.ts';"],
    [
      'imported under another name',
      "import { addFirstMember as firstMember } from './team-members.data.ts';",
    ],
    [
      'imported beside others, over several lines',
      "import {\n  addFirstMember,\n  type Thing,\n} from './team-members.data.ts';",
    ],
    ['imported as a type', "import type { Thing } from './team-members.data.ts';"],
    ['imported without its extension', "import { addFirstMember } from './team-members.data';"],
    ['taken as a namespace', "import * as members from './team-members.data.ts';"],
    ['passed on', "export { addFirstMember } from './team-members.data.ts';"],
    ['passed on as a whole', "export * from './team-members.data.ts';"],
    [
      'imported by the name of the api package',
      "import { addFirstMember } from '@herstelcoach/api/src/people/team-members.data.ts';",
    ],
  ] as const;

  it.each(imports)('reports it %s by another file of people', (_how, text) => {
    for (const path of [
      'people/practitioners.service.ts',
      'people/clients.routes.ts',
      'people/team-overview.routes.ts',
      'people/teams.rules.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([24]);
    }
  });

  it.each(imports)('reports it %s by a file outside people', (_how, text) => {
    const source = text.replace("'./team-members", "'./people/team-members");

    expect(rulesBroken(file('app.ts', source)), source).toEqual([24]);
  });

  it.each(imports)('reports nothing for it %s by the two services', (_how, text) => {
    for (const path of mayImportTeamMembersData) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it.each(imports)('reports nothing for it %s by a test file', (_how, text) => {
    for (const path of ['people/clients.routes.int.test.ts', 'people/team-members.data.test.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it('reports nothing for another file of people, a longer name, or the path written in a text', () => {
    const text = [
      "import { canRemove } from './teams.rules.ts';",
      "import { thing } from './team-members.data.extra.ts';",
      "import { other } from './team-members.ts';",
      "const path = 'people/team-members.data.ts';",
    ].join('\n');

    expect(rulesBroken(file('people/clients.routes.ts', text))).toEqual([]);
  });

  it('leaves no way around it by loading the file while the server runs: that is rule 6, in every file that is not a test', () => {
    const text = "const members = await import('./team-members.data.ts');";

    expect(rulesBroken(file('people/clients.routes.ts', text))).toEqual([6]);
  });
});

describe('findSourceViolations, on who appends to the audit log (rule 25)', () => {
  it('lets people/teams.service.ts import audit/audit.data.ts, and no other file', () => {
    expect(auditDataFile).toBe('audit/audit.data.ts');
    expect(mayImportAuditData).toEqual(['people/teams.service.ts']);
  });

  const imports = [
    ['imported', "import { appendAuditEntry } from '../audit/audit.data.ts';"],
    [
      'imported under another name',
      "import { appendAuditEntry as log } from '../audit/audit.data.ts';",
    ],
    ['imported as a type', "import type { AuditEntry } from '../audit/audit.data.ts';"],
    ['imported without its extension', "import { appendAuditEntry } from '../audit/audit.data';"],
    ['taken as a namespace', "import * as audit from '../audit/audit.data.ts';"],
    ['passed on', "export { appendAuditEntry } from '../audit/audit.data.ts';"],
    ['passed on as a whole', "export * from '../audit/audit.data.ts';"],
    [
      'imported by the name of the api package',
      "import { appendAuditEntry } from '@herstelcoach/api/src/audit/audit.data.ts';",
    ],
  ] as const;

  it.each(imports)('reports it %s by another file of people', (_how, text) => {
    for (const path of [
      'people/clients.service.ts',
      'people/practitioners.service.ts',
      'people/team-overview.routes.ts',
      'people/team-members.data.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([25]);
    }
  });

  it.each(imports)(
    'reports it %s by a file outside people, one of audit included',
    (_how, text) => {
      expect(rulesBroken(file('app.ts', text.replace("'../audit/", "'./audit/")))).toEqual([25]);
      expect(rulesBroken(file('audit/index.ts', text.replace("'../audit/", "'./")))).toEqual([25]);
    },
  );

  it.each(imports)('reports nothing for it %s by the team service or a test file', (_how, text) => {
    for (const path of ['people/teams.service.ts', 'people/team-overview.routes.int.test.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });
});

describe("findSourceViolations, on naming the audit log's table (rule 26)", () => {
  it('lets audit/audit.data.ts, the schema, the migrations and the expected grants name it, and no other file', () => {
    expect(mayNameTheAuditLog).toEqual([
      'audit/audit.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ]);
  });

  const namings = [
    ['written to through the query builder', 'await ctx.tx.insert(auditLog).values(entry);'],
    ['imported from the schema', "import { accounts, auditLog } from '../db/schema.ts';"],
    ['imported under another name', "import { auditLog as log } from '../db/schema.ts';"],
    ['reached through a namespace', 'await ctx.tx.insert(schema.auditLog).values(entry);'],
    ['reached by a quoted key', "await ctx.tx.insert(schema['auditLog']).values(entry);"],
    ['written to in SQL', 'await ctx.tx.execute(sql`insert into audit_log (id) values (1)`);'],
    ['in SQL, in capitals', "await pool.query('INSERT INTO AUDIT_LOG VALUES ($1)', [id]);"],
    ['in SQL, with its schema', "const statement = 'select * from public.audit_log';"],
    ['in a comment', '// Writes to audit_log as well.'],
  ] as const;

  it.each(namings)('reports the table %s outside those files', (_what, text) => {
    for (const path of [
      'people/teams.service.ts',
      'people/team-members.data.ts',
      'accounts/accounts.data.ts',
      'access/membership.data.ts',
      'db/database.ts',
      'audit/other.data.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([26]);
    }
  });

  it.each(namings)(
    'reports nothing for the table %s in those files or a test file',
    (_what, text) => {
      for (const path of [
        'audit/audit.data.ts',
        'db/schema.ts',
        'db/migrations/0008_more.sql',
        'db/migrations/meta/0008_snapshot.json',
        'db/schema-checks.expected.ts',
        'people/team-overview.routes.int.test.ts',
      ]) {
        expect(rulesBroken(file(path, text)), path).toEqual([]);
      }
    },
  );

  it("reports nothing for a longer name — one of the table's constraints or policy, or a name the table's only ends — or the words audit log", () => {
    const text = [
      "const constraint = 'audit_log_actor_fk';",
      "const policy = 'audit_log_isolation';",
      'const auditLogEntry = entry;',
      'const myauditLog = readAudit_log();',
      'const $auditLog = entries;',
      '// One entry in the audit log, and an audit-log entry.',
      "import { appendAuditEntry } from '../audit/audit.data.ts';",
    ].join('\n');

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on a database library imported as a value (rule 18)', () => {
  it('lets pg be imported as a value under db alone, and drizzle-orm/node-postgres under db and cli', () => {
    expect(databaseLibraries).toEqual([
      { library: 'pg', mayImportAsValue: ['db/'] },
      { library: 'drizzle-orm/node-postgres', mayImportAsValue: ['db/', 'cli/'] },
    ]);
  });

  const valueForms: readonly (readonly [string, ImportForm])[] = [
    ...importForms.filter(([form]) => form !== 'import type … from'),
    ['a default import', (module) => `import pg from '${module}';`],
    ['a namespace import', (module) => `import * as pg from '${module}';`],
    [
      'a value import beside a type',
      (module) => `import { Pool, type PoolClient } from '${module}';`,
    ],
    ['a type named inside the braces', (module) => `import { type Pool } from '${module}';`],
    ['a default import named type', (module) => `import type from '${module}';`],
    [
      'a default import named type, beside others',
      (module) => `import type, { Pool } from '${module}';`,
    ],
    ['export type … from', (module) => `export type { Pool } from '${module}';`],
    ['export * as', (module) => `export * as pg from '${module}';`],
    [
      'an import after a type import on the same line',
      (module) => `import type { Context } from 'hono'; import { Pool } from '${module}';`,
    ],
  ];

  const outsideDbAndCli = [
    'http/routes.ts',
    'accounts/host.service.ts',
    'server.ts',
    'access/membership.data.ts',
    'audit/audit.data.ts',
    'people/teams.service.ts',
  ];

  describe.each(valueForms)('in the form "%s"', (_form, form) => {
    it.each(['pg', 'pg/lib/client.js'])('reports %s outside db, in cli too', (module) => {
      for (const path of [...outsideDbAndCli, 'cli/migrate.ts']) {
        expect(rulesBroken(file(path, form(module))), path).toEqual([18]);
      }
    });

    it.each(['drizzle-orm/node-postgres', 'drizzle-orm/node-postgres/migrator'])(
      'reports %s outside db and cli',
      (module) => {
        for (const path of outsideDbAndCli) {
          expect(rulesBroken(file(path, form(module))), path).toEqual([18]);
        }
      },
    );

    it('reports nothing for pg in db, or for drizzle-orm/node-postgres in db and the migration command', () => {
      expect(rulesBroken(file('db/pool.ts', form('pg')))).toEqual([]);
      expect(rulesBroken(file('db/database.ts', form('drizzle-orm/node-postgres')))).toEqual([]);
      expect(
        rulesBroken(file('cli/migrate.ts', form('drizzle-orm/node-postgres/migrator'))),
      ).toEqual([]);
    });

    it('reports nothing in a test file', () => {
      expect(rulesBroken(file('http/routes.int.test.ts', form('pg')))).toEqual([]);
    });
  });

  it.each([
    ['import type … from', "import type { Pool } from 'pg';"],
    [
      'import type … from, over several lines',
      "import type {\n  Pool,\n  PoolClient,\n} from 'pg';",
    ],
    ['import type * as', "import type * as pg from 'pg';"],
    [
      'import type … from, for the query builder',
      "import type { NodePgDatabase } from 'drizzle-orm/node-postgres';",
    ],
  ])('reports nothing for a statement that begins with import type: %s', (_form, text) => {
    for (const path of outsideDbAndCli) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it.each([
    ['import(', loading('pg')],
    ['require(', "const pg = require('pg');"],
    ['import … = require(', "import pg = require('pg');"],
  ])(
    'reports pg loaded with %s by the rule on imports the scan cannot follow (rule 6)',
    (_form, text) => {
      expect(rulesBroken(file('http/routes.ts', text))).toEqual([6]);
    },
  );

  it.each(['drizzle-orm', 'drizzle-orm/pg-core', 'pg-format', 'drizzle-orm/node-postgres-like'])(
    'reports nothing for %s, which is neither library',
    (module) => {
      expect(rulesBroken(file('http/routes.ts', importing(module)))).toEqual([]);
    },
  );
});

describe('findSourceViolations, on the video files within library (rule 27)', () => {
  const otherLibraryFiles = [
    'library/exercises.service.ts',
    'library/exercises.routes.ts',
    'library/video-converter.ts',
    'library/video-file.routes.ts',
  ];
  const fileSystemModules = ['node:fs', 'node:fs/promises', 'fs', 'fs/promises'];

  describe.each(importForms)('in the form "%s"', (_form, form) => {
    it.each(fileSystemModules)('reports %s in any other file of library', (module) => {
      for (const path of otherLibraryFiles) {
        expect(rulesBroken(file(path, form(module))), path).toEqual([27]);
      }
    });

    it.each(fileSystemModules)('reports nothing for %s in the video store', (module) => {
      expect(rulesBroken(file(videoStoreFile, form(module)))).toEqual([]);
    });
  });

  const namings = [
    ['imported', "import { organisationIdOf } from '../db/organisation-ref.ts';"],
    [
      'imported beside the reference',
      "import { type OrganisationRef, organisationIdOf } from '../db/organisation-ref.ts';",
    ],
    [
      'imported under another name',
      "import { organisationIdOf as idOf } from '../db/organisation-ref.ts';",
    ],
    [
      'imported by the name of the api package',
      "import { organisationIdOf } from '@herstelcoach/api/src/db/organisation-ref.ts';",
    ],
    ['passed on', "export { organisationIdOf } from '../db/organisation-ref.ts';"],
    ['called', 'const id = organisationIdOf(scope.organisation);'],
    ['handed on', 'const read = organisationIdOf;'],
  ] as const;

  it.each(namings)('reports organisationIdOf %s in any other file of library', (_how, text) => {
    for (const path of otherLibraryFiles) {
      expect(rulesBroken(file(path, text)), path).toEqual([27]);
    }
  });

  it.each(namings)('reports nothing for organisationIdOf %s in the video store', (_how, text) => {
    expect(rulesBroken(file(videoStoreFile, text))).toEqual([]);
  });

  it('reports nothing for either in a test file of library', () => {
    const text = [
      "import { readdirSync } from 'node:fs';",
      "import { organisationIdOf } from '../db/organisation-ref.ts';",
      'const id = organisationIdOf(ref);',
    ].join('\n');

    for (const path of ['library/exercises.routes.int.test.ts', 'library/video-store.test.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it('reports nothing for either outside library, where the rule does not reach', () => {
    const text = [
      "import { readFile } from 'node:fs/promises';",
      "import { organisationIdOf } from '../db/organisation-ref.ts';",
      'const id = organisationIdOf(ref);',
    ].join('\n');

    for (const path of ['accounts/sessions.service.ts', 'audit/audit.data.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it.each(['node:stream', 'node:path', 'fs-extra', 'node:fsx', './fs.ts'])(
    'reports nothing for %s, which is not the file system module',
    (module) => {
      expect(rulesBroken(file('library/exercises.service.ts', importing(module)))).toEqual([]);
    },
  );

  it('reports nothing for a longer name that holds organisationIdOf', () => {
    const text =
      'const organisationIdOfExercise = row.organisationId; const myorganisationIdOf = 1;';

    expect(rulesBroken(file('library/exercises.service.ts', text))).toEqual([]);
  });

  it('reports node:fs loaded with import( by the rule on imports the scan cannot follow (rule 6)', () => {
    expect(rulesBroken(file('library/exercises.service.ts', loading('node:fs')))).toEqual([6]);
  });
});

describe('findSourceViolations, on a module that starts programs (rule 28)', () => {
  it('lets only the video converter import child_process', () => {
    expect(programLibraries).toEqual([
      { library: 'child_process', mayImport: ['library/video-converter.ts'] },
    ]);
  });

  const otherFiles = [
    'library/video-store.ts',
    'library/exercises.service.ts',
    'library/video-converter.rules.ts',
    'http/routes.ts',
    'cli/migrate.ts',
    'server.ts',
  ];
  const programModules = ['node:child_process', 'child_process'];

  describe.each(importForms)('in the form "%s"', (_form, form) => {
    it.each(programModules)('reports %s in any other file', (module) => {
      for (const path of otherFiles) {
        expect(rulesBroken(file(path, form(module))), path).toEqual([28]);
      }
    });

    it.each(programModules)('reports nothing for %s in the video converter', (module) => {
      expect(rulesBroken(file('library/video-converter.ts', form(module)))).toEqual([]);
    });
  });

  it('reports nothing in a test file', () => {
    for (const path of ['library/video-converter.int.test.ts', 'cli/migrate.test.ts']) {
      expect(rulesBroken(file(path, importing('node:child_process'))), path).toEqual([]);
    }
  });

  it.each(['node:child_processes', 'child-process', 'node:worker_threads', './child_process.ts'])(
    'reports nothing for %s, which is not the module',
    (module) => {
      expect(rulesBroken(file('library/exercises.service.ts', importing(module)))).toEqual([]);
    },
  );

  it.each([
    ['import(', loading('node:child_process')],
    ['require(', "const { spawn } = require('node:child_process');"],
  ])(
    'reports child_process loaded with %s by the rule on imports the scan cannot follow (rule 6)',
    (_form, text) => {
      expect(rulesBroken(file('library/exercises.service.ts', text))).toEqual([6]);
    },
  );
});

describe('findSourceViolations, on what library takes of accounts (rule 29)', () => {
  it('lets library take sessionStillUsable of the sessions service, and nothing else of accounts', () => {
    expect(libraryMayTakeOfAccounts).toEqual({
      file: 'accounts/sessions.service.ts',
      names: ['sessionStillUsable'],
    });
  });

  const libraryFiles = ['library/upload.ts', 'library/exercises.routes.ts', 'library/a/b.ts'];
  /** The path from the file at `path` under apps/api/src to `target`, also under it. */
  const pathFrom = (path: string, target: string): string =>
    `${'../'.repeat(path.split('/').length - 1)}${target}`;
  const service = 'accounts/sessions.service.ts';

  it.each<[string, (path: string) => string]>([
    ['imported', (path) => `import { sessionStillUsable } from '${pathFrom(path, service)}';`],
    [
      'imported over several lines',
      (path) => `import {\n  sessionStillUsable,\n} from '${pathFrom(path, service)}';`,
    ],
    [
      'imported under another name',
      (path) => `import { sessionStillUsable as stillUsable } from '${pathFrom(path, service)}';`,
    ],
    [
      'imported by the name of the api package',
      () =>
        "import { sessionStillUsable } from '@herstelcoach/api/src/accounts/sessions.service.ts';",
    ],
  ])('reports nothing for sessionStillUsable %s in a file of library', (_how, text) => {
    for (const path of libraryFiles) {
      expect(rulesBroken(file(path, text(path))), path).toEqual([]);
    }
  });

  it.each<[string, (path: string) => string, readonly number[]]>([
    [
      'a function of the sessions data file',
      (path) => `import { sessionStanding } from '${pathFrom(path, 'accounts/sessions.data.ts')}';`,
      [29],
    ],
    [
      'the sessions data file, whole',
      (path) => `import * as data from '${pathFrom(path, 'accounts/sessions.data.ts')}';`,
      [29],
    ],
    [
      // The whole service also holds deactivateAccount, which rule 22 reports too.
      'the sessions service, whole, with import * as',
      (path) => `import * as sessions from '${pathFrom(path, service)}';`,
      [22, 29],
    ],
    [
      'sessionStillUsable passed on',
      (path) => `export { sessionStillUsable } from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'the sessions service passed on whole',
      (path) => `export * from '${pathFrom(path, service)}';`,
      [22, 29],
    ],
    [
      'another function of the sessions service',
      (path) => `import { endSession } from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'another function beside sessionStillUsable',
      (path) => `import { sessionStillUsable, endSession } from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'a type of the sessions service',
      (path) => `import type { SessionHolder } from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'a default import of the sessions service',
      (path) => `import sessions from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'a default import beside sessionStillUsable',
      (path) => `import sessions, { sessionStillUsable } from '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'a bare import of the sessions service',
      (path) => `import '${pathFrom(path, service)}';`,
      [29],
    ],
    [
      'the name sessionStillUsable taken of another file of accounts',
      (path) =>
        `import { sessionStillUsable } from '${pathFrom(path, 'accounts/sessions.data.ts')}';`,
      [29],
    ],
    [
      'a function of another file of accounts',
      (path) => `import { signIn } from '${pathFrom(path, 'accounts/sign-in.service.ts')}';`,
      [29],
    ],
    [
      'a function of the sessions data file, by the name of the api package',
      () => "import { sessionStanding } from '@herstelcoach/api/src/accounts/sessions.data.ts';",
      [29],
    ],
  ])('reports %s in a file of library', (_what, text, rules) => {
    for (const path of libraryFiles) {
      expect(rulesBroken(file(path, text(path))), path).toEqual(rules);
    }
  });

  it('reports nothing for what library takes of its own files, or of the modules beside accounts', () => {
    const text = [
      "import { open } from './exercises.service.ts';",
      "import { authorise } from '../access/authorise.ts';",
      "import { defineRoutes } from '../http/routes.ts';",
    ].join('\n');

    expect(rulesBroken(file('library/upload.ts', text))).toEqual([]);
  });

  it('reports nothing in a test file of library', () => {
    const text = [
      "import { sessionStanding } from '../accounts/sessions.data.ts';",
      "import * as sessions from '../accounts/sessions.service.ts';",
    ].join('\n');

    expect(rulesBroken(file('library/upload.int.test.ts', text))).toEqual([]);
  });

  it('reports nothing outside library, where the rule does not reach', () => {
    const text = "import { lockSession, sessionStanding } from '../accounts/sessions.data.ts';";

    expect(rulesBroken(file('people/teams.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on what training takes of library (rule 31)', () => {
  it('lets training take linkOf and stateOf of the video rules, and nothing else of library', () => {
    expect(trainingMayTakeOfLibrary).toEqual({
      file: 'library/videos.rules.ts',
      names: ['linkOf', 'stateOf'],
    });
  });

  const trainingFiles = [
    'training/exercise-facts.rules.ts',
    'training/me.service.ts',
    'training/a/b.ts',
  ];
  /** The path from the file at `path` under apps/api/src to `target`, also under it. */
  const pathFrom = (path: string, target: string): string =>
    `${'../'.repeat(path.split('/').length - 1)}${target}`;
  const rules = 'library/videos.rules.ts';
  const data = 'library/exercises.data.ts';

  it.each<[string, (path: string) => string]>([
    [
      'linkOf and stateOf imported',
      (path) => `import { linkOf, stateOf } from '${pathFrom(path, rules)}';`,
    ],
    ['stateOf imported alone', (path) => `import { stateOf } from '${pathFrom(path, rules)}';`],
    [
      'linkOf and stateOf imported over several lines',
      (path) => `import {\n  linkOf,\n  stateOf,\n} from '${pathFrom(path, rules)}';`,
    ],
    [
      'stateOf imported under another name',
      (path) => `import { stateOf as videoStateOf } from '${pathFrom(path, rules)}';`,
    ],
    [
      'linkOf imported by the name of the api package',
      () => "import { linkOf } from '@herstelcoach/api/src/library/videos.rules.ts';",
    ],
    [
      'stateOf imported as a type only',
      (path) => `import type { stateOf } from '${pathFrom(path, rules)}';`,
    ],
    [
      'linkOf marked as a type in the list',
      (path) => `import { type linkOf, stateOf } from '${pathFrom(path, rules)}';`,
    ],
  ])('reports nothing for %s in a file of training', (_how, text) => {
    for (const path of trainingFiles) {
      expect(rulesBroken(file(path, text(path))), path).toEqual([]);
    }
  });

  it.each<[string, (path: string) => string]>([
    [
      'a function of the exercises data file',
      (path) => `import { exerciseById } from '${pathFrom(path, data)}';`,
    ],
    [
      'a type of the exercises data file',
      (path) => `import type { ExerciseRow } from '${pathFrom(path, data)}';`,
    ],
    [
      'the exercises data file, whole',
      (path) => `import * as exercises from '${pathFrom(path, data)}';`,
    ],
    [
      'the exercises data file passed on',
      (path) => `export { exerciseById } from '${pathFrom(path, data)}';`,
    ],
    [
      'another function of the video rules',
      (path) => `import { checkProbe } from '${pathFrom(path, rules)}';`,
    ],
    [
      'another function beside stateOf',
      (path) => `import { stateOf, checkProbe } from '${pathFrom(path, rules)}';`,
    ],
    [
      'a type of the video rules',
      (path) => `import type { VideoState } from '${pathFrom(path, rules)}';`,
    ],
    ['the video rules, whole', (path) => `import * as videos from '${pathFrom(path, rules)}';`],
    [
      'a default import of the video rules',
      (path) => `import videos from '${pathFrom(path, rules)}';`,
    ],
    [
      'a default import beside stateOf',
      (path) => `import videos, { stateOf } from '${pathFrom(path, rules)}';`,
    ],
    ['a bare import of the video rules', (path) => `import '${pathFrom(path, rules)}';`],
    ['stateOf passed on', (path) => `export { stateOf } from '${pathFrom(path, rules)}';`],
    ['the video rules passed on whole', (path) => `export * from '${pathFrom(path, rules)}';`],
    [
      'the name stateOf taken of another file of library',
      (path) => `import { stateOf } from '${pathFrom(path, 'library/video-store.ts')}';`,
    ],
    [
      'a function of the exercises data file, by the name of the api package',
      () => "import { exerciseById } from '@herstelcoach/api/src/library/exercises.data.ts';",
    ],
  ])('reports %s in a file of training', (_what, text) => {
    for (const path of trainingFiles) {
      expect(rulesBroken(file(path, text(path))), path).toEqual([31]);
    }
  });

  it('reports the import( of another file of library in a file of training, as rule 6 reports every import(', () => {
    for (const path of trainingFiles) {
      expect(rulesBroken(file(path, loading(pathFrom(path, data)))), path).toEqual([6]);
    }
  });

  it('names the file, the rule and the line', () => {
    const text = `// first line\nimport { checkProbe } from '../library/videos.rules.ts';`;

    expect(findSourceViolations([file('training/me.service.ts', text)])).toEqual([
      {
        rule: 31,
        path: 'apps/api/src/training/me.service.ts',
        detail:
          'line 2: takes of ../library/videos.rules.ts more than linkOf, stateOf of library/videos.rules.ts',
      },
    ]);
  });

  it('reports nothing for what training takes of its own files, or of the modules beside library', () => {
    const text = [
      "import { localDay } from './today.rules.ts';",
      "import { authorise } from '../access/authorise.ts';",
      "import { defineRoutes } from '../http/routes.ts';",
      "import { organisationTimeZone } from '../accounts/organisations.data.ts';",
      "import { schemaVersions } from '../db/schema.ts';",
    ].join('\n');

    expect(rulesBroken(file('training/me.service.ts', text))).toEqual([]);
  });

  it('reports nothing in a test file of training', () => {
    const text = [
      "import { exerciseById } from '../library/exercises.data.ts';",
      "import * as videos from '../library/videos.rules.ts';",
    ].join('\n');

    expect(rulesBroken(file('training/me.service.int.test.ts', text))).toEqual([]);
  });

  it('reports nothing in library, where the rule does not reach', () => {
    const text = [
      "import { exerciseById } from './exercises.data.ts';",
      "import * as videos from './videos.rules.ts';",
    ].join('\n');

    expect(rulesBroken(file('library/exercises.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on deleting from a client record (rule 30)', () => {
  it("names the four tables of a client's training record and the three of their trajectories and handled marks, by the schema's identifier and the SQL name", () => {
    expect(clientRecordTables).toEqual([
      { identifier: 'schemaVersions', sqlName: 'schema_versions' },
      { identifier: 'trainings', sqlName: 'trainings' },
      { identifier: 'trainingLines', sqlName: 'training_lines' },
      { identifier: 'trainingSets', sqlName: 'training_sets' },
      { identifier: 'trajectories', sqlName: 'trajectories' },
      { identifier: 'trajectoryChanges', sqlName: 'trajectory_changes' },
      { identifier: 'handledMarks', sqlName: 'handled_marks' },
    ]);
  });

  it.each([
    ['trajectories', 'trajectories'],
    ['trajectoryChanges', 'trajectory_changes'],
    ['handledMarks', 'handled_marks'],
  ])(
    'reports a deletion from %s through the query builder and from %s in SQL, in a file that is not a test',
    (identifier, sqlName) => {
      for (const text of [
        `await ctx.tx.delete(${identifier}).where(eq(${identifier}.id, id));`,
        `await ctx.tx.execute(sql\`delete from ${sqlName} where id = \${id}\`);`,
      ]) {
        expect(rulesBroken(file('library/exercises.data.ts', text)), text).toEqual([30]);
      }
    },
  );

  it('lists no allowed removal yet', () => {
    expect(allowedClientRecordRemovals).toEqual([]);
  });

  const removals = [
    ['through the query builder', 'await ctx.tx.delete(trainings).where(eq(trainings.id, id));'],
    [
      'over several lines',
      'await ctx.tx\n  .delete(\n    trainingSets,\n  )\n  .where(condition);',
    ],
    ['with a comment before the table', 'await tx.delete(/* the lines */ trainingLines);'],
    [
      'with a line comment before the table',
      'await tx.delete(\n  // the lines\n  trainingLines,\n);',
    ],
    ['on an optional chain', 'await tx?.delete(schemaVersions);'],
    ['by a quoted method name', "await tx['delete'](trainings);"],
    ['of a table reached through a namespace', 'await tx.delete(schema.trainingLines);'],
    ['of a table reached by a quoted key', "await tx.delete(schema['trainingSets']);"],
    ['of a table reached by a key in double quotes', 'await tx.delete(schema["schemaVersions"]);'],
    [
      'hidden by renaming the table on import',
      "import { trainings as records } from '../db/schema.ts';\nawait tx.delete(records);",
    ],
    [
      'hidden by renaming the table on import, over several lines',
      "import {\n  accounts,\n  trainingSets as sets,\n} from '../db/schema.ts';\nawait tx.delete(sets);",
    ],
    [
      'hidden by renaming the table on import by the name of the api package',
      "import { trainingLines as lines } from '@herstelcoach/api/src/db/schema.ts';\nawait tx.delete(lines);",
    ],
    [
      'hidden by renaming the table in a re-export another file takes',
      "export { trainings as records } from '../db/schema.ts';",
    ],
    [
      'in SQL, with a comment between the words',
      "const statement = 'delete /* all */ from trainings';",
    ],
    [
      'in SQL, with a line comment between the words',
      'const statement = `delete -- all\n from trainings`;',
    ],
    ['in SQL, by truncate', "await pool.query('truncate training_sets');"],
    [
      'in SQL, by truncate table among other tables',
      "const statement = 'TRUNCATE TABLE accounts, trainings';",
    ],
    ['in SQL, by drop table', "const statement = 'drop table if exists public.schema_versions';"],
    [
      'in SQL, by merge',
      "const statement = 'merge into training_lines using x on true when matched then delete';",
    ],
    ['in SQL', "await ctx.tx.execute(sql`delete from training_lines where id = 'x'`);"],
    ['in SQL, in capitals', "await pool.query('DELETE FROM SCHEMA_VERSIONS WHERE id = $1', [id]);"],
    ['in SQL, over two lines', "await pool.query('delete\n  from trainings where id = $1', [id]);"],
    ['in SQL, with its schema', "const statement = 'delete from public.training_sets';"],
    ['in SQL, quoted', 'const statement = \'delete from "public"."trainings"\';'],
    ['in SQL, with only', "const statement = 'delete from only training_lines';"],
    [
      'in SQL, with the table placed in the text',
      `await tx.execute(sql\`delete from \${schema.trainingSets} where id = 'x'\`);`,
    ],
  ] as const;

  it.each(removals)('reports a deletion %s in a file that is not a test', (_how, text) => {
    for (const path of [
      'library/exercises.data.ts',
      'people/clients.service.ts',
      'db/database.ts',
      'db/migrations/0010_more.sql',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text)), path).toEqual([30]);
    }
  });

  it.each(removals)('reports nothing for a deletion %s in a test file', (_how, text) => {
    for (const path of ['library/exercises.data.test.ts', 'library/exercises.data.int.test.ts']) {
      expect(rulesBroken(file(path, text)), path).toEqual([]);
    }
  });

  it('names the file, the line and the deletion', () => {
    expect(
      findSourceViolations([
        file('library/exercises.data.ts', '// first line\nawait tx.delete(trainings);'),
      ]),
    ).toEqual([
      {
        rule: 30,
        path: 'apps/api/src/library/exercises.data.ts',
        detail: 'line 2: deletes from a client record: ".delete(trainings"',
      },
    ]);
  });

  it('reports nothing for a deletion from another table, a longer name, a read or update of a client record, or a delete on a map', () => {
    const text = [
      "import { exercises as libraryExercises, trainings, trainingSets } from '../db/schema.ts';",
      'await tx.delete(exerciseFavourites).where(condition);',
      'await tx.delete(trainingsArchive);',
      'await tx.delete(schema.trainingSetsOld);',
      "await pool.query('delete from public.sign_in_attempts where id = $1', [id]);",
      "const statement = 'delete from trainings_archive';",
      "const other = 'delete from old_training_lines';",
      "const truncated = 'truncate sign_in_attempts';",
      'await tx.select().from(trainings).where(eq(trainingSets.done, true));',
      'await tx.update(trainingSets).set({ done: true });',
      "await pool.query('update training_sets set done = true');",
      "await pool.query('select * from trainings');",
      'holders.delete(holder);',
      'seen.delete(trainingId);',
      '// A training is never deleted, nor are its lines.',
    ].join('\n');

    // The updates break rule 33 in this file, which is not their one writer; rule 30 is silent.
    expect(rulesBroken(file('library/exercises.data.ts', text))).toEqual([33, 33]);
  });

  it('reports a comment that quotes a deletion, as comments are read like code', () => {
    const text = '// Never write: delete from trainings';

    expect(rulesBroken(file('library/exercises.data.ts', text))).toEqual([30]);
  });

  // Known limits of a scan of the text: the grants, which give no DELETE on these tables, are the
  // guard the database enforces. Each case here fails on purpose if the rule starts catching it.
  it.each([
    ['a copy of the table', 'const t = trainings;\nawait tx.delete(t);'],
    ['a rename by destructuring', 'const { trainings: t } = schema;\nawait tx.delete(t);'],
    [
      'a table named by sql.identifier',
      `await tx.execute(sql\`delete from \${sql.identifier('trainings')}\`);`,
    ],
    [
      'a rename in an export of its own, with no from',
      "import { trainings } from '../db/schema.ts';\nexport { trainings as records };",
    ],
  ])('does not catch a deletion through %s', (_how, text) => {
    expect(rulesBroken(file('library/exercises.data.ts', text))).toEqual([]);
  });

  describe('with a removal allowed', () => {
    const allowed = [{ file: 'library/videos.removal.ts', table: 'trainingSets' }] as const;
    const removal = 'await tx.delete(trainingSets);';

    it('reports nothing for the listed file deleting from the listed table', () => {
      expect(clientRecordRemovalsIn(file('library/videos.removal.ts', removal), allowed)).toEqual(
        [],
      );
    });

    it('reports the listed file deleting from another table of the record', () => {
      const text = `${removal}\nawait tx.delete(trainings);`;

      expect(
        clientRecordRemovalsIn(file('library/videos.removal.ts', text), allowed).map(
          ({ detail }) => detail,
        ),
      ).toEqual(['deletes from a client record: ".delete(trainings"']);
    });

    it('reports another file deleting from the listed table', () => {
      expect(clientRecordRemovalsIn(file('library/other.ts', removal), allowed)).toHaveLength(1);
    });

    it('does not take a folder for a file', () => {
      const folder = [{ file: 'library/', table: 'trainingSets' }] as const;

      expect(
        clientRecordRemovalsIn(file('library/videos.removal.ts', removal), folder),
      ).toHaveLength(1);
    });
  });
});

describe('findSourceViolations, on using the table of exercises (rule 32)', () => {
  it('lets the files of library, the one reader in training, the schema, the migrations and the expected grants use it, and no other file', () => {
    expect(schemaFile).toBe('db/schema.ts');
    expect(exercisesTable).toBe('exercises');
    expect(mayUseTheExercisesTable).toEqual([
      'library/',
      'training/exercise-reads.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ]);
  });

  /** The path from the file at `path` under apps/api/src to the schema. */
  const schemaFrom = (path: string): string =>
    path.includes('/')
      ? `${'../'.repeat(path.split('/').length - 1)}db/schema.ts`
      : './db/schema.ts';

  const uses: readonly (readonly [string, (path: string) => string])[] = [
    ['imported', (path) => `import { exercises } from '${schemaFrom(path)}';`],
    [
      'imported beside other tables',
      (path) => `import { accounts, exercises, schemaVersions } from '${schemaFrom(path)}';`,
    ],
    [
      'imported over several lines',
      (path) => `import {\n  accounts,\n  exercises,\n} from '${schemaFrom(path)}';`,
    ],
    [
      'imported under another name',
      (path) => `import { exercises as libraryExercises } from '${schemaFrom(path)}';`,
    ],
    [
      'imported under another name, over several lines',
      (path) => `import {\n  schemaVersions,\n  exercises as rows,\n} from '${schemaFrom(path)}';`,
    ],
    ['imported as a type', (path) => `import type { exercises } from '${schemaFrom(path)}';`],
    [
      'marked as a type in the list',
      (path) => `import { accounts, type exercises } from '${schemaFrom(path)}';`,
    ],
    [
      'imported by the name of the api package',
      () => "import { exercises } from '@herstelcoach/api/src/db/schema.ts';",
    ],
    ['passed on', (path) => `export { exercises } from '${schemaFrom(path)}';`],
    [
      'passed on under another name',
      (path) => `export { exercises as library } from '${schemaFrom(path)}';`,
    ],
    [
      'reached through the schema taken whole',
      (path) =>
        `import * as schema from '${schemaFrom(path)}';\nawait tx.select().from(schema.exercises);`,
    ],
    [
      'reached through the schema taken whole, on an optional chain',
      (path) => `import * as tables from '${schemaFrom(path)}';\nconst t = tables?.exercises;`,
    ],
    [
      'reached through the schema taken whole, by a quoted key',
      (path) => `import * as $db from '${schemaFrom(path)}';\nconst t = $db['exercises'];`,
    ],
    [
      'reached through the schema taken whole as types',
      (path) =>
        `import type * as schema from '${schemaFrom(path)}';\ntype Row = typeof schema.exercises.$inferSelect;`,
    ],
  ];

  it.each(uses)('reports the table %s outside those files', (_how, text) => {
    for (const path of [
      'training/me.service.ts',
      'training/exercise-facts.rules.ts',
      'training/trainings.data.ts',
      'training/a/b.ts',
      'people/clients.service.ts',
      'accounts/accounts.data.ts',
      'db/database.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text(path))), path).toEqual([32]);
    }
  });

  it.each(uses)('reports nothing for the table %s in those files or a test file', (_how, text) => {
    for (const path of [
      'library/exercises.data.ts',
      'library/a/b.ts',
      'training/exercise-reads.data.ts',
      'db/schema.ts',
      'db/migrations/0012_more.sql',
      'db/schema-checks.expected.ts',
      'training/exercise-reads.data.int.test.ts',
      'training/me.service.int.test.ts',
      'people/clients.service.test.ts',
    ]) {
      expect(rulesBroken(file(path, text(path))), path).toEqual([]);
    }
  });

  it('names the file, the rule and the line', () => {
    const text = [
      '// first line',
      "import { exercises as rows } from '../db/schema.ts';",
      "import * as schema from '../db/schema.ts';",
      'const table = schema.exercises;',
    ].join('\n');

    expect(findSourceViolations([file('training/me.service.ts', text)])).toEqual([
      {
        rule: 32,
        path: 'apps/api/src/training/me.service.ts',
        detail: 'line 2: takes exercises of ../db/schema.ts, a table this file may not use',
      },
      {
        rule: 32,
        path: 'apps/api/src/training/me.service.ts',
        detail: 'line 4: reaches exercises of ../db/schema.ts, a table this file may not use',
      },
    ]);
  });

  it('reports nothing for the word alone — a parameter, a field, a name of another file — or another table or a longer name', () => {
    const text = [
      "import { exercisesByIds } from './exercise-reads.data.ts';",
      "import { exercises } from './exercise-names.ts';",
      "import { exerciseFavourites, schemaVersions } from '../db/schema.ts';",
      "import * as schema from '../db/schema.ts';",
      'const favourites = schema.exerciseFavourites;',
      'const older = schema.exercisesArchive;',
      "const keyed = schema['exercisesArchive'];",
      'const mine = other.exercises;',
      'export function settle(exercises: ExerciseMeasures): number {',
      '  const { exercises: known } = input;',
      '  return exercises.size + known.size;',
      '}',
      '// Reads the exercises of the library through its one reader.',
    ].join('\n');

    expect(rulesBroken(file('training/client-schema.rules.ts', text))).toEqual([]);
  });

  // Known limits of a scan of the text, which follows the schema's names and not values made of
  // them. Each case here fails on purpose if the rule starts catching it.
  it.each([
    [
      'the schema taken whole and handed on',
      "import * as schema from '../db/schema.ts';\nconst tables = schema;\nconst t = tables.exercises;",
    ],
    [
      'a rename by destructuring the schema taken whole',
      "import * as schema from '../db/schema.ts';\nconst { exercises: t } = schema;",
    ],
    ['the schema passed on whole', "export * from '../db/schema.ts';"],
  ])('does not catch the table used through %s', (_how, text) => {
    expect(rulesBroken(file('training/me.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on updating the tables of a training (rule 33)', () => {
  it('names three tables of the client record, and lets their one writer, the schema, the migrations and the expected grants update them, and no other file', () => {
    expect(trainingTables).toEqual([
      { identifier: 'trainings', sqlName: 'trainings' },
      { identifier: 'trainingLines', sqlName: 'training_lines' },
      { identifier: 'trainingSets', sqlName: 'training_sets' },
    ]);
    expect(clientRecordTables).toEqual(expect.arrayContaining([...trainingTables]));
    expect(mayUpdateTheTrainingTables).toEqual([
      'training/trainings.data.ts',
      'db/schema.ts',
      'db/migrations/',
      'db/schema-checks.expected.ts',
    ]);
  });

  /** The path from the file at `path` under apps/api/src to the schema. */
  const schemaFrom = (path: string): string =>
    path.includes('/')
      ? `${'../'.repeat(path.split('/').length - 1)}db/schema.ts`
      : './db/schema.ts';

  const updates: readonly (readonly [string, (path: string) => string])[] = [
    [
      'through the query builder',
      () => 'await ctx.tx.update(trainings).set({ note }).where(eq(trainings.id, id));',
    ],
    [
      'over several lines',
      () => 'await ctx.tx\n  .update(\n    trainingSets,\n  )\n  .set({ done: true });',
    ],
    ['with a comment before the table', () => 'await tx.update(/* the lines */ trainingLines);'],
    [
      'with a line comment before the table',
      () => 'await tx.update(\n  // the lines\n  trainingLines,\n).set(values);',
    ],
    ['on an optional chain', () => 'await tx?.update(trainings).set(values);'],
    ['by a quoted method name', () => "await tx['update'](trainingLines).set(values);"],
    ['of a table reached through a namespace', () => 'await tx.update(schema.trainingSets);'],
    ['of a table reached by a quoted key', () => "await tx.update(schema['trainings']);"],
    ['of a table reached by a key in double quotes', () => 'await tx.update(db["trainingSets"]);'],
    [
      'of a table imported under another name',
      (path) =>
        `import { accounts } from '${schemaFrom(path)}';\nimport type { trainings as records } from '${schemaFrom(path)}';\nawait tx.update(records).set(values);`,
    ],
    [
      'of a table imported under another name, over several lines',
      (path) =>
        `import {\n  accounts,\n  trainingSets as sets,\n} from '${schemaFrom(path)}';\nawait tx.update(sets).set(values);`,
    ],
    [
      'of a table imported under another name by the name of the api package',
      () =>
        "import { trainingLines as lines } from '@herstelcoach/api/src/db/schema.ts';\nawait tx.update(lines).set(values);",
    ],
    [
      'by an insert that updates on a conflict',
      () =>
        'await tx.insert(trainings).values(row).onConflictDoUpdate({ target: trainings.id, set: { note } });',
    ],
    [
      'by an insert that updates on a conflict, over several lines',
      () =>
        'await tx\n  .insert(schema.trainingLines)\n  .values(rows)\n  .onConflictDoUpdate({\n    target: [trainingLines.id],\n    set: { effort: 3 },\n  });',
    ],
    [
      'by an insert of a table imported under another name that updates on a conflict',
      (path) =>
        `import { trainingSets as $sets } from '${schemaFrom(path)}';\nawait tx.insert($sets).values(rows).onConflictDoUpdate(change);`,
    ],
    ['in SQL', () => "await ctx.tx.execute(sql`update trainings set note = null where id = 'x'`);"],
    ['in SQL, in capitals', () => "await pool.query('UPDATE TRAINING_SETS SET done = true');"],
    [
      'in SQL, with a comment between the words',
      () => "const statement = 'update /* all */ training_lines set effort = 1';",
    ],
    [
      'in SQL, with a line comment between the words',
      () => 'const statement = `update -- all\n training_lines set effort = 1`;',
    ],
    ['in SQL, over two lines', () => "await pool.query('update\n  trainings set note = $1', [n]);"],
    [
      'in SQL, with its schema',
      () => "const statement = 'update public.training_sets set done = true';",
    ],
    ['in SQL, quoted', () => 'const statement = \'update "public"."trainings" set note = null\';'],
    ['in SQL, with only', () => "const statement = 'update only training_lines set pain = null';"],
    [
      'in SQL, with the table placed in the text',
      () => `await tx.execute(sql\`update \${schema.trainingSets} set done = true\`);`,
    ],
    [
      'in SQL, with a table imported under another name placed in the text',
      (path) =>
        `import { trainingLines as lines } from '${schemaFrom(path)}';\nawait tx.execute(sql\`update \${lines} set effort = 1\`);`,
    ],
    [
      'in SQL, by an insert that updates on a conflict',
      () =>
        "const statement = 'insert into trainings (id, note) values ($1, $2) on conflict (id) do update set note = excluded.note';",
    ],
  ];

  /** The rules `text` breaks at `path`: an import that renames a table also breaks rule 30. */
  const expectedAt = (text: string): number[] =>
    /\bas\s+\$?(?:records|sets|lines)\b/.test(text) ? [30, 33] : [33];

  it.each(updates)('reports an update %s in any other file but a test', (_how, text) => {
    for (const path of [
      'training/me.service.ts',
      'training/trainings.rules.ts',
      'training/updates.data.ts',
      'training/a/trainings.data.ts',
      'library/exercises.data.ts',
      'people/clients.service.ts',
      'db/database.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text(path))), path).toEqual(expectedAt(text(path)));
    }
  });

  it.each(updates)('reports no update %s in those files or a test file', (_how, text) => {
    for (const path of [
      'training/trainings.data.ts',
      'db/schema.ts',
      'db/migrations/0012_more.sql',
      'db/schema-checks.expected.ts',
      'training/trainings.data.int.test.ts',
      'training/me.service.int.test.ts',
      'people/clients.service.test.ts',
    ]) {
      expect(
        rulesBroken(file(path, text(path))).filter((rule) => rule === 33),
        path,
      ).toEqual([]);
    }
  });

  it('names the file, the rule, the line and the update', () => {
    const text = [
      '// first line',
      'await tx.update(trainingLines).set({ effort });',
      "await pool.query('update training_sets set done = true');",
      'await tx.insert(trainings).values(row).onConflictDoUpdate(change);',
    ].join('\n');

    expect(findSourceViolations([file('training/me.service.ts', text)])).toEqual([
      {
        rule: 33,
        path: 'apps/api/src/training/me.service.ts',
        detail: 'line 2: updates a table of a training: ".update(trainingLines"',
      },
      {
        rule: 33,
        path: 'apps/api/src/training/me.service.ts',
        detail: 'line 3: updates a table of a training: "update training_sets"',
      },
      {
        rule: 33,
        path: 'apps/api/src/training/me.service.ts',
        detail: 'line 4: updates a table of a training on a conflict: ".insert(trainings"',
      },
    ]);
  });

  it('reports nothing for a read, an insert, a deletion, an update of another table or a longer name, or an update of a hash', () => {
    const text = [
      'await tx.select().from(trainings).where(eq(trainingSets.done, true));',
      'await tx.insert(trainingSets).values(rows);',
      'await tx.insert(trainings).values(row).onConflictDoNothing();',
      'await tx.insert(clientUpdatesSeen).values(row).onConflictDoUpdate({ target, set });',
      'await tx.update(clientUpdatesSeen).set({ seenAt });',
      'await tx.update(trainingsArchive).set(values);',
      'await tx.update(schema.trainingSetsOld).set(values);',
      "await tx.update(schema['trainingLinesOld']).set(values);",
      "await pool.query('update training_sets_archive set done = true');",
      "await pool.query('update old_trainings set note = null');",
      "await pool.query('select * from trainings for update');",
      "await pool.query('insert into training_sets (id) values ($1)');",
      "await pool.query('insert into client_updates_seen (x) values ($1) on conflict (x) do update set seen_at = $1');",
      'hash.update(trainingId);',
      '// Only the one writer updates a training, its lines or its sets.',
    ].join('\n');

    expect(rulesBroken(file('training/me.service.ts', text))).toEqual([]);
  });

  // Known limits of a scan of the text, which follows the schema's names and not values made of
  // them; the grants let the application role update only the columns an edit changes. Each case
  // here fails on purpose if the rule starts catching it.
  it.each([
    ['a copy of the table', 'const t = trainings;\nawait tx.update(t).set(values);'],
    [
      'a rename by destructuring',
      'const { trainingSets: s } = schema;\nawait tx.update(s).set(values);',
    ],
    [
      'a table named by sql.identifier',
      `await tx.execute(sql\`update \${sql.identifier('trainings')} set note = null\`);`,
    ],
    [
      'an insert whose statement holds a semicolon before its update on a conflict',
      "await tx.insert(trainings).values({ note: 'a;b' }).onConflictDoUpdate(change);",
    ],
    [
      'an insert whose values come from a callback with a body, before its update on a conflict',
      'await tx\n  .insert(trainingSets)\n  .values(rows.flatMap((row) => {\n    const sets = row.sets;\n    return sets;\n  }))\n  .onConflictDoUpdate(change);',
    ],
  ])('does not catch an update through %s', (_how, text) => {
    expect(rulesBroken(file('training/me.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on writing a table that one file alone writes (rule 34)', () => {
  it("names the trajectories and their changes, the organisations, the clients' inactivity days, and the handled marks, and lets each one writer, the schema, the migrations and the expected grants write them, and no other file", () => {
    expect(onlyWriters).toEqual([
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
    ]);
  });

  /** The path from the file at `path` under apps/api/src to the schema. */
  const schemaFrom = (path: string): string =>
    path.includes('/')
      ? `${'../'.repeat(path.split('/').length - 1)}db/schema.ts`
      : './db/schema.ts';

  const writes: readonly (readonly [string, (path: string) => string])[] = [
    ['an insert through the query builder', () => 'await ctx.tx.insert(trajectories).values(row);'],
    [
      'an update through the query builder',
      () => "await ctx.tx.update(trajectoryChanges).set({ toEndDate: '2026-05-01' });",
    ],
    [
      'an insert over several lines',
      () => 'await ctx.tx\n  .insert(\n    trajectoryChanges,\n  )\n  .values(change);',
    ],
    [
      'an update with a comment before the table',
      () => 'await tx.update(/* open */ trajectories);',
    ],
    ['an insert on an optional chain', () => 'await tx?.insert(trajectories).values(row);'],
    ['an update by a quoted method name', () => "await tx['update'](trajectories).set(values);"],
    [
      'an insert of a table reached through a namespace',
      () => 'await tx.insert(schema.trajectoryChanges).values(change);',
    ],
    [
      'an update of a table reached by a quoted key',
      () => "await tx.update(schema['trajectories']).set(values);",
    ],
    [
      'an insert of a table imported under another name',
      (path) =>
        `import { trajectories as stored } from '${schemaFrom(path)}';\nawait tx.insert(stored).values(row);`,
    ],
    [
      'an update of a table imported under another name, over several lines',
      (path) =>
        `import {\n  accounts,\n  trajectoryChanges as changes,\n} from '${schemaFrom(path)}';\nawait tx.update(changes).set(values);`,
    ],
    ['an insert in SQL', () => "await pool.query('insert into trajectories (id) values ($1)');"],
    [
      'an update in SQL, in capitals',
      () => "await pool.query('UPDATE TRAJECTORIES SET ended_at = $1');",
    ],
    [
      'an insert in SQL, with its schema and quoted',
      () => 'const statement = \'insert into "public"."trajectory_changes" (id) values ($1)\';',
    ],
    [
      'an update in SQL, with a comment between the words',
      () => "const statement = 'update /* all */ trajectories set slot = $1';",
    ],
    [
      'an insert in SQL, with the table placed in the text',
      () => `await tx.execute(sql\`insert into \${schema.trajectoryChanges} (id) values (1)\`);`,
    ],
    [
      'an update in SQL, with a table imported under another name placed in the text',
      (path) =>
        `import { trajectories as stored } from '${schemaFrom(path)}';\nawait tx.execute(sql\`update \${stored} set slot = 'current'\`);`,
    ],
  ];

  /** The rules `text` breaks at `path`: an import that renames a table also breaks rule 30. */
  const expectedAt = (text: string): number[] =>
    /\bas\s+(?:stored|changes)\b/.test(text) ? [30, 34] : [34];

  it.each(writes)('reports %s in any other file but a test', (_how, text) => {
    for (const path of [
      'training/trajectories.service.ts',
      'training/trajectories.rules.ts',
      'training/trainings.data.ts',
      'training/a/trajectories.data.ts',
      'library/exercises.data.ts',
      'people/clients.service.ts',
      'db/database.ts',
      'app.ts',
    ]) {
      expect(rulesBroken(file(path, text(path))), path).toEqual(expectedAt(text(path)));
    }
  });

  it.each(writes)('reports no write in those files or a test file: %s', (_how, text) => {
    for (const path of [
      'training/trajectories.data.ts',
      'db/schema.ts',
      'db/migrations/0014_more.sql',
      'db/schema-checks.expected.ts',
      'training/trajectories.data.int.test.ts',
      'library/exercises.data.int.test.ts',
    ]) {
      expect(
        rulesBroken(file(path, text(path))).filter((rule) => rule === 34),
        path,
      ).toEqual([]);
    }
  });

  it('names the file, the rule, the line and the write', () => {
    const text = [
      '// first line',
      'await tx.insert(trajectoryChanges).values(change);',
      "await pool.query('update trajectories set slot = $1');",
    ].join('\n');

    expect(findSourceViolations([file('training/trajectories.service.ts', text)])).toEqual([
      {
        rule: 34,
        path: 'apps/api/src/training/trajectories.service.ts',
        detail:
          'line 2: writes a table that only training/trajectories.data.ts writes: ".insert(trajectoryChanges"',
      },
      {
        rule: 34,
        path: 'apps/api/src/training/trajectories.service.ts',
        detail:
          'line 3: writes a table that only training/trajectories.data.ts writes: "update trajectories"',
      },
    ]);
  });

  it('reports nothing for a read, a lock, a write of another table or a longer name, or an update of a hash', () => {
    const text = [
      'await tx.select().from(trajectories).where(eq(trajectoryChanges.trajectoryId, id));',
      "await tx.select({ id: trajectories.id }).from(trajectories).for('update');",
      'await tx.insert(trajectoriesArchive).values(row);',
      'await tx.update(schema.trajectoryChangesOld).set(values);',
      "await tx.insert(schema['trajectoriesOld']).values(row);",
      "await pool.query('update trajectories_archive set slot = $1');",
      "await pool.query('insert into old_trajectory_changes (id) values ($1)');",
      "await pool.query('select * from trajectories for update');",
      'hash.update(trajectoryId);',
      '// Only the one writer starts, changes or ends a trajectory.',
    ].join('\n');

    expect(rulesBroken(file('training/trajectories.service.ts', text))).toEqual([]);
  });

  describe('on the organisations', () => {
    const organisationWrites: readonly (readonly [string, (path: string) => string])[] = [
      [
        'an update through the query builder',
        () => 'await ctx.tx.update(organisations).set({ inactivityDays: 14 });',
      ],
      [
        'an insert through the query builder',
        () => "await ctx.tx.insert(organisations).values({ name: 'Praktijk' });",
      ],
      [
        'an update of the table reached through a namespace',
        () => 'await tx.update(schema.organisations).set(values);',
      ],
      [
        'an update of the table imported under another name',
        (path) =>
          `import { organisations as practices } from '${schemaFrom(path)}';\nawait tx.update(practices).set(values);`,
      ],
      [
        'an update in SQL',
        () => "await pool.query('update organisations set inactivity_days = $1');",
      ],
      [
        'an insert in SQL, with its schema and quoted',
        () => 'const statement = \'insert into "public"."organisations" (name) values ($1)\';',
      ],
      [
        'an update in SQL, with the table placed in the text',
        () => `await tx.execute(sql\`update \${organisations} set time_zone = 'UTC'\`);`,
      ],
    ];

    it.each(organisationWrites)('reports %s in any other file but a test', (_how, text) => {
      for (const path of [
        'overview/overview.service.ts',
        'overview/practice-settings.routes.ts',
        'accounts/host.service.ts',
        'accounts/accounts.data.ts',
        'accounts/a/organisations.data.ts',
        'db/host-context.ts',
        'training/trajectories.data.ts',
      ]) {
        expect(rulesBroken(file(path, text(path))), path).toEqual([34]);
      }
    });

    it.each(organisationWrites)(
      'reports no write in those files or a test file: %s',
      (_how, text) => {
        for (const path of [
          'accounts/organisations.data.ts',
          'db/schema.ts',
          'db/migrations/0014_more.sql',
          'db/schema-checks.expected.ts',
          'accounts/organisations.data.int.test.ts',
          'overview/practice-settings.routes.int.test.ts',
        ]) {
          expect(
            rulesBroken(file(path, text(path))).filter((rule) => rule === 34),
            path,
          ).toEqual([]);
        }
      },
    );

    it('names the file, the rule, the line and the write', () => {
      const text = [
        '// first line',
        'await tx.update(organisations).set({ inactivityDays: days });',
      ].join('\n');

      expect(findSourceViolations([file('overview/overview.service.ts', text)])).toEqual([
        {
          rule: 34,
          path: 'apps/api/src/overview/overview.service.ts',
          detail:
            'line 2: writes a table that only accounts/organisations.data.ts writes: ".update(organisations"',
        },
      ]);
    });

    it('reports nothing for a read, a write of another table or a longer name', () => {
      const text = [
        'await tx.select({ days: organisations.inactivityDays }).from(organisations);',
        'await tx.update(organisationsArchive).set(values);',
        "await pool.query('update organisations_archive set name = $1');",
        "await pool.query('select inactivity_days from organisations');",
        '// Only the data file of accounts updates the organisations.',
      ].join('\n');

      expect(rulesBroken(file('overview/overview.service.ts', text))).toEqual([]);
    });
  });

  describe("on the clients' inactivity days", () => {
    const daysWrites: readonly (readonly [string, (path: string) => string])[] = [
      [
        'an insert through the query builder that updates on a conflict',
        () =>
          'await ctx.tx\n  .insert(clientInactivityDays)\n  .values(row)\n  .onConflictDoUpdate({ target, set });',
      ],
      [
        'an update through the query builder',
        () => 'await ctx.tx.update(clientInactivityDays).set({ days: null });',
      ],
      [
        'an update of the table reached through a namespace',
        () => 'await tx.update(schema.clientInactivityDays).set(values);',
      ],
      [
        'an insert of the table imported under another name',
        (path) =>
          `import { clientInactivityDays as ownDays } from '${schemaFrom(path)}';\nawait tx.insert(ownDays).values(row);`,
      ],
      [
        'an insert in SQL that updates on a conflict',
        () =>
          "await pool.query('insert into client_inactivity_days (days) values ($1) on conflict (organisation_id, client_account_id) do update set days = excluded.days');",
      ],
      [
        'an update in SQL, in capitals',
        () => "await pool.query('UPDATE CLIENT_INACTIVITY_DAYS SET days = $1');",
      ],
      [
        'an update in SQL, with the table placed in the text',
        () => `await tx.execute(sql\`update \${clientInactivityDays} set days = 14\`);`,
      ],
    ];

    it.each(daysWrites)('reports %s in any other file but a test', (_how, text) => {
      for (const path of [
        'overview/overview.service.ts',
        'overview/overview.routes.ts',
        'overview/handled-marks.data.ts',
        'overview/a/inactivity-days.data.ts',
        'people/clients.service.ts',
        'accounts/organisations.data.ts',
        'training/trajectories.data.ts',
      ]) {
        expect(rulesBroken(file(path, text(path))), path).toEqual([34]);
      }
    });

    it.each(daysWrites)('reports no write in those files or a test file: %s', (_how, text) => {
      for (const path of [
        'overview/inactivity-days.data.ts',
        'db/schema.ts',
        'db/migrations/0014_more.sql',
        'db/schema-checks.expected.ts',
        'overview/inactivity-days.data.int.test.ts',
        'overview/overview.routes.int.test.ts',
      ]) {
        expect(
          rulesBroken(file(path, text(path))).filter((rule) => rule === 34),
          path,
        ).toEqual([]);
      }
    });

    it('names the file, the rule, the line and the write', () => {
      const text = ['// first line', 'await tx.insert(clientInactivityDays).values(row);'].join(
        '\n',
      );

      expect(findSourceViolations([file('overview/overview.service.ts', text)])).toEqual([
        {
          rule: 34,
          path: 'apps/api/src/overview/overview.service.ts',
          detail:
            'line 2: writes a table that only overview/inactivity-days.data.ts writes: ".insert(clientInactivityDays"',
        },
      ]);
    });

    it('reports nothing for a read, a write of another table or a longer name', () => {
      const text = [
        'await tx.select({ days: clientInactivityDays.days }).from(clientInactivityDays);',
        'await tx.update(clientInactivityDaysArchive).set(values);',
        "await pool.query('update client_inactivity_days_archive set days = $1');",
        "await pool.query('select days from client_inactivity_days');",
        "// Only the overview's data file of inactivity days sets a client's days.",
      ].join('\n');

      expect(rulesBroken(file('overview/overview.service.ts', text))).toEqual([]);
    });
  });

  describe('on the handled marks', () => {
    const markWrites: readonly (readonly [string, (path: string) => string])[] = [
      [
        'an insert through the query builder',
        () => 'await ctx.tx.insert(handledMarks).values(row);',
      ],
      [
        'an update through the query builder',
        () => 'await ctx.tx.update(handledMarks).set({ undoneAt: now, undoneBy: id });',
      ],
      [
        'an update of the table reached through a namespace',
        () => 'await tx.update(schema.handledMarks).set(values);',
      ],
      [
        'an insert of the table imported under another name',
        (path) =>
          `import { handledMarks as marks } from '${schemaFrom(path)}';\nawait tx.insert(marks).values(row);`,
      ],
      [
        'an insert in SQL',
        () => "await pool.query('insert into handled_marks (up_to) values ($1)');",
      ],
      [
        'an update in SQL, in capitals',
        () => "await pool.query('UPDATE HANDLED_MARKS SET undone_at = $1, undone_by = $2');",
      ],
      [
        'an update in SQL, with the table placed in the text',
        () => `await tx.execute(sql\`update \${handledMarks} set undone_at = \${now}\`);`,
      ],
    ];

    /** The rules `text` breaks: an import that renames the table, of the record, also breaks rule 30. */
    const markExpectedAt = (text: string): number[] =>
      /\bas\s+marks\b/.test(text) ? [30, 34] : [34];

    it.each(markWrites)('reports %s in any other file but a test', (_how, text) => {
      for (const path of [
        'overview/overview.service.ts',
        'overview/overview.routes.ts',
        'overview/inactivity-days.data.ts',
        'overview/a/handled-marks.data.ts',
        'people/clients.service.ts',
        'training/trajectories.data.ts',
      ]) {
        expect(rulesBroken(file(path, text(path))), path).toEqual(markExpectedAt(text(path)));
      }
    });

    it.each(markWrites)('reports no write in those files or a test file: %s', (_how, text) => {
      for (const path of [
        'overview/handled-marks.data.ts',
        'db/schema.ts',
        'db/migrations/0014_more.sql',
        'db/schema-checks.expected.ts',
        'overview/handled-marks.data.int.test.ts',
        'overview/overview.routes.int.test.ts',
      ]) {
        expect(
          rulesBroken(file(path, text(path))).filter((rule) => rule === 34),
          path,
        ).toEqual([]);
      }
    });

    it('names the file, the rule, the line and the write', () => {
      const text = [
        '// first line',
        'await tx.update(handledMarks).set({ undoneAt: now, undoneBy: id });',
      ].join('\n');

      expect(findSourceViolations([file('overview/overview.service.ts', text)])).toEqual([
        {
          rule: 34,
          path: 'apps/api/src/overview/overview.service.ts',
          detail:
            'line 2: writes a table that only overview/handled-marks.data.ts writes: ".update(handledMarks"',
        },
      ]);
    });

    it('reports nothing for a read, a write of another table or a longer name', () => {
      const text = [
        'await tx.select({ upTo: handledMarks.upTo }).from(handledMarks);',
        "const later = alias(handledMarks, 'later');",
        'await tx.update(handledMarksArchive).set(values);',
        "await pool.query('update handled_marks_archive set undone_at = $1');",
        "await pool.query('select up_to from handled_marks');",
        "// Only the overview's data file of marks marks a client handled or undoes it.",
      ].join('\n');

      expect(rulesBroken(file('overview/overview.service.ts', text))).toEqual([]);
    });
  });

  // Known limits of a scan of the text, which follows the schema's names and not values made of
  // them; the grants and the trigger hold what the database enforces. Each case here fails on
  // purpose if the rule starts catching it.
  it.each([
    ['a copy of the table', 'const t = trajectories;\nawait tx.insert(t).values(row);'],
    [
      'a rename by destructuring',
      'const { trajectoryChanges: c } = schema;\nawait tx.update(c).set(values);',
    ],
    [
      'a table named by sql.identifier',
      `await tx.execute(sql\`update \${sql.identifier('trajectories')} set slot = 'next'\`);`,
    ],
  ])('does not catch a write through %s', (_how, text) => {
    expect(rulesBroken(file('training/trajectories.service.ts', text))).toEqual([]);
  });
});

describe('findSourceViolations, on test files', () => {
  const errors = file('errors.ts', 'export class NotFoundError extends Error {}');

  it.each([
    ['a direction (rule 1)', importing('../accounts/session.ts')],
    ['test support (rule 1)', importing('../../test-support/databases.ts')],
    ['mintOrganisationRef (rule 4)', 'const ref = mintOrganisationRef(id);'],
    ['new OrganisationRef (rule 4)', 'const ref = new OrganisationRef(key, id);'],
    [
      'OrganisationRef as (rule 4)',
      "import { OrganisationRef as Ref } from '../db/organisation-ref.ts';",
    ],
    [
      'organisation-ref.ts taken with * as (rule 4)',
      "import * as ref from '../db/organisation-ref.ts';",
    ],
    [
      'organisation-ref.ts taken with export * (rule 4)',
      "export * from '../db/organisation-ref.ts';",
    ],
    ['the organisation setting (rule 5)', "select current_setting('app.organisation_id', true)"],
    ['import( (rule 6)', "const routes = await import('./routes.ts');"],
    ['as AppPool (rule 7)', 'return pool as AppPool;'],
    ['makeActor (rule 10)', 'const actor = makeActor(fields);'],
    ['as Actor (rule 10)', 'return value as Actor;'],
    ['openHostContext (rule 11)', 'await openHostContext(workerOwnerPool(), run);'],
    ['as HostContext (rule 11)', 'return value as HostContext;'],
    ['hostOrganisationSource (rule 13)', 'const source = await hostOrganisationSource(ctx, id);'],
    ['a statement in a test of a host command (rule 14)', 'await ctx.tx.execute(statement);'],
    ['insertInvitedAccount (rule 15)', 'await insertInvitedAccount(ctx, id, account);'],
    ['checkWithinSlot (rule 12)', "import { checkWithinSlot } from '../accounts/passwords.ts';"],
    ['the hashing library (rule 12)', "import { verify } from '@node-rs/argon2';"],
    ['passwordSlots (rule 12)', 'expect(passwordSlots.inUse).toBe(4);'],
    ['a cast to a scope class (rule 16)', 'const forged = fields as unknown as OwnerScope;'],
    ['a scope class constructed (rule 16)', 'Reflect.construct(OwnerScope, [owner]);'],
    ['a scope class prototype (rule 16)', 'Object.create(ClientTeamScope.prototype);'],
    ['isActiveMember (rule 17)', 'await isActiveMember(ctx, practitioner.id, client.id);'],
    ['a cast to LockedClient (rule 16)', 'const forged = fields as unknown as LockedClient;'],
    ['LockedClient constructed (rule 16)', 'Reflect.construct(LockedClient, [key, id]);'],
    ['a cast to NewClient (rule 16)', 'const forged = fields as unknown as NewClient;'],
    ['NewClient constructed (rule 16)', 'Reflect.construct(NewClient, [key, id]);'],
    ['lockClient (rule 21)', 'const locked = await lockClient(ctx, scope);'],
    [
      'an account function that takes a bare id (rule 22)',
      "import { deactivateAccount, withdraw } from '../accounts/sessions.service.ts';",
    ],
    [
      'a whole file that holds one (rule 22)',
      "import * as data from '../accounts/accounts.data.ts';",
    ],
    ['authorise.ownerChange (rule 19)', 'const scope = authorise.ownerChange(actor, clock);'],
    ['authorise copied (rule 19)', 'const checks = authorise;'],
    ["the actor's owner mark (rule 20)", 'expect(actor.account.isOwner).toBe(true);'],
    ['the database driver as a value (rule 18)', importing('pg')],
    ['the query builder on pg as a value (rule 18)', importing('drizzle-orm/node-postgres')],
    ['the file that appends to the audit log (rule 25)', importing('../audit/audit.data.ts')],
    ["the audit log's table (rule 26)", 'await tx.insert(auditLog).values(entry);'],
    ['a deletion from a client record (rule 30)', 'await tx.delete(trainings);'],
    [
      'a deletion from a client record in SQL (rule 30)',
      "await pool.query('delete from trainings');",
    ],
    ['the table of exercises (rule 32)', "import { exercises } from '../db/schema.ts';"],
    ['an update of a training (rule 33)', 'await tx.update(trainings).set({ note: null });'],
    [
      'an update of a training in SQL (rule 33)',
      "await pool.query('update training_sets set done = true');",
    ],
    ['a write of a trajectory (rule 34)', 'await tx.insert(trajectories).values(row);'],
    ['a write of an organisation (rule 34)', 'await tx.update(organisations).set(values);'],
    [
      "a write of a client's inactivity days (rule 34)",
      'await tx.insert(clientInactivityDays).values(row);',
    ],
    [
      'a write of a trajectory in SQL (rule 34)',
      "await pool.query('update trajectories set slot = $1');",
    ],
  ])('reports nothing for %s', (_what, text) => {
    expect(rulesBroken(file('http/routes.test.ts', text))).toEqual([]);
    expect(rulesBroken(file('http/routes.int.test.ts', text))).toEqual([]);
  });

  it('reports nothing for a test file in a directory the table does not name', () => {
    expect(rulesBroken(file('utils/strings.test.ts', ''))).toEqual([]);
  });

  it.each([
    ['the owner pool (rule 2)', 'http/create-app.int.test.ts', importing('../db/owner-pool.ts'), 2],
    [
      'the application pool in a routes test (rule 3)',
      'http/health.routes.test.ts',
      importing('../db/pool.ts'),
      3,
    ],
    [
      'an error argument (rule 8)',
      'http/routes.test.ts',
      throwing('NotFoundError', 'messageFor(id)'),
      8,
    ],
  ])('reports %s', (_what, path, text, rule) => {
    expect(rulesBroken(errors, file(path, text))).toEqual([rule]);
  });

  describe.each(dynamicImportForms)('loading a module with %s', (_form, form) => {
    it('reports the owner pool (rule 2)', () => {
      const text = form('../db/owner-pool.ts');

      expect(rulesBroken(file('http/create-app.int.test.ts', text))).toEqual([2]);
    });

    it('reports the application pool in a routes test (rule 3)', () => {
      expect(rulesBroken(file('http/health.routes.test.ts', form('../db/pool.ts')))).toEqual([3]);
    });

    it('reports nothing for a module the rules allow', () => {
      const text = form('../db/database.ts');

      expect(rulesBroken(file('http/create-app.test.ts', text))).toEqual([]);
    });
  });

  it.each(['const loaded = await import(path);', 'const actual = await vi.importActual(path);'])(
    'reports nothing for a module named by a value: %s',
    (text) => {
      expect(rulesBroken(file('http/create-app.test.ts', text))).toEqual([]);
    },
  );

  it('reports only the import( itself in a file that is not a test (rule 6)', () => {
    expect(rulesBroken(file('http/create-app.ts', loading('../db/owner-pool.ts')))).toEqual([6]);
  });
});
