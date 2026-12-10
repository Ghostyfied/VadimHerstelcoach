import { describe, expect, it } from 'vitest';
import { createOwnerPool } from '../db/owner-pool.ts';

describe('createOwnerPool', () => {
  it('handles an error on an idle connection, so the process does not end on it', async () => {
    const pool = createOwnerPool('postgres://herstelcoach_owner:x@127.0.0.1:1/none');

    expect(pool.listenerCount('error')).toBe(1);
    expect(() => pool.emit('error', new Error('connection lost'))).not.toThrow();

    await pool.end();
  });
});
