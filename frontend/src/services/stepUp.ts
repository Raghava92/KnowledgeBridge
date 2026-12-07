/**
 * Sensitive admin actions answer 403 "step-up-required" until the person has typed their password again. The http client asks
 * here; a React host (StepUpHost) shows the password box and answers true when the check passed, false when it was cancelled.
 * Without a host (demo mode, tests) the answer is false and the original refusal is shown.
 */
type Prompt = () => Promise<boolean>;

let prompt: Prompt | null = null;
let pending: Promise<boolean> | null = null;

export function setStepUpPrompt(next: Prompt | null): void {
  prompt = next;
}

/** One box at a time: requests that fail together wait for the same answer. */
export function askStepUp(): Promise<boolean> {
  if (!prompt) return Promise.resolve(false);
  pending ??= prompt().finally(() => {
    pending = null;
  });
  return pending;
}

export function isStepUpRequired(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const response = (error as { response?: { status?: unknown; data?: { code?: unknown } } })
    .response;
  return response?.status === 403 && response.data?.code === 'step-up-required';
}
