import { describe, expect, it } from 'vitest';
import { workerDatabaseName } from './databases.ts';

describe('workerDatabaseName', () => {
  it.each([
    ['1', 'herstelcoach_test_1'],
    ['2', 'herstelcoach_test_2'],
    ['3', 'herstelcoach_test_3'],
    ['4', 'herstelcoach_test_4'],
  ])('gives pool id %s the database %s', (poolId, database) => {
    expect(workerDatabaseName(poolId)).toBe(database);
  });

  it('says to run the tests through Vitest when there is no pool id', () => {
    expect(() => workerDatabaseName(undefined)).toThrow(
      /no test worker number.*run the integration tests with `pnpm test`/i,
    );
  });

  it('says to keep the run at four workers for pool id 5', () => {
    expect(() => workerDatabaseName('5')).toThrow(
      /test worker 5 has no database.*four workers.*maxWorkers/i,
    );
  });

  it.each(['0', '', 'x', '1.5', '01'])('refuses the pool id %j', (poolId) => {
    expect(() => workerDatabaseName(poolId)).toThrow(/has no database/);
  });
});
