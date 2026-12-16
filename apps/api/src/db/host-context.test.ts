import { describe, expect, it } from 'vitest';
import type { OrganisationContext } from './database.ts';
import { HostContext, hostOrganisationSource } from './host-context.ts';

const organisationId = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

/** An object with a `tx` that fails the test when it is read: the refusal must come first. */
function untouchable(): { readonly tx: never } {
  return {
    get tx(): never {
      throw new Error('The transaction was reached.');
    },
  };
}

describe('hostOrganisationSource, given what is not a host context', () => {
  it.each([
    ['an object with a tx, cast to the type', () => untouchable() as unknown as HostContext],
    [
      'an object made from the class prototype',
      () => Object.create(HostContext.prototype) as HostContext,
    ],
    ['nothing', () => undefined as unknown as HostContext],
    ['null', () => null as unknown as HostContext],
  ])('refuses %s with a fixed text, before any statement', async (_what, made) => {
    await expect(hostOrganisationSource(made(), organisationId)).rejects.toThrow(
      'Only a host context is given a source for an organisation.',
    );
  });

  it('is refused by the compiler for an organisation context', () => {
    const misuse = (ctx: OrganisationContext) =>
      // @ts-expect-error -- an organisation context is not a host context
      hostOrganisationSource(ctx, organisationId);

    expect(misuse).toBeTypeOf('function');
  });
});
