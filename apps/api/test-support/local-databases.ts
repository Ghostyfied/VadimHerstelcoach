import { Client, escapeIdentifier, escapeLiteral } from 'pg';
import { applyMigrations, failureCode } from '../src/cli/migrate.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
  CHECK_MEMBER_ROLE,
  CHECK_NOLOGIN_ROLE,
  CHECK_SETTING_ROLE,
  DEFAULT_LOCAL_PORT,
  DEV_DATABASE,
  E2E_DATABASE,
  type Environment,
  LOCAL_HOST,
  LOCAL_PASSWORD,
  localDatabasePort,
  localDatabaseUrl,
  OWNER_ROLE,
  WORKER_DATABASES,
} from './local-settings.ts';

/** The README step that fixes each reason the setup stops, by its heading. */
export const readmeSteps = {
  adminAddress: 'Set DATABASE_ADMIN_URL',
  databasePort: 'Choose the database port',
  startDatabase: 'Start the database',
  superuserPassword: "Give the database's superuser a password",
  localRoles: 'Reset the local database roles',
} as const;

export class SetupStop extends Error {
  readonly step: string;

  constructor(message: string, step: string) {
    super(message);
    this.step = step;
  }
}

export type AdminConnection = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
};

// A non-special URL keeps its host as written, and an IPv6 host in brackets.
const thisMachine = new Map([
  ['localhost', 'localhost'],
  [LOCAL_HOST, LOCAL_HOST],
  ['[::1]', '::1'],
]);

function notThisMachine(): SetupStop {
  return new SetupStop(
    `DATABASE_ADMIN_URL must be a postgres:// address on this machine (localhost, ${LOCAL_HOST} or ::1); the setup connects to no other.`,
    readmeSteps.adminAddress,
  );
}

/**
 * The superuser's login from `DATABASE_ADMIN_URL`, checked before anything connects. The
 * connection is built from the parts checked here, so nothing else in the address can send it
 * elsewhere.
 */
export function adminConnection(env: Environment): AdminConnection {
  const address = env.DATABASE_ADMIN_URL;
  if (!address) {
    throw new SetupStop(
      "DATABASE_ADMIN_URL is not set. It is the address of the database's superuser on this machine.",
      readmeSteps.adminAddress,
    );
  }
  const url = URL.parse(address);
  const host = url === null ? undefined : thisMachine.get(url.hostname);
  if (url === null || host === undefined || !/^postgres(ql)?:$/.test(url.protocol)) {
    throw notThisMachine();
  }
  let localPort: number;
  try {
    localPort = localDatabasePort(env);
  } catch (error) {
    throw new SetupStop(error instanceof Error ? error.message : '', readmeSteps.databasePort);
  }
  const port = url.port === '' ? DEFAULT_LOCAL_PORT : Number(url.port);
  if (port !== localPort) {
    throw new SetupStop(
      `DATABASE_ADMIN_URL names port ${port}, but the databases are looked for on port ${localPort}, ` +
        `which LOCAL_DATABASE_PORT gives (${DEFAULT_LOCAL_PORT} when it is not set). Make the two the same.`,
      readmeSteps.databasePort,
    );
  }
  try {
    return {
      host,
      port,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)) || 'postgres',
    };
  } catch {
    throw notThisMachine();
  }
}

// PostgreSQL's class 28, a refused login: a wrong password, or no rule that lets the login in.
const refusedLogin = new Set(['28P01', '28000']);

export function stopForConnectionFailure(error: unknown, port: number): SetupStop | undefined {
  const codes = [failureCode(error)];
  if (error instanceof AggregateError) {
    codes.push(...error.errors.map(failureCode));
  }
  if (codes.includes('ECONNREFUSED')) {
    return new SetupStop(
      `Nothing answers on port ${port} of this machine: the database is not running, or listens on another port.`,
      readmeSteps.startDatabase,
    );
  }
  if (codes.some((code) => refusedLogin.has(code))) {
    return new SetupStop(
      'The database refused the login in DATABASE_ADMIN_URL: its user name or password is wrong.',
      readmeSteps.superuserPassword,
    );
  }
  return undefined;
}

