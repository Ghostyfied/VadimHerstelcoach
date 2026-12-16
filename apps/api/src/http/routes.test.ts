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

  const video = {
    contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
    maxBytes: 500 * 1024 * 1024,
  };

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'records a stream route for %s as a full route with its stream body, and no owner mark',
    (method) => {
      const handler = (): Response => new Response('');

      const set = defineRoutes().fullStream(method, '/exercises/:exerciseId/video', handler, video);

      expect(set.routes).toStrictEqual([
        {
          method,
          path: '/exercises/:exerciseId/video',
          kind: 'full',
          streamBody: video,
          handler,
        },
      ]);
    },
  );

  it('keeps a frozen copy of the stream body, which a change to the object passed leaves alone', () => {
    const passed = {
      contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
      maxBytes: 1024,
    };
    const set = defineRoutes().fullStream('PUT', '/upload', (c) => c.json({}), passed);

    passed.contentTypes.prefix = 'text/';
    passed.contentTypes.exact.push('application/x-www-form-urlencoded');
    passed.contentTypes = { prefix: 'multipart/', exact: [] };
    passed.maxBytes = 1;

    const [route] = set.routes;
    const kept = route !== undefined && 'streamBody' in route ? route.streamBody : undefined;
    expect(kept).toStrictEqual({
      contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
      maxBytes: 1024,
    });
    expect(Object.isFrozen(kept)).toBe(true);
    expect(Object.isFrozen(kept?.contentTypes)).toBe(true);
    expect(Object.isFrozen(kept?.contentTypes.exact)).toBe(true);
  });

  // A prefix is a whole type and its slash, in lower case: one that is not would match more, or
  // less, than it seems to.
  it.each([
    '',
    'video',
    'Video/',
    'VIDEO/',
    'video/mp4',
    'video/mp4/',
    'video/mp4/x',
    '/',
    ' video/',
    'vi deo/',
    'video//',
  ])("refuses a stream route whose prefix is '%s', and records nothing", (prefix) => {
    const set = defineRoutes();

    expect(() =>
      set.fullStream('PUT', '/upload', (c) => c.json({}), {
        contentTypes: { prefix, exact: [] },
        maxBytes: 1024,
      }),
    ).toThrow('A stream route declares its prefix as a lower-case type and a slash.');
    expect(set.routes).toEqual([]);
  });

  // An exact value is a whole `type/subtype` in lower case, which is all a request's media type
  // is compared with: one of another shape would never match, or match by accident.
  it.each([
    '',
    'video',
    'video/',
    '/mp4',
    'Video/mp4',
    'application/OCTET-STREAM',
    'video/mp4/x',
    'video/mp4; codecs=avc1',
    ' video/mp4',
  ])("refuses a stream route with the exact type '%s', and records nothing", (type) => {
    const set = defineRoutes();

    expect(() =>
      set.fullStream('PUT', '/upload', (c) => c.json({}), {
        contentTypes: { prefix: 'video/', exact: ['application/octet-stream', type] },
        maxBytes: 1024,
      }),
    ).toThrow('A stream route declares each exact content type as a lower-case type/subtype.');
    expect(set.routes).toEqual([]);
  });

  it('gives no route of the other methods a stream body', () => {
    const handler = (): Response => new Response('');

    const set = defineRoutes()
      .public('POST', '/things', handler)
      .full('PUT', '/things/:id', handler)
      .secondStep('POST', '/auth/second-step', handler)
      .setup('POST', '/auth/setup/start', handler)
      .anySession('POST', '/auth/sign-out', handler)
      .ownerRead('GET', '/practitioners', handler)
      .ownerChange('POST', '/practitioners', handler);

    for (const route of set.routes) {
      expect(route, `${route.method} ${route.path}`).not.toHaveProperty('streamBody');
    }
  });

  // A GET or HEAD is held to no part of the cross-site request check, so a stream route of that
  // method would take any body from any site.
  it.each(['GET', 'get', 'HEAD', 'OPTIONS', 'post'])(
    'refuses a stream route registered for %s, and records nothing',
    (method) => {
      const set = defineRoutes();

      expect(() =>
        set.fullStream(asChangeMethod(method), '/upload', (c) => c.json({}), video),
      ).toThrow('A stream route is registered for POST, PUT, PATCH or DELETE only.');
      expect(set.routes).toEqual([]);
    },
  );

  // The three content types a form on another site can send without asking first.
  it.each([
    ['a prefix that takes text/plain', { prefix: 'text/', exact: [] }],
    ['text/plain by name', { prefix: 'video/', exact: ['text/plain'] }],
    ['a form', { prefix: 'video/', exact: ['application/x-www-form-urlencoded'] }],
    ['a multipart form, by its prefix', { prefix: 'multipart/', exact: [] }],
  ])('refuses a stream route that would accept %s, and records nothing', (_what, contentTypes) => {
    const set = defineRoutes();

    expect(() =>
      set.fullStream('PUT', '/upload', (c) => c.json({}), { contentTypes, maxBytes: 1024 }),
    ).toThrow('A stream route accepts no content type a form can send.');
    expect(set.routes).toEqual([]);
  });

  it('starts every set empty, so two sets never share a route', () => {
    const first = defineRoutes().public('GET', '/first', () => new Response('first'));
    const second = defineRoutes();

    expect(first.routes).toHaveLength(1);
    expect(second.routes).toEqual([]);
  });
});
