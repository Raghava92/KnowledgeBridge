import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach } from 'vitest';

afterEach(cleanup);
// Editors (ProseMirror) leave a short flush timer behind when they unmount; let it run while the test page still exists,
// so it never fires after the file's environment is torn down.
afterAll(
  () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 50);
    }),
);

// Cold lazy-route transforms can exceed three seconds on developer laptops.
// Keep a bounded integration wait without weakening any UI assertions.
configure({ asyncUtilTimeout: 10000 });

// jsdom does not implement the browser dialog lifecycle or viewport scrolling.
Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
  configurable: true,
  value: function (this: HTMLDialogElement) {
    this.open = true;
  },
});
Object.defineProperty(HTMLDialogElement.prototype, 'close', {
  configurable: true,
  value: function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  },
});
Object.defineProperty(window, 'scrollTo', { configurable: true, value: () => {} });
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: (query: string) =>
    Object.assign(new EventTarget(), {
      media: query,
      matches: query.includes('pointer: fine'),
      onchange: null,
      addListener() {},
      removeListener() {},
    }),
});