export type RoleAttributes = {
  rolsuper: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolcanlogin: boolean;
  rolreplication: boolean;
  rolbypassrls: boolean;
  member_of_a_role: boolean;
  has_members: boolean;
  granted_a_membership: boolean;
  owns_objects: boolean;
};

const roleAsMade: RoleAttributes = {
  rolsuper: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolcanlogin: true,
  rolreplication: false,
  rolbypassrls: false,
  member_of_a_role: false,
  has_members: false,
  granted_a_membership: false,
  owns_objects: false,
};

const roleOptions = 'login nosuperuser nocreaterole nocreatedb noreplication nobypassrls';

const differences: Record<keyof RoleAttributes, string> = {
  rolsuper: 'is a superuser',
  rolcreaterole: 'may create roles',
  rolcreatedb: 'may create databases',
  rolcanlogin: 'may not log in',
  rolreplication: 'may replicate',
  rolbypassrls: 'bypasses row-level security',
  member_of_a_role: 'is a member of another role',
  has_members: 'has other roles as members',
  granted_a_membership: 'has granted a role membership',
  owns_objects: 'owns database objects',
};

function roleStop(role: string, found: readonly string[]): SetupStop | undefined {
  if (found.length === 0) {
    return undefined;
  }
  return new SetupStop(
    `The role ${role} already exists and ${found.join(', ')}, unlike the role the setup makes.`,
    readmeSteps.localRoles,
  );
}

export function existingRoleStop(role: string, attributes: RoleAttributes): SetupStop | undefined {
  return roleStop(
    role,
    (Object.keys(roleAsMade) as (keyof RoleAttributes)[])
      .filter((attribute) => attributes[attribute] !== roleAsMade[attribute])
      .map((attribute) => differences[attribute]),
  );
}

export type CheckRoleState = {
  rolsuper: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolcanlogin: boolean;
  rolreplication: boolean;
  rolbypassrls: boolean;
  owns_objects: boolean;
  /** The roles it is a member of, by name, sorted. */
  member_of: readonly string[];
  /** The roles that are its members, by name, sorted. */
  members: readonly string[];
  /** Its role-level settings as `name=value`, sorted. */
  settings: readonly string[];
};

type CheckRoleFlag = Exclude<keyof CheckRoleState, 'member_of' | 'members' | 'settings'>;

const checkRoleFlags: Record<CheckRoleFlag, string> = {
  rolsuper: differences.rolsuper,
  rolcreaterole: differences.rolcreaterole,
  rolcreatedb: differences.rolcreatedb,
  rolcanlogin: 'may log in',
  rolreplication: differences.rolreplication,
  rolbypassrls: differences.rolbypassrls,
  owns_objects: differences.owns_objects,
};

/** The setting role's one role-level setting. */
const checkSetting = { name: 'application_name', value: 'herstelcoach-check' };

/** What sets each check role apart: its memberships and settings. None of them may do more. */
const checkRolesAsMade: Record<
  string,
  Pick<CheckRoleState, 'member_of' | 'members' | 'settings'>
> = {
  [CHECK_NOLOGIN_ROLE]: { member_of: [], members: [CHECK_MEMBER_ROLE], settings: [] },
  [CHECK_MEMBER_ROLE]: { member_of: [CHECK_NOLOGIN_ROLE], members: [], settings: [] },
  [CHECK_SETTING_ROLE]: {
    member_of: [],
    members: [],
    settings: [`${checkSetting.name}=${checkSetting.value}`],
  },
};

function sameNames(found: readonly string[], expected: readonly string[]): boolean {
  return found.length === expected.length && found.every((name, at) => name === expected[at]);
}

function namesOr(names: readonly string[], none: string, some: string): string {
  return names.length === 0 ? none : `${some} ${names.join(', ')}`;
}

export function existingCheckRoleStop(role: string, state: CheckRoleState): SetupStop | undefined {
  const asMade = checkRolesAsMade[role];
  if (asMade === undefined) {
    throw new Error(`${role} is not one of the check roles.`);
  }
  const found = (Object.keys(checkRoleFlags) as CheckRoleFlag[])
    .filter((flag) => state[flag])
    .map((flag) => checkRoleFlags[flag]);
  if (!sameNames(state.member_of, asMade.member_of)) {
    found.push(namesOr(state.member_of, 'is a member of no role', 'is a member of'));
  }
  if (!sameNames(state.members, asMade.members)) {
    found.push(namesOr(state.members, 'has no members', 'has the members'));
  }
  if (!sameNames(state.settings, asMade.settings)) {
    found.push(namesOr(state.settings, 'has no role-level setting', 'has the role-level settings'));
  }
  return roleStop(role, found);
}

