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

  it('records the kind of session each other method accepts', () => {
    const handler = (): Response => new Response('');

    const set = defineRoutes()
      .full('GET', '/me', handler)
      .secondStep('POST', '/auth/second-step', handler)
      .setup('POST', '/auth/setup/start', handler)
      .anySession('POST', '/auth/sign-out', handler);

    expect(set.routes.map(({ method, path, kind }) => ({ method, path, kind }))).toEqual([
      { method: 'GET', path: '/me', kind: 'full' },
      { method: 'POST', path: '/auth/second-step', kind: 'secondStep' },
      { method: 'POST', path: '/auth/setup/start', kind: 'setup' },
      { method: 'POST', path: '/auth/sign-out', kind: 'anySession' },
    ]);
    expect(set.routes.every((route) => route.handler === handler)).toBe(true);
  });

  it('starts every set empty, so two sets never share a route', () => {
    const first = defineRoutes().public('GET', '/first', () => new Response('first'));
    const second = defineRoutes();

    expect(first.routes).toHaveLength(1);
    expect(second.routes).toEqual([]);
  });
});
