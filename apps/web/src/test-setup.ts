import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// No component test reaches a real server: a request the test has not answered with the fake API
// fails as a network failure would.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('No fake API answers this request'))),
  );
});

// Testing Library removes rendered components by itself only when Vitest's globals are on.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
