import { useEffect, useRef, useState } from 'react';
import type { SecurityCommand, SecurityFlow, SecurityProof } from '../../domain/security';
import type { SecurityService } from '../../services/securityService';
import { normalizeServiceError, ServiceError } from '../../services/errors';
import { completePasskey } from './passkeys';

// Secrets stay in the caller's form and this transient request, never in query/mutation caches.
type Completed = Extract<SecurityFlow, { step: 'complete' }>;
export function useSecurityAction(
  service: SecurityService | undefined,
  onComplete: (result: 'signed-in' | 'updated' | 'recovery', completed: Completed) => Promise<void>,
) {
  const [flow, setFlow] = useState<SecurityFlow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const current = useRef<SecurityFlow | null>(null);
  const mounted = useRef(true);
  const completion = useRef(onComplete);
  completion.current = onComplete;
  useEffect(() => {
    mounted.current = true;
    setFlow(null);
    return () => {
      mounted.current = false;
      request.current?.abort();
      const pending = current.current;
      current.current = null;
      if (pending && pending.step !== 'complete')
        void service?.cancel(pending.flowId).catch(() => {
          /* No mounted UI remains; server expiry must invalidate an abandoned flow. */
        });
    };
  }, [service]);
  async function perform(operation: (signal: AbortSignal) => Promise<SecurityFlow>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const next = await operation(controller.signal);
      if (!mounted.current || controller.signal.aborted) return;
      if (next.step === 'complete') {
        current.current = null;
        setFlow(null);
        await completion.current(next.result, next);
      } else {
        current.current = next;
        setFlow(next);
      }
    } catch (caught) {
      if (mounted.current && !controller.signal.aborted)
        setError(normalizeServiceError(caught).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  return {
    flow,
    busy,
    error,
    begin: (command: SecurityCommand) =>
      perform((signal) => {
        if (!service) throw new ServiceError('unavailable');
        return service.begin(command, signal);
      }),
    /** Continues a flow the server started outside this page, such as the step after single sign-on. */
    resume: (load: (signal: AbortSignal) => Promise<SecurityFlow>) => perform(load),
    advance: (proof?: SecurityProof) =>
      perform(async (signal) => {
        const pending = current.current;
        if (!service || !pending || pending.step === 'complete')
          throw new ServiceError('validation');
        if (Date.parse(pending.expiresAt) <= Date.now())
          throw new ServiceError(
            'validation',
            'This request has expired. Close it and start again.',
          );
        const submitted =
          proof ??
          (pending.step === 'passkey' || pending.step === 'register-passkey'
            ? await completePasskey(pending, signal)
            : null);
        if (!submitted) throw new ServiceError('validation');
        return service.advance(pending.flowId, submitted, signal);
      }),
    close: async () => {
      if (request.current) return;
      const pending = current.current;
      current.current = null;
      setFlow(null);
      setError(null);
      if (service && pending && pending.step !== 'complete') {
        try {
          await service.cancel(pending.flowId);
        } catch {
          if (mounted.current)
            setError('Could not cancel the server request. It will expire automatically.');
        }
      }
    },
  };
}
