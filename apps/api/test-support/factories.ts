import { drizzle } from 'drizzle-orm/node-postgres';
import { organisations } from '../src/db/schema.ts';
import { workerOwnerPool } from './databases.ts';

export type Organisation = typeof organisations.$inferSelect;

/** Inserts an organisation through the owner role and returns the inserted row. */
export async function makeOrganisation(
  fields: Partial<typeof organisations.$inferInsert> = {},
): Promise<Organisation> {
  const [organisation] = await drizzle({ client: workerOwnerPool() })
    .insert(organisations)
    .values({ name: 'Fysiopraktijk Proefstad', ...fields })
    .returning();
  if (organisation === undefined) {
    throw new Error('The insert returned no organisation.');
  }
  return organisation;
}
