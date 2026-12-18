// Helpers for the tests of the shared schemas. Not exported from the package.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

/** A distinct id in the database's own form for each number. */
export function id(n: number): string {
  return `7c9e6679-7425-40de-944b-${n.toString(16).padStart(12, '0')}`;
}

export type Path = (string | number)[];
export type Node = Record<string | number, unknown>;

/** The object at `path` in `value`. */
export function at(value: unknown, path: Path): Node {
  return path.reduce<unknown>((target, step) => (target as Node)[step], value) as Node;
}

/** The path of every object in a value, the value itself first. */
export function objectPaths(value: unknown, path: Path = []): Path[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => objectPaths(item, [...path, index]));
  }
  if (typeof value === 'object' && value !== null) {
    return [path, ...Object.entries(value).flatMap(([k, v]) => objectPaths(v, [...path, k]))];
  }
  return [];
}

/** Each key of each object in a value: its dotted name, the object's path and the key. */
export function keyPaths(value: unknown): [string, Path, string][] {
  return objectPaths(value).flatMap((path) =>
    Object.keys(at(value, path)).map((key): [string, Path, string] => [
      [...path, key].join('.'),
      path,
      key,
    ]),
  );
}

/** A deep copy of `value` with `change` made to the object at `path`. */
export function changedAt(value: unknown, path: Path, change: (target: Node) => void): unknown {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  change(at(copy, path));
  return copy;
}

/** The bytes of `text` in UTF-8: each byte is one `%XX` of its percent-encoding, or one character. */
export function utf8Bytes(text: string): number {
  return encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, '_').length;
}

/** The server's limit on a request body, and the room each largest body must leave under it. */
export const BODY_LIMIT_BYTES = 102_400;
export const MARGIN_BYTES = 20_000;

/** A schema's name, a body of its documented shape, and the paths of every id and key in it. */
export type StrictShapeCase = [string, z.ZodType, unknown, Path[]];

/**
 * For each schema: it accepts its documented shape as it is, refuses an unknown key in every object,
 * refuses the body without any one of its keys, and refuses every id and key in upper case.
 */
export function describeStrictShapes(cases: StrictShapeCase[]): void {
  describe.each(cases)('%s', (_name, schema, valid, idPaths) => {
    it('accepts its documented shape', () => {
      expect(schema.parse(valid)).toEqual(valid);
    });

    it.each(objectPaths(valid).map((path): [string, Path] => [path.join('.') || 'the body', path]))(
      'refuses an unknown key in %s',
      (_where, path) => {
        const body = changedAt(valid, path, (target) => {
          target.extra = 1;
        });

        expect(schema.safeParse(body).success).toBe(false);
      },
    );

    it.each(keyPaths(valid))('refuses a body without %s', (_where, path, key) => {
      const body = changedAt(valid, path, (target) => {
        delete target[key];
      });

      expect(schema.safeParse(body).success).toBe(false);
    });

    it.each(idPaths.map((path): [string, Path] => [path.join('.'), path]))(
      'refuses %s in upper case',
      (_where, path) => {
        const key = String(path[path.length - 1]);
        const body = changedAt(valid, path.slice(0, -1), (target) => {
          target[key] = String(target[key]).toUpperCase();
        });

        expect(schema.safeParse(body).success).toBe(false);
      },
    );
  });
}
