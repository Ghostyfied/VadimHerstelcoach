import { describe, expect, it } from 'vitest';
import { defineRoutes } from './routes.ts';

describe('defineRoutes', () => {
  it('records each public route with its method, path, kind and handler, in order', () => {
    const listThings = (): Response => new Response('list');
    const addThing = (): Response => new Response('add');

    const set = defineRoutes()
      .public('GET', '/things', listThings)
      .public('POST', '/things', addThing);

    expect(set.routes).toEqual([
      { method: 'GET', path: '/things', kind: 'public', handler: listThings },
      { method: 'POST', path: '/things', kind: 'public', handler: addThing },
    ]);
  });

  it('starts every set empty, so two sets never share a route', () => {
    const first = defineRoutes().public('GET', '/first', () => new Response('first'));
    const second = defineRoutes();

    expect(first.routes).toHaveLength(1);
    expect(second.routes).toEqual([]);
  });
});