async function prepareRole(client: Client, role: string): Promise<void> {
  const { rows } = await client.query<RoleAttributes>(
    `select rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls,
            exists (select 1 from pg_auth_members m where m.member = r.oid) as member_of_a_role,
            exists (select 1 from pg_auth_members m where m.roleid = r.oid) as has_members,
            exists (select 1 from pg_auth_members m where m.grantor = r.oid) as granted_a_membership,
            exists (select 1 from pg_shdepend d
                     where d.refclassid = 'pg_authid'::regclass and d.refobjid = r.oid
                       and d.deptype = 'o') as owns_objects
       from pg_roles r where r.rolname = $1`,
    [role],
  );
  // The owner role owns the databases and their tables once the setup has run.
  const existing =
    rows[0] !== undefined && role === OWNER_ROLE ? { ...rows[0], owns_objects: false } : rows[0];
  const password = escapeLiteral(LOCAL_PASSWORD);
  if (existing === undefined) {
    await client.query(`create role ${escapeIdentifier(role)} ${roleOptions} password ${password}`);
    return;
  }
  const stop = existingRoleStop(role, existing);
  if (stop !== undefined) {
    throw stop;
  }
  await client.query(`alter role ${escapeIdentifier(role)} password ${password}`);
}

async function prepareDatabase(client: Client, database: string): Promise<void> {
  const { rows } = await client.query<{ owner: string }>(
    'select pg_get_userbyid(datdba) as owner from pg_database where datname = $1',
    [database],
  );
  const existing = rows[0];
  if (existing === undefined) {
    await client.query(
      `create database ${escapeIdentifier(database)} owner ${escapeIdentifier(OWNER_ROLE)}`,
    );
  } else if (existing.owner !== OWNER_ROLE) {
    throw new SetupStop(
      `The database ${database} already exists and is owned by ${existing.owner}, not by ` +
        `${OWNER_ROLE}, as the databases the setup makes are.`,
      readmeSteps.localRoles,
    );
  }
}

/**
 * The backup test's three roles that cannot log in, each made when it is missing and otherwise
 * left as it is. Each is made with its membership or setting in one transaction. Then each is
 * held to the role the setup makes, so that a role of the same name made otherwise stops the setup.
 */
