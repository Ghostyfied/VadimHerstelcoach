import { afterAll, beforeEach } from 'vitest';
import { closeWorkerConnections, emptyTables } from './databases.ts';

beforeEach(async () => {
  await emptyTables();
});

afterAll(async () => {
  await closeWorkerConnections();
});
