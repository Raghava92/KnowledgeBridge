import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedValue } from '../src/app/useDebouncedValue';

describe('search boxes wait for typing to pause', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the old value while keys are pressed and settles once after the pause', () => {
    const { result, rerender } = renderHook(({ text }) => useDebouncedValue(text, 300), {
      initialProps: { text: '' },
    });
    const seen: string[] = [result.current];
    for (const text of ['i', 'in', 'inv', 'invo', 'invoice']) {
      rerender({ text });
      act(() => vi.advanceTimersByTime(100));
      seen.push(result.current);
    }
    expect(seen.every((value) => value === '')).toBe(true);
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe('invoice');
  });
});
