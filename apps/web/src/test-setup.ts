import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeApi, refuseUploads } from '../test-support/fake-api.ts';

// No test sends a real request: under jsdom the page's address is http://localhost:3000, which on a
// developer's machine may be other software. Until a test gives the fake API its answers, every
// request is refused, and until it gives `fakeUploads` its answers, every upload.
beforeEach(() => {
  fakeApi();
  refuseUploads();
});

// jsdom's dialog element has no `showModal` and no `close`. These stand in for them by the `open`
// attribute, and by what a browser does on Escape in a modal dialog: it asks the dialog with a
// `cancel` event, and closes it unless the page says no. Nothing behind the dialog is made inert;
// the browser tests show the real modal dialog. A test file that runs in Node has no dialog element.
if (typeof HTMLDialogElement !== 'undefined' && !('showModal' in HTMLDialogElement.prototype)) {
  const onEscape = (event: KeyboardEvent) => {
    const dialog = event.currentTarget;
    if (event.key === 'Escape' && dialog instanceof HTMLDialogElement) {
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) {
        dialog.close();
      }
    }
  };
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
      this.addEventListener('keydown', onEscape);
    },
    close(this: HTMLDialogElement) {
      this.removeEventListener('keydown', onEscape);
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
