import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pulseGlow } from '../src/components/ui/BorderBeam';

const animate = vi.fn();
const cancel = vi.fn();
beforeEach(() => {
  animate.mockClear();
  cancel.mockClear();
  document.documentElement.dataset.theme = 'blur-light';
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 10, 300, 100),
  );
});
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
});

it('keeps repeated pulses bounded and respects reduced motion', () => {
  const el = document.createElement('span');
  Object.assign(el, { animate, getAnimations: () => [{ cancel }] });
  pulseGlow(el);
  pulseGlow(el);
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(animate).toHaveBeenCalledTimes(2);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  vi.spyOn(window, 'matchMedia').mockReturnValue({ ...reduced, matches: true });
  pulseGlow(el);
  expect(animate).toHaveBeenCalledTimes(2);
});
