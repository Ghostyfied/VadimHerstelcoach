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

export const expectedSchema: ExpectedSchema = {
  exceptions: [],
  tableGrants: { organisations: ['SELECT'] },
  columnGrants: {},
  functions: [],
};
