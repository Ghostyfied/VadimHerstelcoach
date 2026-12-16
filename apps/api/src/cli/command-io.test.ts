import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  activeOwnerAddress,
  addressRefused,
  nameRefused,
  noOrganisation,
  organisationExists,
  organisationNameRefused,
  ownerNotRecoverable,
  severalOrganisations,
} from '../accounts/host.service.ts';
import {
  ConflictError,
  EmailUnavailableError,
  InvalidInputError,
  NotFoundError,
} from '../errors.ts';
import { failureLine, notSentLog, readOptions } from './command-io.ts';

// node-postgres rejects a failed statement with its DatabaseError, whose `code` is PostgreSQL's
// SQLSTATE (https://www.postgresql.org/docs/16/errcodes-appendix.html), and whose detail can hold
// a row's values; drizzle wraps it with the statement and its parameters in its own message.
function databaseFailure(): DrizzleQueryError {
  const error = new DatabaseError(
    'duplicate key value violates unique constraint "accounts_one_owner"',
    0,
    'error',
  );
  error.code = '23505';
  error.detail = 'Key (email)=(marker-address@example.test) already exists.';
  return new DrizzleQueryError(
    'insert into "accounts" ("email", "name") values ($1, $2)',
    ['marker-address@example.test', 'Marker Name'],
    error,
  );
}

describe('readOptions', () => {
  const names = ['org', 'email'] as const;

  it('reads each option given, in either form, and leaves out what was not given', () => {
    expect(readOptions(['--org', 'Praktijk Een', '--email=olga@example.test'], names)).toEqual({
      org: 'Praktijk Een',
      email: 'olga@example.test',
    });
    expect(readOptions(['--email', 'olga@example.test'], names)).toEqual({
      email: 'olga@example.test',
    });
    expect(readOptions([], names)).toEqual({});
  });

  it('takes a value that starts with a dash only in the form with an equals sign', () => {
    expect(readOptions(['--org=-- ..'], names)).toEqual({ org: '-- ..' });
    expect(readOptions(['--org', '-- ..'], names)).toBeUndefined();
    expect(readOptions(['--org', '-x'], names)).toBeUndefined();
  });

  it.each([
    ['an option it does not know', ['--org', 'x', '--role', 'physio']],
    ['an option given twice', ['--email', 'a@example.test', '--email', 'b@example.test']],
    ['an option without its value', ['--org']],
    ['an option whose value is another option', ['--org', '--email', 'a@example.test']],
    ['an empty value', ['--org=']],
    ['a blank value', ['--org', '   ']],
    ['a word that is no option', ['Praktijk']],
    ['a word after the end of the options', ['--', '--org', 'x']],
    ['a short option', ['-o', 'x']],
  ])('refuses %s', (_what, args) => {
    expect(readOptions(args, names)).toBeUndefined();
  });
});

describe('failureLine', () => {
  it.each([
    [new ConflictError(organisationExists), 'an organisation already exists'],
    [new ConflictError(noOrganisation), 'no organisation exists'],
    [new ConflictError(severalOrganisations), 'more than one organisation'],
    [new ConflictError(ownerNotRecoverable), 'neither invited nor active'],
    [new ConflictError(activeOwnerAddress), 'cannot be corrected'],
    [new InvalidInputError(addressRefused), 'the email address was refused'],
    [new InvalidInputError(nameRefused), "the owner's name was refused"],
    [new InvalidInputError(organisationNameRefused), "the organisation's name was refused"],
    [new EmailUnavailableError('The address is not available.'), 'cannot be used'],
  ])('says, for a refusal of the services, that nothing changed and why: %s', (error, words) => {
    const line = failureLine(error);

    expect(line.startsWith('Nothing changed: ')).toBe(true);
    expect(line.toLowerCase()).toContain(words.toLowerCase());
    expect(line).not.toContain('\n');
  });

  it("tells a refused address, a refused name and a refused organisation's name apart, though all three are invalid_input", () => {
    const address = failureLine(new InvalidInputError(addressRefused));
    const name = failureLine(new InvalidInputError(nameRefused));
    const organisation = failureLine(new InvalidInputError(organisationNameRefused));

    expect(address).toContain('email address');
    expect(address).not.toContain('name');
    expect(name).toContain("owner's name");
    expect(name).not.toContain('address');
    expect(organisation).toContain("organisation's name");
    expect(organisation).not.toContain('owner');
  });

  it("names another refusal of the server's set by its code alone, whatever its text", () => {
    expect(failureLine(new NotFoundError('No such account.'))).toBe(
      'Nothing changed: refused with not_found.',
    );
    expect(failureLine(new ConflictError('Marker text of another refusal.'))).toBe(
      'Nothing changed: refused with conflict.',
    );
  });

  it('says nothing of a plain error whose text is that of a refusal', () => {
    expect(failureLine(new Error(organisationExists))).toBe('Failed with Error.');
  });

  it("prints of a database error the class and the database's code, and nothing of its message, statement, values or detail", () => {
    const line = failureLine(databaseFailure());

    expect(line).toBe('Failed with DrizzleQueryError, code 23505.');
    for (const marker of ['marker-address', 'Marker Name', 'accounts_one_owner', 'insert', 'Key']) {
      expect(line).not.toContain(marker);
    }
  });

  it('prints of a connection error its class and code, and of anything else its class alone', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    });

    expect(failureLine(refused)).toBe('Failed with Error, code ECONNREFUSED.');
    expect(failureLine(new TypeError('marker message'))).toBe('Failed with TypeError.');
    expect(failureLine('marker text')).toBe('Failed with string.');
  });
});

describe('notSentLog', () => {
  it('says why an email was not sent by the class and code the mailer logged, or nothing when it logged none', () => {
    const quiet = notSentLog();
    expect(quiet.reason()).toBe('');

    const logged = notSentLog();
    logged.log({
      event: 'email not sent',
      template: 'invitation',
      error: 'Error',
      code: 'ENOTDIR',
    });
    expect(logged.reason()).toBe(' (Error, code ENOTDIR)');

    const withoutCode = notSentLog();
    withoutCode.log({
      event: 'email not sent',
      template: 'invitation',
      error: 'AddressRefusedError',
    });
    expect(withoutCode.reason()).toBe(' (AddressRefusedError)');
  });
});
