import { afterEach, describe, expect, it, vi } from 'vitest';
import { askStepUp, isStepUpRequired, setStepUpPrompt } from '../src/services/stepUp';

afterEach(() => setStepUpPrompt(null));

describe('step-up prompt', () => {
  it('refuses when no box is mounted, so demo mode shows the plain refusal', async () => {
    await expect(askStepUp()).resolves.toBe(false);
  });

  it('returns what the person answered', async () => {
    setStepUpPrompt(() => Promise.resolve(true));
    await expect(askStepUp()).resolves.toBe(true);
    setStepUpPrompt(() => Promise.resolve(false));
    await expect(askStepUp()).resolves.toBe(false);
  });

  it('shows one box for requests that fail together', async () => {
    let finish: (passed: boolean) => void = () => undefined;
    const prompt = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    setStepUpPrompt(prompt);
    const first = askStepUp();
    const second = askStepUp();
    finish(true);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('asks again for a later action', async () => {
    const prompt = vi.fn(() => Promise.resolve(true));
    setStepUpPrompt(prompt);
    await askStepUp();
    await askStepUp();
    expect(prompt).toHaveBeenCalledTimes(2);
  });
});

describe('isStepUpRequired', () => {
  it('matches only the server refusal that names it', () => {
    expect(
      isStepUpRequired({ response: { status: 403, data: { code: 'step-up-required' } } }),
    ).toBe(true);
    expect(isStepUpRequired({ response: { status: 403, data: {} } })).toBe(false);
    expect(
      isStepUpRequired({ response: { status: 401, data: { code: 'step-up-required' } } }),
    ).toBe(false);
    expect(isStepUpRequired(new Error('x'))).toBe(false);
    expect(isStepUpRequired(null)).toBe(false);
  });
});
