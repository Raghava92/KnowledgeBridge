import type { SessionUser } from '../domain/session';
import { createModelService } from '../services/modelService';
import {
  createModelAdminService,
  managedModelSchema,
  defaultModelPolicySchema,
} from '../services/modelAdminService';
import { z } from 'zod';
import type { ManagedModel, DefaultModelPolicy } from '../services/modelAdminService';
import { ServiceError } from '../services/errors';

export const demoModelStorageKey = 'knowledgebridge.demo.models.v1';
const storedCatalog = z
  .array(managedModelSchema)
  .max(500)
  .refine((records) => new Set(records.map((record) => record.id)).size === records.length);
// Only migrate the original seeded display metadata; saved identities and custom names stay intact.
function restoreRecord(record: ManagedModel): ManagedModel {
  const kind = record.id === 'demo-local' ? 'Local' : record.id === 'demo-api' ? 'API' : null;
  const model = kind === 'Local' ? 'local-model' : 'api-model';
  return {
    ...record,
    name:
      kind && [`${kind} model · demo slot`, `${kind} model Â· demo slot`].includes(record.name)
        ? `${kind} model`
        : record.name,
    providerModel: kind && record.providerModel === record.id ? model : record.providerModel,
    deploymentRef:
      kind === 'Local' && record.deploymentRef === record.id ? model : record.deploymentRef,
    credentialConfigured: false,
    status: 'demo',
  };
}
export function createDemoModels(currentUser: () => SessionUser | null) {
  const seeds: ManagedModel[] = [
    {
      id: 'demo-local',
      name: 'Local model',
      providerModel: 'local-model',
      hosting: 'local',
      protocol: 'server-runtime',
      deploymentRef: 'local-model',
      enabled: true,
      availableToUsers: true,
      temperature: 0.3,
      maxOutputTokens: 4096,
      credentialConfigured: false,
      status: 'demo',
    },
    {
      id: 'demo-api',
      name: 'API model',
      providerModel: 'api-model',
      hosting: 'api',
      protocol: 'openai-compatible',
      endpoint: 'https://example.invalid/v1',
      enabled: true,
      availableToUsers: true,
      temperature: 0.3,
      maxOutputTokens: 4096,
      credentialConfigured: false,
      status: 'demo',
    },
  ];
  let records = seeds;
  let storageError: ServiceError | null = null;
  try {
    const stored = localStorage.getItem(demoModelStorageKey);
    if (stored !== null) {
      const parsed = storedCatalog.safeParse(JSON.parse(stored));
      if (!parsed.success) storageError = new ServiceError('invalid-response');
      else records = parsed.data.map(restoreRecord);
    }
  } catch {
    storageError = new ServiceError('unavailable');
  }
  function persist(next: ManagedModel[]) {
    const validated = storedCatalog.safeParse(next);
    if (!validated.success) throw new ServiceError('validation');
    try {
      localStorage.setItem(demoModelStorageKey, JSON.stringify(validated.data));
    } catch {
      throw new ServiceError('unavailable');
    }
    records = validated.data;
  }
  let policy: DefaultModelPolicy = {
    strategy: 'manual',
    modelId: null,
    lookbackDays: 30,
    minimumSamples: 20,
    currency: 'USD',
  };
  try {
    const saved = localStorage.getItem('knowledgebridge.demo.default-model.v1');
    if (saved) policy = defaultModelPolicySchema.parse(JSON.parse(saved));
  } catch {
    storageError = new ServiceError('invalid-response');
  }
  let displayOrder: string[] = [];
  try {
    const saved = localStorage.getItem('knowledgebridge.demo.model-order.v1');
    if (saved)
      displayOrder = z
        .array(z.string().min(1))
        .max(500)
        .refine((values) => new Set(values).size === values.length)
        .parse(JSON.parse(saved));
  } catch {
    storageError = new ServiceError('invalid-response');
  }
  function ordered(values: ManagedModel[]) {
    const ranks = new Map(displayOrder.map((id, index) => [id, index]));
    return [...values].sort(
      (a, b) => (ranks.get(a.id) ?? displayOrder.length) - (ranks.get(b.id) ?? displayOrder.length),
    );
  }
  const trash: Array<{ record: ManagedModel; deletedAt: string }> = [];
  function available() {
    if (storageError) throw storageError;
  }
  function admin() {
    if (currentUser()?.role !== 'ADMIN') throw new ServiceError('forbidden');
  }
  const models = createModelService(async (signal) => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const user = currentUser();
    if (!user) throw new ServiceError('unauthenticated');
    available();
    const eligible = records.filter(
      (record) =>
        record.enabled &&
        record.purpose !== 'embedding' &&
        (user.role === 'ADMIN' || record.availableToUsers),
    );
    const defaultId =
      policy.modelId ??
      records.find(
        (record) => record.enabled && record.purpose !== 'embedding' && record.availableToUsers,
      )?.id;
    return ordered(eligible).map(({ id, name, hosting, pricing }) => ({
      id,
      name,
      hosting,
      isDefault: id === defaultId,
      ...(pricing ? { pricing } : {}),
    }));
  });
  const modelAdmin = createModelAdminService({
    reorder: async (ids) => {
      admin();
      available();
      if (
        ids.length !== records.length ||
        ids.some((id) => !records.some((record) => record.id === id))
      )
        throw new ServiceError('validation');
      try {
        localStorage.setItem('knowledgebridge.demo.model-order.v1', JSON.stringify(ids));
      } catch {
        throw new ServiceError('unavailable');
      }
      displayOrder = [...ids];
      return ordered(records);
    },
    getDefaultPolicy: async () => {
      admin();
      available();
      return {
        ...policy,
        modelId:
          policy.modelId ??
          records.find(
            (record) => record.enabled && record.purpose !== 'embedding' && record.availableToUsers,
          )?.id ??
          null,
      };
    },
    setDefaultPolicy: async (value) => {
      admin();
      available();
      if (value.strategy !== 'manual')
        throw new ServiceError(
          'unavailable',
          'Automatic default selection requires trustworthy backend analytics.',
        );
      if (
        !records.some(
          (record) =>
            record.id === value.modelId &&
            record.enabled &&
            record.purpose !== 'embedding' &&
            record.availableToUsers,
        )
      )
        throw new ServiceError('validation', 'Select an enabled user-available model.');
      try {
        localStorage.setItem('knowledgebridge.demo.default-model.v1', JSON.stringify(value));
      } catch {
        throw new ServiceError('unavailable');
      }
      policy = value;
      return { ...policy };
    },
    list: async (signal) => {
      admin();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      available();
      return ordered(records);
    },
    save: async (input) => {
      admin();
      available();
      if (input.id && !records.some((record) => record.id === input.id))
        throw new ServiceError('not-found');
      const { apiKey: discardedKey, id, ...configuration } = input;
      void discardedKey;
      const record: ManagedModel = {
        ...configuration,
        id: id ?? crypto.randomUUID(),
        credentialConfigured: false,
        status: 'demo',
      };
      // Editing preserves row positions, so an adjacent switch never moves under the pointer.
      persist(
        id ? records.map((value) => (value.id === id ? record : value)) : [...records, record],
      );
      return record;
    },
    remove: async (id) => {
      admin();
      available();
      const gone = records.find((record) => record.id === id);
      if (!gone) throw new ServiceError('not-found');
      trash.unshift({ record: { ...gone, enabled: false }, deletedAt: new Date().toISOString() });
      persist(records.filter((record) => record.id !== id));
    },
    listTrash: async () => {
      admin();
      available();
      return trash.map(({ record, deletedAt }) => ({
        id: record.id,
        name: record.name,
        providerModel: record.providerModel,
        hosting: record.hosting,
        deletedAt,
      }));
    },
    restore: async (id) => {
      admin();
      available();
      const at = trash.findIndex((entry) => entry.record.id === id);
      if (at < 0) throw new ServiceError('not-found');
      const [entry] = trash.splice(at, 1);
      persist([...records, entry!.record]);
    },
    purge: async (id) => {
      admin();
      available();
      const at = trash.findIndex((entry) => entry.record.id === id);
      if (at < 0) throw new ServiceError('not-found');
      trash.splice(at, 1);
    },
    setEnabled: async (id, enabled) => {
      admin();
      available();
      const existing = records.find((record) => record.id === id);
      if (!existing) throw new ServiceError('not-found');
      const updated = { ...existing, enabled };
      persist(records.map((record) => (record.id === id ? updated : record)));
      return updated;
    },
  });
  return { models, modelAdmin };
}
