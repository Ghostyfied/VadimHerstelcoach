import { describe, expect, it } from 'vitest';
import { mintOrganisationRef, OrganisationRef, organisationIdOf } from './organisation-ref.ts';

const id = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

describe('mintOrganisationRef', () => {
  it('returns an OrganisationRef that carries the id it was given', () => {
    const ref = mintOrganisationRef(id);

    expect(ref).toBeInstanceOf(OrganisationRef);
    expect(organisationIdOf(ref)).toBe(id);
  });

  it('takes a UUID written in capitals', () => {
    expect(organisationIdOf(mintOrganisationRef(id.toUpperCase()))).toBe(id.toUpperCase());
  });

  it.each([
    ['an empty string', ''],
    ['a word', 'organisation'],
    ['a number', '42'],
    ['a UUID without hyphens', id.replaceAll('-', '')],
    ['a UUID in braces', `{${id}}`],
    ['a UUID with a character too many', `${id}0`],
    ['a UUID with a character too few', id.slice(0, -1)],
    ['a UUID followed by a line break', `${id}\n`],
    ['a UUID with a letter beyond f', id.replace('3f', '3g')],
    ['a UUID followed by a statement', `${id}'; select 1; --`],
  ])('throws for %s', (_kind, value) => {
    expect(() => mintOrganisationRef(value)).toThrow('An organisation reference needs a UUID.');
  });
});

describe('OrganisationRef', () => {
  const otherId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  it.each([
    ['the class', () => OrganisationRef],
    ['the constructor of a reference already made', () => mintOrganisationRef(id).constructor],
  ])('cannot be made by constructing %s, with or without a UUID', (_kind, classOf) => {
    expect(() => Reflect.construct(classOf(), [otherId])).toThrow(
      'Only mintOrganisationRef makes an organisation reference.',
    );
    expect(() => Reflect.construct(classOf(), ['x'])).toThrow(
      'Only mintOrganisationRef makes an organisation reference.',
    );
    expect(() => Reflect.construct(classOf(), [])).toThrow(
      'Only mintOrganisationRef makes an organisation reference.',
    );
  });
});

describe('organisationIdOf', () => {
  it.each([
    ['a plain object with an id', { id }],
    ['a bare string', id],
    ['an object made from the class prototype', Object.create(OrganisationRef.prototype)],
    ['nothing', undefined],
    ['null', null],
  ])('refuses %s', (_kind, value) => {
    expect(() => organisationIdOf(value)).toThrow('Not an OrganisationRef.');
  });
});
