import { createIntegrationService } from '../services/integrationService';
import type { Integration } from '../services/integrationService';
const providers = [
  { provider: 'teams', name: 'Microsoft Teams' },
  { provider: 'slack', name: 'Slack' },
  { provider: 'github', name: 'GitHub' },
  { provider: 'confluence', name: 'Confluence' },
  { provider: 'drive', name: 'Google Drive' },
] as const;
export function createDemoIntegrations(
  authorize: (signal?: AbortSignal) => Promise<unknown>,
  authorizeAdmin: () => Promise<unknown> = () => authorize(),
  isAdmin: () => boolean = () => true,
) {
  const records = new Map<Integration['provider'], Integration>(
    providers.map(({ provider, name }) => [
      provider,
      {
        provider,
        name,
        enabled: true,
        scopes: [],
        syncPolicy: 'manual',
        status: 'not-connected',
        lastSyncedAt: null,
      },
    ]),
  );
  return createIntegrationService({
    list: async (signal) => {
      await authorize(signal);
      return [...records.values()]
        .filter((item) => isAdmin() || item.enabled === true)
        .map((item) => ({ ...item, scopes: isAdmin() ? [...item.scopes] : [] }));
    },
    saveDraft: async (value) => {
      await authorizeAdmin();
      const previous = records.get(value.provider);
      if (!previous) throw new Error('Unknown integration provider.');
      const updated: Integration = { ...previous, ...value, scopes: [...new Set(value.scopes)] };
      records.set(value.provider, updated);
      return { ...updated, scopes: [...updated.scopes] };
    },
    setEnabled: async (provider, enabled) => {
      await authorizeAdmin();
      const previous = records.get(provider);
      if (!previous) throw new Error('Unknown plugin.');
      const updated = { ...previous, enabled };
      records.set(provider, updated);
      return { ...updated, scopes: [...updated.scopes] };
    },
  });
}
