// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { teamTrainingAddress } from './team-training-address.ts';

describe('teamTrainingAddress', () => {
  it('is the router’s clients/:clientId/trainings/:trainingId, each id one part of the address', () => {
    expect(teamTrainingAddress('c1', 't1')).toBe('/clients/c1/trainings/t1');
    expect(teamTrainingAddress('a/b?c#d', 'e/f')).toBe('/clients/a%2Fb%3Fc%23d/trainings/e%2Ff');
  });

  it('imports nothing, so the panels that link to the page and the page itself can all import it', () => {
    const source = readFileSync(join(import.meta.dirname, 'team-training-address.ts'), 'utf8');

    expect(source).not.toMatch(/^\s*(import|export\s+[^;]*\sfrom)\s/m);
  });
});
