import type { SessionUser } from '../domain/session';
import { ServiceError } from '../services/errors';
import { createSessionService } from '../services/sessionService';

export const demoAccounts = [
  { email: 'user@knowledgebridge.example', label: 'User' },
  { email: 'admin@knowledgebridge.example', label: 'Admin' },
] as const;
export const demoPassword = 'knowledgebridge';

const identities: Record<string, SessionUser> = {
  'user@knowledgebridge.example': { id: 'demo-user', name: 'Workspace member', role: 'USER' },
  'admin@knowledgebridge.example': { id: 'demo-admin', name: 'Workspace admin', role: 'ADMIN' },
};

function wait(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ServiceError('cancelled'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ServiceError('cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, 0);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createDemoSessionService(onChange: (user: SessionUser | null) => void = () => {}) {
  let currentUser: SessionUser | null = null;
  return createSessionService({
    async getSession(signal) {
      await wait(signal);
      return currentUser;
    },
    async signIn(input) {
      await wait();
      const identity = identities[input.email.toLowerCase()];
      if (!identity || input.password !== demoPassword) {
        throw new ServiceError('unauthenticated', 'Email or password is incorrect.');
      }
      currentUser = { ...identity };
      onChange(currentUser);
      return currentUser;
    },
    async signOut() {
      await wait();
      currentUser = null;
      onChange(null);
    },
  });
}
