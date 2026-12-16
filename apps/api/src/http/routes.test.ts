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

  it('records an owner read as a GET for a full session, marked read', () => {
    const set = defineRoutes().ownerRead('GET', '/practitioners', (c) => c.json({}));

    expect(set.routes.map(({ method, path, kind }) => ({ method, path, kind }))).toEqual([
      { method: 'GET', path: '/practitioners', kind: 'full' },
    ]);
    expect(set.routes[0]).toHaveProperty('owner', 'read');
  });

  it('records an owner change of each method that is not GET for a full session, marked change', () => {
    const handler = (): Response => new Response('');

    const set = defineRoutes()
      .ownerChange('POST', '/practitioners', handler)
      .ownerChange('PUT', '/practitioners/:id', handler)
      .ownerChange('PATCH', '/practitioners/:id', handler)
      .ownerChange('DELETE', '/practitioners/:id', handler);

    expect(set.routes.map(({ method, path, kind }) => ({ method, path, kind }))).toEqual([
      { method: 'POST', path: '/practitioners', kind: 'full' },
      { method: 'PUT', path: '/practitioners/:id', kind: 'full' },
      { method: 'PATCH', path: '/practitioners/:id', kind: 'full' },
      { method: 'DELETE', path: '/practitioners/:id', kind: 'full' },
    ]);
    expect(set.routes.map((route) => ('owner' in route ? route.owner : undefined))).toEqual([
      'change',
      'change',
      'change',
      'change',
    ]);
  });

  it('marks no route of the other methods as an owner route', () => {
    const handler = (): Response => new Response('');

    const set = defineRoutes()
      .public('GET', '/health', handler)
      .full('POST', '/me/reconfirm', handler)
      .secondStep('POST', '/auth/second-step', handler)
      .setup('POST', '/auth/setup/start', handler)
      .anySession('POST', '/auth/sign-out', handler);

    for (const route of set.routes) {
      expect(route, `${route.method} ${route.path}`).not.toHaveProperty('owner');
    }
  });

  // A method the types refuse, as a caller that went around them would pass it.
  const asMethod = (method: string) => method as 'GET';
  const asChangeMethod = (method: string) => method as 'POST';

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'get'])(
    'refuses an owner read registered for %s, and records nothing',
    (method) => {
      const set = defineRoutes();

      expect(() => set.ownerRead(asMethod(method), '/practitioners', (c) => c.json({}))).toThrow(
        'An owner read is registered for GET only.',
      );
      expect(set.routes).toEqual([]);
    },
  );

  it.each(['GET', 'get', 'HEAD', 'OPTIONS', 'post'])(
    'refuses an owner change registered for %s, and records nothing',
    (method) => {
      const set = defineRoutes();

      expect(() =>
        set.ownerChange(asChangeMethod(method), '/practitioners', (c) => c.json({})),
      ).toThrow('An owner change is registered for POST, PUT, PATCH or DELETE only.');
      expect(set.routes).toEqual([]);
    },
  );

  it('starts every set empty, so two sets never share a route', () => {
    const first = defineRoutes().public('GET', '/first', () => new Response('first'));
    const second = defineRoutes();

    expect(first.routes).toHaveLength(1);
    expect(second.routes).toEqual([]);
  });
});
