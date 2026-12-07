import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  type PgPolicy,
  pgPolicy,
  pgRole,
  pgTable,
  text,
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

export const organisations = pgTable(
  'organisations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    timeZone: text('time_zone').notNull().default('Europe/Amsterdam'),
  },
  (table) => [isolationPolicy('organisations_isolation', table.id)],
).enableRLS();
