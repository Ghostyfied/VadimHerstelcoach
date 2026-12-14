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

// jsdom's dialog element has no `showModal` and no `close`. These stand in for them by the `open`
// attribute alone: nothing behind the dialog is made inert, and Escape does nothing by itself. The
// browser tests show the real modal dialog. A test file that runs in Node has no dialog element.
if (typeof HTMLDialogElement !== 'undefined' && !('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      if (this.open) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      }
    },
  });
}

// Testing Library removes rendered components by itself only when Vitest's globals are on.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
