import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeApi } from '../test-support/fake-api.ts';

// No test sends a real request: under jsdom the page's address is http://localhost:3000, which on a
// developer's machine may be other software. Until a test gives the fake API its answers, every
// request is refused.
beforeEach(() => {
  fakeApi();
});

// Testing Library removes rendered components by itself only when Vitest's globals are on.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
