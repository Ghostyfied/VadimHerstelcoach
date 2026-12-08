const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let make: (id: string) => OrganisationRef;
let idOf: (value: unknown) => string | undefined;

/**
 * An organisation's id that only this file makes. The private field is what is checked, so no
 * other object, not even one made from this class's prototype, can stand in for one.
 */
export class OrganisationRef {
  readonly #id: string;

  private constructor(id: string) {
    this.#id = id;
  }

  static {
    make = (id) => new OrganisationRef(id);
    idOf = (value) =>
      typeof value === 'object' && value !== null && #id in value ? value.#id : undefined;
  }
}

/** The one way to make an `OrganisationRef`; throws for anything that is not a UUID. */
export function mintOrganisationRef(id: string): OrganisationRef {
  if (!uuidPattern.test(id)) {
    throw new Error('An organisation reference needs a UUID.');
  }
  return make(id);
}

/** The id an `OrganisationRef` carries; throws for any other value. */
export function organisationIdOf(value: unknown): string {
  const id = idOf(value);
  if (id === undefined) {
    throw new Error('Not an OrganisationRef.');
  }
  return id;
}
