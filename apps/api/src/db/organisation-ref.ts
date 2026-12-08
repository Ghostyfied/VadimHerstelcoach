const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Known to this file only, so nothing else can pass the constructor's check.
const mintKey = Symbol('mintOrganisationRef');

// The class has no public way in or out; these two reach its private parts for the functions
// below.
let make: (id: string) => OrganisationRef;
let idOf: (value: unknown) => string | undefined;

/**
 * An organisation's id that only this file makes. The private field is what is checked, so no
 * other object, not even one made from this class's prototype, can stand in for one; and the
 * constructor refuses every caller but `mintOrganisationRef`, also at run time.
 */
export class OrganisationRef {
  readonly #id: string;

  private constructor(key: symbol, id: string) {
    if (key !== mintKey) {
      throw new Error('Only mintOrganisationRef makes an organisation reference.');
    }
    if (!uuidPattern.test(id)) {
      throw new Error('An organisation reference needs a UUID.');
    }
    this.#id = id;
  }

  static {
    make = (id) => new OrganisationRef(mintKey, id);
    idOf = (value) =>
      typeof value === 'object' && value !== null && #id in value ? value.#id : undefined;
  }
}

/** The one way to make an `OrganisationRef`; throws for anything that is not a UUID. */
export function mintOrganisationRef(id: string): OrganisationRef {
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