async function prepareCheckRoles(client: Client): Promise<void> {
  const options = 'nologin nosuperuser nocreaterole nocreatedb noreplication nobypassrls';
  const made: Record<string, string[]> = {
    [CHECK_NOLOGIN_ROLE]: [`create role ${escapeIdentifier(CHECK_NOLOGIN_ROLE)} ${options}`],
    [CHECK_MEMBER_ROLE]: [
      `create role ${escapeIdentifier(CHECK_MEMBER_ROLE)} ${options} ` +
        `in role ${escapeIdentifier(CHECK_NOLOGIN_ROLE)}`,
    ],
    [CHECK_SETTING_ROLE]: [
      `create role ${escapeIdentifier(CHECK_SETTING_ROLE)} ${options}`,
      `alter role ${escapeIdentifier(CHECK_SETTING_ROLE)} set ${checkSetting.name} = ${escapeLiteral(checkSetting.value)}`,
    ],
  };
  for (const [role, statements] of Object.entries(made)) {
    const { rowCount } = await client.query('select 1 from pg_roles where rolname = $1', [role]);
    if (rowCount !== 0) {
      continue;
    }
    await client.query('begin');
    try {
      for (const statement of statements) {
        await client.query(statement);
      }
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  }
  for (const role of Object.keys(made)) {
    const { rows } = await client.query<CheckRoleState>(
      `select rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls,
              exists (select 1 from pg_shdepend d
                       where d.refclassid = 'pg_authid'::regclass and d.refobjid = r.oid
                         and d.deptype = 'o') as owns_objects,
              array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.roleid
                     where m.member = r.oid order by 1) as member_of,
              array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.member
                     where m.roleid = r.oid order by 1) as members,
              array(select setting from pg_db_role_setting s, unnest(s.setconfig) as setting
                     where s.setrole = r.oid order by 1) as settings
         from pg_roles r where r.rolname = $1`,
      [role],
    );
    const stop = rows[0] === undefined ? undefined : existingCheckRoleStop(role, rows[0]);
    if (stop !== undefined) {
      throw stop;
    }
  }
}

/**
 * Takes the right to make temporary tables from `PUBLIC` on `database`, as the owner role, which
 * owns the database and keeps the right itself.
 */
async function revokeTemporary(database: string, env: Environment): Promise<void> {
  const client = new Client({ connectionString: localDatabaseUrl(OWNER_ROLE, database, env) });
  client.on('error', () => {});
  await client.connect();
  try {
    await client.query(`revoke temporary on database ${escapeIdentifier(database)} from public`);
  } finally {
    await client.end();
  }
}

async function connectAsAdmin(connection: AdminConnection): Promise<Client> {
  const client = new Client(connection);
  client.on('error', () => {});
  await client.connect();
  return client;
}

type Target = {
  /** The databases the setup makes and migrates. */
  migrated: readonly string[];
  /** The databases the setup makes and leaves empty. */
  empty: readonly string[];
  checkRoles: boolean;
};

function targetOf(target: 'test' | 'dev', devDatabase: string): Target {
  return target === 'test'
    ? {
        migrated: [...WORKER_DATABASES, E2E_DATABASE],
        empty: [BACKUP_SOURCE_DATABASE, BACKUP_TARGET_DATABASE],
        checkRoles: true,
      }
    : { migrated: [devDatabase], empty: [], checkRoles: false };
}

/**
 * Creates the two roles and the databases of `target` as the superuser, migrates the databases
 * that need it and revokes `TEMPORARY` from `PUBLIC` on every one of them, as the owner role.
 * For `test` it also makes the backup test's two empty databases and three check roles. The
 * `dev` target's database is `devDatabase`, which only a test changes. Prints why it stopped,
 * never an address or a database's message.
 */
export async function runDatabaseSetup(
  target: string | undefined,
  env: Environment,
  connect: (connection: AdminConnection) => Promise<Client> = connectAsAdmin,
  devDatabase: string = DEV_DATABASE,
): Promise<number> {
  if (target !== 'test' && target !== 'dev') {
    process.stderr.write('Name the databases to prepare: test or dev.\n');
    return 1;
  }
  const { migrated, empty, checkRoles } = targetOf(target, devDatabase);
  const databases = [...migrated, ...empty];
  let client: Client | undefined;
  try {
    const connection = adminConnection(env);
    try {
      client = await connect(connection);
    } catch (error) {
      throw stopForConnectionFailure(error, connection.port) ?? error;
    }
    const { rows } = await client.query<{ rolsuper: boolean }>(
      'select rolsuper from pg_roles where rolname = current_user',
    );
    if (rows[0]?.rolsuper !== true) {
      throw new SetupStop(
        "The login in DATABASE_ADMIN_URL may not create roles: it must be the database's superuser.",
        readmeSteps.adminAddress,
      );
    }
    for (const role of [OWNER_ROLE, APPLICATION_ROLE]) {
      await prepareRole(client, role);
    }
    if (checkRoles) {
      await prepareCheckRoles(client);
    }
    for (const database of databases) {
      await prepareDatabase(client, database);
    }
    for (const database of migrated) {
      await applyMigrations(localDatabaseUrl(OWNER_ROLE, database, env));
    }
    for (const database of databases) {
      await revokeTemporary(database, env);
    }
  } catch (error) {
    process.stderr.write(
      error instanceof SetupStop
        ? `Database setup stopped: ${error.message} See the README, step "${error.step}".\n`
        : `Database setup failed with error code ${failureCode(error)}.\n`,
    );
    return 1;
  } finally {
    await client?.end().catch(() => {});
  }
  process.stdout.write(`Databases ready: ${databases.join(', ')}.\n`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await runDatabaseSetup(process.argv[2], process.env);
}
