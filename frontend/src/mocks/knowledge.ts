import { createFileService } from '../services/fileService';
import { createTrashService } from '../services/trashService';
import { purgeTime } from '../domain/trash';
import type { TrashState } from '../domain/trash';
import { entityMatches } from '../domain/entityMatches';
import { knowledgeSearchText, knowledgeExcerpt } from '../domain/knowledgeSearch';
import { createDemoIntegrations } from './integrations';
import { createModelService } from '../services/modelService';
import type { AIModel } from '../services/modelService';
import { extractDocumentText } from '../services/documentText';
import { derivePin, matchesPin } from './knowledgePin';
import type {
  KnowledgeInput,
  KnowledgeItem,
  QueryInput,
  QueryResult,
  Source,
} from '../domain/knowledge';
import { knowledgeInputSchema } from '../domain/knowledge';
import type { SessionUser } from '../domain/session';
import { createKnowledgeService } from '../services/knowledgeService';
import { ServiceError } from '../services/errors';
import { knowledgeFixtures } from './knowledgeFixtures';
import { createDemoEntityService } from './entities';
import { createUsageService } from '../services/usageService';
import { usageRequestSchema } from '../domain/usage';
import type { UsageRequest } from '../domain/usage';

const stopWords = new Set(
  'why did does do what is are was were the a an our company project to for of in on and with how who it its this that they them their those these'.split(
    ' ',
  ),
);
function tokens(text: string) {
  return [
    ...new Set(
      (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((token) => !stopWords.has(token)),
    ),
  ];
}
function delay(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ServiceError('cancelled'));
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(new ServiceError('cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, 0);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function createDemoKnowledgeService(
  readUser: () => SessionUser | null,
  readModels?: () => Promise<AIModel[]>,
) {
  const items = new Map(knowledgeFixtures.map((item) => [item.id, { ...item }]));
  const batches = new Map<
    string,
    { workspaceId?: string; resultId: string; files: File[]; metadata: string }
  >();
  const originals = new Map<string, File>();
  const extracted = new Map<string, string>();
  const trashed = new Map<string, { trashedAt: string; purgeAt: string }>();
  let retentionDays = 30;
  const workspaceSaves = new Map<
    string,
    { fingerprint: string; files: File[]; resultId: string }
  >();
  const replacements = new Map<string, { id: string; file: File; metadata: string }>();
  const started = new Map<string, number>();
  const requests = new Map<string, { fingerprint: string; itemId: string }>();
  const locks = new Map<
    string,
    { salt: ArrayBuffer; verifier: Uint8Array; failures: number; retryAfter: number }
  >();
  const counts = { search: 0, synthesis: 0, ingestion: 0 };
  const usageRequests: UsageRequest[] = [];
  let usageTruncated = false;
  const usageActors = new Map<string, SessionUser>();

  function purge(id: string) {
    items.delete(id);
    originals.delete(id);
    extracted.delete(id);
    started.delete(id);
    locks.delete(id);
    trashed.delete(id);
    for (const key of originals.keys()) if (key.startsWith(id + ':')) originals.delete(key);
    for (const key of extracted.keys()) if (key.startsWith(id + ':')) extracted.delete(key);
    for (const [key, value] of batches) if (value.resultId === id) batches.delete(key);
    for (const [key, value] of replacements) if (value.id === id) replacements.delete(key);
    for (const [key, value] of requests) if (value.itemId === id) requests.delete(key);
    for (const [key, value] of workspaceSaves)
      if (value.resultId === id) workspaceSaves.delete(key);
  }
  function expireTrash() {
    for (const [id, dates] of trashed) if (Date.now() >= Date.parse(dates.purgeAt)) purge(id);
  }
  function activeIds() {
    expireTrash();
    return [...items.keys()].filter((id) => !trashed.has(id));
  }
  function workspaceContent(value: KnowledgeItem) {
    return [
      value.workspaceNotes ?? '',
      ...(value.attachments ?? []).flatMap((file) => {
        const content = extracted.get(value.id + ':' + file.id);
        return content
          ? ['File: ' + file.name + '\nFile identifier: ' + file.id + '\n' + content]
          : [];
      }),
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  function trashState(): TrashState {
    expireTrash();
    return {
      retentionDays,
      entries: [...trashed]
        .map(([id, dates]) => {
          const value = items.get(id);
          if (!value) throw new ServiceError('not-found');
          return {
            id,
            title: value.title,
            hidden: value.hidden,
            ...dates,
            files: value.fileName
              ? [{ id, name: value.fileName, size: originals.get(id)?.size ?? 0 }]
              : (value.attachments ?? []).map((file) => ({
                  id: file.id,
                  name: file.name,
                  size: file.size,
                })),
          };
        })
        .sort((a, b) => b.trashedAt.localeCompare(a.trashedAt)),
      folders: [],
    };
  }
  async function prepareFiles(files: File[], user: SessionUser) {
    const prepared: {
      file: File;
      id: string;
      content: string;
      status: 'ready' | 'stored' | 'failed';
      message?: string;
    }[] = [];
    for (const file of files) {
      const id = crypto.randomUUID();
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (
        ![
          'pdf',
          'docx',
          'md',
          'txt',
          'csv',
          'vtt',
          'srt',
          'log',
          'json',
          'yaml',
          'yml',
          'xml',
          'html',
          'htm',
        ].includes(extension)
      )
        prepared.push({
          file,
          id,
          content: '',
          status: 'stored',
          message:
            'Original retained. Backend extraction or transcription required before content search.',
        });
      else {
        try {
          const content = await extractDocumentText(file);
          if (!content.trim() || content.includes('\u0000') || content.includes('\ufffd'))
            throw new ServiceError(
              'validation',
              'No readable text. Backend processing is required.',
            );
          prepared.push({ file, id, content, status: 'ready' });
        } catch (error) {
          prepared.push({
            file,
            id,
            content: '',
            status: 'failed',
            message: error instanceof Error ? error.message : 'Extraction failed.',
          });
        }
      }
      if (readUser() !== user) throw new ServiceError('unauthenticated');
    }
    return prepared;
  }

  async function authorize(admin = false, signal?: AbortSignal) {
    const before = readUser();
    if (!before) throw new ServiceError('unauthenticated');
    await delay(signal);
    const user = readUser();
    if (!user || user !== before) throw new ServiceError('unauthenticated');
    if (admin && user.role !== 'ADMIN') throw new ServiceError('forbidden');
    expireTrash();
    return user;
  }
  function item(id: string) {
    expireTrash();
    if (trashed.has(id)) throw new ServiceError('not-found');
    const value = items.get(id);
    if (!value) throw new ServiceError('not-found');
    const start = started.get(id);
    if (start !== undefined) {
      const elapsed = Date.now() - start;
      value.status =
        elapsed < 900
          ? 'pending'
          : elapsed < 3000
            ? 'processing'
            : value.content.includes('[demo:fail-ingestion]')
              ? 'failed'
              : 'completed';
    }
    return value;
  }
  function insert(
    value: KnowledgeInput,
    requestId: string,
    type: KnowledgeItem['type'],
    owner: string,
  ) {
    const fingerprint = JSON.stringify({ value, type });
    const previous = requests.get(requestId);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new ServiceError('validation', 'This retry differs from the original submission.');
      return { ...item(previous.itemId) };
    }
    const created: KnowledgeItem = {
      ...value,
      id: crypto.randomUUID(),
      type,
      owner,
      createdAt: new Date().toISOString(),
      hidden: false,
      status: 'pending',
    };
    items.set(created.id, created);
    started.set(created.id, Date.now());
    requests.set(requestId, { fingerprint, itemId: created.id });
    counts.ingestion += 1;
    return { ...created };
  }
  const knowledge = createKnowledgeService({
    async list(signal) {
      await authorize(true, signal);
      return activeIds()
        .map((id) => ({ ...item(id) }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((value) =>
          value.hidden && locks.has(value.id)
            ? {
                id: value.id,
                title: value.title,
                owner: value.owner,
                createdAt: value.createdAt,
                type: value.type,
                status: value.status,
                hidden: true,
                ...(value.entities ? { entities: value.entities } : {}),
                ...(value.fileName ? { fileName: value.fileName } : {}),
              }
            : value,
        );
    },
    async get(id, signal) {
      const user = await authorize(false, signal);
      const value = item(id);
      if (
        locks.has(id) ||
        (user.role !== 'ADMIN' && (value.hidden || value.status !== 'completed'))
      )
        throw new ServiceError('not-found');
      return { ...value };
    },
    async query(input: QueryInput, signal): Promise<QueryResult> {
      const began = Date.now();
      const meteredRequestId = crypto.randomUUID();
      let meteredActor: SessionUser | null = null;
      let outcome: UsageRequest['status'] = 'failed';
      let selectedModel: { id: string; name?: string } | undefined;
      try {
        meteredActor = await authorize(false, signal);
        if (input.mode === 'synthesis') {
          const approved = readModels
            ? await readModels()
            : [{ id: 'demo-local' }, { id: 'demo-api' }];
          if (
            !approved.length ||
            (input.modelId && !approved.some((model) => model.id === input.modelId))
          )
            throw new ServiceError(
              'validation',
              'Choose an enabled model available to this account.',
            );
          if (
            !input.modelId &&
            approved.some((model) => 'isDefault' in model) &&
            !approved.some((model) => 'isDefault' in model && model.isDefault)
          )
            throw new ServiceError(
              'validation',
              'The default model is unavailable. Select an enabled model.',
            );
          selectedModel = input.modelId
            ? approved.find((model) => model.id === input.modelId)
            : (approved.find((model) => 'isDefault' in model && model.isDefault) ?? approved[0]);
        }
        outcome = 'completed';
        counts[input.mode] += 1;
        const words = tokens(input.question);
        // Demo shorthand uses the preceding topic; production context resolution belongs to the backend.
        const contextual = /\b(it|its|this|that|they|them|their|those|these)\b/i.test(
          input.question,
        )
          ? tokens(input.previousQuestions?.at(-1) ?? '')
          : [];
        const retrievalWords = [...new Set([...words, ...contextual])];
        const literal = input.question.trim().toLowerCase();
        const emailLookup = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(literal);
        const phoneLookup =
          /^[+()\d\s.-]+$/.test(literal) && literal.replace(/\D/g, '').length >= 6;
        const ranked = activeIds()
          .map(item)
          .filter((value) => !value.hidden && value.status === 'completed')
          .map((value) => ({
            value,
            text: knowledgeSearchText(value, input.entitySearch !== false),
          }))
          .filter(({ value, text }) =>
            emailLookup
              ? text.includes(literal)
              : phoneLookup
                ? (input.entitySearch !== false &&
                    Boolean(
                      value.entities?.some((tag) =>
                        tag.phone?.replace(/\D/g, '').includes(literal.replace(/\D/g, '')),
                      ),
                    )) ||
                  text.includes(literal)
                : true,
          )
          .map(({ value, text }) => {
            return {
              value,
              text,
              score:
                (text.includes(literal) ? 10 : 0) +
                retrievalWords.reduce(
                  (score, word) =>
                    score +
                    (value.title.toLowerCase().includes(word) ? 3 : 0) +
                    (text.includes(word) ? 1 : 0),
                  0,
                ),
            };
          })
          .filter((entry) => entry.score > 0)
          .sort((a, b) => b.score - a.score || a.value.id.localeCompare(b.value.id));
        const sources: Source[] = ranked.slice(0, 5).map(({ value }, index) => ({
          id: value.id,
          title: value.title,
          type: value.type,
          owner: value.owner,
          createdAt: value.createdAt,
          rank: index + 1,
          snippet: knowledgeExcerpt(value, retrievalWords),
        }));
        const matchedEntities =
          input.entitySearch === false
            ? []
            : entityMatches(
                ranked.slice(0, 5).map(({ value }) => value),
                input.question,
              );
        for (const source of sources) {
          const value = item(source.id);
          if (
            matchedEntities.some((match) => match.sourceIds.includes(source.id)) &&
            !retrievalWords.some((word) => value.content.toLowerCase().includes(word))
          )
            source.snippet =
              value.description ||
              'Associated knowledge source. Open the document to read its content.';
        }
        if (input.mode === 'search')
          return {
            kind: 'search',
            sources,
            matchedEntities,
            request: { requestId: meteredRequestId, modelId: null },
          };
        const unsupported = words.some(
          (word) => !ranked.slice(0, 5).some(({ text }) => text.includes(word)),
        );
        const evidenceSources = sources.filter((source) => item(source.id).content.trim());
        const firstEvidence = evidenceSources[0];
        if (sources.length === 0 || unsupported || !firstEvidence)
          return {
            kind: 'gap',
            request: { requestId: meteredRequestId, modelId: selectedModel?.id ?? null },
            matchedEntities,
            message: 'KnowledgeBridge does not have enough information to answer this confidently.',
            sources,
          };
        return {
          kind: 'answer',
          request: { requestId: meteredRequestId, modelId: selectedModel?.id ?? null },
          matchedEntities,
          answer: evidenceSources.map((source) => source.snippet).join('\n\n'),
          sources,
          summary: { text: firstEvidence.snippet, sourceIds: [firstEvidence.id] },
          sections: evidenceSources.map((source) => ({
            title: source.title,
            content: source.snippet,
            sourceIds: [source.id],
          })),
          citations: evidenceSources.map((source) => ({
            sourceId: source.id,
            snippet: source.snippet,
          })),
        };
      } catch (error) {
        outcome =
          signal?.aborted || (error instanceof ServiceError && error.code === 'cancelled')
            ? 'cancelled'
            : 'failed';
        throw error;
      } finally {
        if (meteredActor) {
          usageActors.set(meteredActor.id, { ...meteredActor });
          usageRequests.push(
            usageRequestSchema.parse({
              userId: meteredActor.id,
              userName: meteredActor.name,
              requestId: meteredRequestId,
              occurredAt: new Date(began).toISOString(),
              operation: input.mode === 'search' ? 'Search' : 'AI requests',
              modelId:
                input.mode === 'synthesis' ? (selectedModel?.id ?? input.modelId ?? null) : null,
              modelName: selectedModel?.name ?? null,
              execution: 'local',
              status: outcome,
              latencyMs: Math.max(0, Date.now() - began),
            }),
          );
          if (usageRequests.length > 2000) {
            usageRequests.shift();
            usageTruncated = true;
          }
        }
      }
    },
    async create(value, requestId) {
      const user = await authorize(true);
      return insert(value, requestId, 'note', user.name);
    },
    async upload(file, requestId, metadata) {
      const user = await authorize(true);
      const prior = requests.get(requestId);
      if (prior && item(prior.itemId).attachments !== undefined)
        throw new ServiceError(
          'validation',
          'This source is now a workspace. Use workspace editing.',
        );
      const content = await extractDocumentText(file);
      if (readUser() !== user) throw new ServiceError('unauthenticated');
      if (content.includes('\u0000') || content.includes('\ufffd'))
        throw new ServiceError('validation', 'Choose a valid UTF-8 text file.');
      const parsed = knowledgeInputSchema.safeParse({
        ...metadata,
        title: metadata?.title ?? file.name.replace(/\.[^.]+$/, '').slice(0, 120),
        content,
      });
      if (!parsed.success)
        throw new ServiceError(
          'validation',
          'The document needs readable text and a title up to 120 characters.',
        );
      const extension = file.name.split('.').pop()?.toLowerCase();
      const type =
        extension === 'pdf' || extension === 'docx' || extension === 'md' || extension === 'csv'
          ? extension
          : 'text';
      const created = insert({ ...parsed.data, fileName: file.name }, requestId, type, user.name);
      if (!originals.has(created.id)) originals.set(created.id, file);
      extracted.set(created.id, content);
      return created;
    },
    async update(id, input) {
      await authorize(true);
      const value = item(id);
      if (locks.has(id))
        throw new ServiceError('validation', 'Unlock this protected item before editing.');
      Object.assign(value, input, { status: 'pending' });
      started.set(id, Date.now());
      counts.ingestion += 1;
      return { ...value };
    },
    async retryIngestion(id) {
      await authorize(true);
      const value = item(id);
      if (locks.has(id))
        throw new ServiceError('validation', 'Unlock this protected item before retrying.');
      if (value.status !== 'failed')
        throw new ServiceError('validation', 'Only failed items can be retried.');
      value.status = 'pending';
      started.set(id, Date.now());
      counts.ingestion += 1;
      return { ...value };
    },
    async setLocked(id, locked) {
      await authorize(true);
      const value = item(id);
      if (locks.has(id))
        throw new ServiceError(
          'validation',
          'This source has legacy PIN protection. Migrate that protection before using retrieval locks.',
        );
      value.hidden = locked;
    },
    async softDelete(id, pin) {
      const user = await authorize(true);
      const value = item(id);
      if (value.hidden) throw new ServiceError('validation', 'This item is already hidden.');
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const verifier = await derivePin(pin, salt.buffer);
      if (readUser() !== user) throw new ServiceError('unauthenticated');
      if (item(id).hidden) throw new ServiceError('validation', 'This item is already hidden.');
      locks.set(id, { salt: salt.buffer, verifier, failures: 0, retryAfter: 0 });
      value.hidden = true;
    },
    async restore(id, pin) {
      const user = await authorize(true);
      const value = item(id);
      const lock = locks.get(id);
      if (!value.hidden || !lock)
        throw new ServiceError('validation', 'No restorable PIN lock was found.');
      if (Date.now() < lock.retryAfter)
        throw new ServiceError('validation', 'Too many attempts. Wait one minute.');
      const verifier = await derivePin(pin, lock.salt);
      if (readUser() !== user) throw new ServiceError('unauthenticated');
      if (locks.get(id) !== lock || !item(id).hidden)
        throw new ServiceError('validation', 'This lock changed. Retry with the current list.');
      if (Date.now() < lock.retryAfter)
        throw new ServiceError('validation', 'Too many attempts. Wait one minute.');
      if (!matchesPin(verifier, lock.verifier)) {
        lock.failures += 1;
        if (lock.failures >= 5) {
          lock.retryAfter = Date.now() + 60_000;
          lock.failures = 0;
        }
        throw new ServiceError('validation', 'Incorrect PIN.');
      }
      value.hidden = false;
      locks.delete(id);
    },
    async delete(id) {
      await authorize(true);
      item(id);
      purge(id);
    },
  });
  return {
    knowledge,
    trash: createTrashService({
      async list(signal) {
        await authorize(true, signal);
        return trashState();
      },
      async move(id) {
        await authorize(true);
        item(id);
        const trashedAt = new Date(Date.now()).toISOString();
        trashed.set(id, {
          trashedAt,
          purgeAt: new Date(purgeTime(trashedAt, retentionDays)).toISOString(),
        });
      },
      async restore(id) {
        await authorize(true);
        if (!trashed.has(id)) throw new ServiceError('not-found');
        trashed.delete(id);
      },
      async delete(id) {
        await authorize(true);
        if (!trashed.has(id)) throw new ServiceError('not-found');
        purge(id);
      },
      async empty() {
        await authorize(true);
        for (const id of [...trashed.keys()]) purge(id);
      },
      async setRetention(days) {
        await authorize(true);
        retentionDays = days;
        return trashState();
      },
      async deleteFile(id, fileId) {
        await authorize(true);
        const value = items.get(id);
        if (!value || !trashed.has(id)) throw new ServiceError('not-found');
        if (value.fileName && fileId === id) {
          originals.delete(id);
          extracted.delete(id);
          delete value.fileName;
          value.attachments = [];
          value.content = value.workspaceNotes ?? '';
        } else {
          if (!value.attachments?.some((file) => file.id === fileId))
            throw new ServiceError('not-found');
          value.attachments = value.attachments.filter((file) => file.id !== fileId);
          originals.delete(id + ':' + fileId);
          extracted.delete(id + ':' + fileId);
          value.content = workspaceContent(value);
        }
        value.status = 'pending';
        started.set(id, Date.now());
      },
    }),
    files: createFileService({
      async saveWorkspace(input, requestId) {
        const user = await authorize(true);
        const { files, ...description } = input;
        const fingerprint = JSON.stringify(description);
        const prior = workspaceSaves.get(requestId);
        if (prior) {
          if (
            prior.fingerprint !== fingerprint ||
            files.length !== prior.files.length ||
            files.some((file, index) => file !== prior.files[index])
          )
            throw new ServiceError('validation', 'This save retry differs from the original.');
          return { ...item(prior.resultId) };
        }
        const before = input.workspaceId ? item(input.workspaceId) : undefined;
        if (input.workspaceId && locks.has(input.workspaceId))
          throw new ServiceError('validation', 'Unhide this workspace before editing.');
        if (
          !before &&
          (input.removeOriginal ||
            input.removeFileIds.length ||
            (!files.length && !input.notes.trim()))
        )
          throw new ServiceError('validation', 'Add knowledge or files to a new workspace.');
        if (input.removeOriginal && !before?.fileName)
          throw new ServiceError('validation', 'No original file exists.');
        if (input.removeFileIds.some((id) => !before?.attachments?.some((file) => file.id === id)))
          throw new ServiceError('not-found');
        const versionOf = (value: KnowledgeItem) => JSON.stringify({ ...value, status: undefined });
        const version = before ? versionOf(before) : '';
        const prepared = await prepareFiles(files, user);
        if (readUser() !== user) throw new ServiceError('unauthenticated');
        const completedRetry = workspaceSaves.get(requestId);
        if (completedRetry) {
          if (
            completedRetry.fingerprint !== fingerprint ||
            files.length !== completedRetry.files.length ||
            files.some((file, index) => file !== completedRetry.files[index])
          )
            throw new ServiceError('validation', 'This save retry differs from the original.');
          return { ...item(completedRetry.resultId) };
        }
        const current = input.workspaceId ? item(input.workspaceId) : undefined;
        if (
          (input.workspaceId && locks.has(input.workspaceId)) ||
          (current && versionOf(current) !== version)
        )
          throw new ServiceError('validation', 'This workspace changed. Reload before saving.');
        const value: KnowledgeItem = current
          ? { ...current, attachments: [...(current.attachments ?? [])] }
          : {
              ...input.metadata,
              id: crypto.randomUUID(),
              content: '',
              type: 'note',
              owner: user.name,
              createdAt: new Date().toISOString(),
              status: 'pending',
              hidden: false,
              attachments: [],
            };
        const attachments = (value.attachments ?? []).filter(
          (file) => !input.removeFileIds.includes(file.id),
        );
        if (value.fileName && !input.removeOriginal) {
          const legacyId = crypto.randomUUID();
          const original = originals.get(value.id);
          attachments.push({
            id: legacyId,
            name: value.fileName,
            size: original?.size ?? 0,
            mime: original?.type ?? '',
            status: 'ready',
          });
          if (original) originals.set(value.id + ':' + legacyId, original);
          extracted.set(value.id + ':' + legacyId, extracted.get(value.id) ?? value.content);
        }
        for (const entry of prepared) {
          attachments.push({
            id: entry.id,
            name: entry.file.name,
            size: entry.file.size,
            mime: entry.file.type,
            status: entry.status,
            ...(entry.message ? { message: entry.message } : {}),
          });
          originals.set(value.id + ':' + entry.id, entry.file);
          extracted.set(value.id + ':' + entry.id, entry.content);
        }
        for (const id of input.removeFileIds) {
          originals.delete(value.id + ':' + id);
          extracted.delete(value.id + ':' + id);
        }
        if (value.fileName) {
          originals.delete(value.id);
          extracted.delete(value.id);
          delete value.fileName;
        }
        Object.assign(value, input.metadata, {
          attachments,
          workspaceNotes: input.notes,
          type: 'note',
          status: 'pending',
        });
        value.content = workspaceContent(value);
        items.set(value.id, value);
        started.set(value.id, Date.now());
        counts.ingestion += 1;
        workspaceSaves.set(requestId, { fingerprint, files: [...files], resultId: value.id });
        return { ...value };
      },
      async updateMetadata(id, metadata) {
        await authorize(true);
        const value = item(id);
        if (locks.has(id))
          throw new ServiceError('validation', 'Unlock this protected workspace before editing.');
        Object.assign(value, metadata);
        return { ...value };
      },
      async uploadMany(files, requestId, metadata, workspaceId) {
        const user = await authorize(true);
        const fingerprint = JSON.stringify(metadata);
        const prior = batches.get(requestId);
        if (prior) {
          if (
            prior.workspaceId !== workspaceId ||
            prior.metadata !== fingerprint ||
            prior.files.length !== files.length ||
            files.some((file, index) => file !== prior.files[index])
          )
            throw new ServiceError('validation', 'This upload retry differs from the original.');
          return { ...item(prior.resultId) };
        }
        if (workspaceId && locks.has(workspaceId))
          throw new ServiceError('validation', 'Unhide this workspace before adding files.');
        const prepared = await prepareFiles(files, user);
        if (readUser() !== user) throw new ServiceError('unauthenticated');
        const existing = workspaceId ? item(workspaceId) : null;
        if (workspaceId && locks.has(workspaceId))
          throw new ServiceError('validation', 'This workspace was hidden during upload.');
        const value: KnowledgeItem = existing ?? {
          ...metadata,
          id: crypto.randomUUID(),
          content: '',
          type: 'note',
          owner: user.name,
          createdAt: new Date().toISOString(),
          status: 'pending',
          hidden: false,
        };
        if (existing && !existing.fileName && !existing.attachments?.length && existing.content)
          value.workspaceNotes = existing.content;
        const attachments = [...(value.attachments ?? [])];
        if (value.fileName && !attachments.length) {
          const original = originals.get(value.id);
          const legacyId = crypto.randomUUID();
          attachments.push({
            id: legacyId,
            name: value.fileName,
            size: original?.size ?? 0,
            mime: original?.type ?? '',
            status: 'ready',
            ...(!original ? { message: 'Original unavailable; upload it again.' } : {}),
          });
          if (original) originals.set(value.id + ':' + legacyId, original);
          extracted.set(value.id + ':' + legacyId, extracted.get(value.id) ?? value.content);
          originals.delete(value.id);
          extracted.delete(value.id);
        }
        for (const entry of prepared) {
          attachments.push({
            id: entry.id,
            name: entry.file.name,
            size: entry.file.size,
            mime: entry.file.type,
            status: entry.status,
            ...(entry.message ? { message: entry.message } : {}),
          });
          originals.set(value.id + ':' + entry.id, entry.file);
          extracted.set(value.id + ':' + entry.id, entry.content);
        }
        Object.assign(value, metadata, { attachments, type: 'note', status: 'pending' });
        delete value.fileName;
        value.content = workspaceContent(value);
        items.set(value.id, value);
        started.set(value.id, Date.now());
        counts.ingestion += 1;
        batches.set(requestId, {
          ...(workspaceId ? { workspaceId } : {}),
          resultId: value.id,
          files: [...files],
          metadata: fingerprint,
        });
        return { ...value };
      },
      async read(id, purpose, signal, attachmentId) {
        const user = await authorize(false, signal);
        const value = item(id);
        if (
          locks.has(id) ||
          (user.role !== 'ADMIN' && (value.hidden || value.status !== 'completed'))
        )
          throw new ServiceError('not-found');
        if (purpose === 'download' && user.role !== 'ADMIN' && !value.downloadAllowed)
          throw new ServiceError('forbidden', 'Downloads are disabled by your administrator.');
        if (value.attachments !== undefined && !attachmentId)
          throw new ServiceError('not-found', 'Choose a file from this workspace.');
        if (attachmentId && !value.attachments?.some((file) => file.id === attachmentId))
          throw new ServiceError('not-found');
        const file = originals.get(attachmentId ? id + ':' + attachmentId : id);
        if (!file)
          throw new ServiceError(
            'not-found',
            'The original file was not retained. Replace or upload it again.',
          );
        return file;
      },
      async replace(id, file, requestId, metadata) {
        const user = await authorize(true);
        const value = item(id);
        if (locks.has(id))
          throw new ServiceError(
            'validation',
            'Unlock this protected knowledge before replacing the file.',
          );
        if (value.attachments?.length)
          throw new ServiceError(
            'validation',
            'Use workspace file operations instead of replacing the whole workspace.',
          );
        const prior = replacements.get(requestId);
        const fingerprint = JSON.stringify(metadata);
        if (prior) {
          if (prior.id !== id || prior.file !== file || prior.metadata !== fingerprint)
            throw new ServiceError(
              'validation',
              'This replacement retry differs from the original.',
            );
          return { ...value };
        }
        const content = await extractDocumentText(file);
        if (readUser() !== user) throw new ServiceError('unauthenticated');
        if (locks.has(id))
          throw new ServiceError(
            'validation',
            'This knowledge was protected while reading the file.',
          );
        const parsed = knowledgeInputSchema.safeParse({
          ...metadata,
          fileName: file.name,
          content,
        });
        if (!parsed.success)
          throw new ServiceError('validation', 'Choose a readable document with a valid title.');
        const extension = file.name.split('.').pop()?.toLowerCase();
        const type =
          extension === 'pdf' || extension === 'docx' || extension === 'md' || extension === 'csv'
            ? extension
            : 'text';
        Object.assign(value, parsed.data, { type, status: 'pending' });
        originals.set(id, file);
        extracted.set(id, content);
        started.set(id, Date.now());
        counts.ingestion += 1;
        replacements.set(requestId, { id, file, metadata: fingerprint });
        return { ...value };
      },
    }),
    integrations: createDemoIntegrations(
      (signal) => authorize(false, signal),
      () => authorize(true),
      () => readUser()?.role === 'ADMIN',
    ),
    models: createModelService(async (signal) => {
      await authorize(false, signal);
      if (readModels) return readModels();
      return [
        { id: 'demo-local', name: 'Local model', hosting: 'local' },
        { id: 'demo-api', name: 'API model', hosting: 'api' },
      ];
    }),
    entities: createDemoEntityService(
      (signal) => authorize(false, signal),
      () => activeIds().map((id) => ({ ...item(id) })),
      item,
    ),
    usage: createUsageService(
      async (signal) => {
        await authorize(true, signal);
        return {
          description:
            'Local operation records and elapsed time. Provider calls, token metering and pricing are not available. Records reset on reload.',
          generatedAt: new Date().toISOString(),
          requests: usageRequests.map((row) => ({ ...row })),
          truncated: usageTruncated,
          rows: [
            {
              operation: 'Search',
              count: counts.search,
              estimatedTokens: null,
              estimatedCost: null,
            },
            {
              operation: 'AI requests',
              count: counts.synthesis,
              estimatedTokens: null,
              estimatedCost: null,
            },
            {
              operation: 'Ingestion submissions',
              count: counts.ingestion,
              estimatedTokens: null,
              estimatedCost: null,
            },
          ],
        };
      },
      {
        self: async (signal) => {
          const actor = await authorize(false, signal);
          return {
            ownerId: actor.id,
            generatedAt: new Date().toISOString(),
            truncated: usageTruncated,
            requests: usageRequests.filter((row) => row.userId === actor.id),
          };
        },
        searchEmployees: async (name, signal) => {
          await authorize(true, signal);
          return [...usageActors.values()]
            .filter((actor) => actor.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()))
            .slice(0, 1000)
            .map(({ id, name }) => ({ id, name }));
        },
        employees: async (signal) => {
          await authorize(true, signal);
          return [...usageActors.values()].map(({ id, name }) => ({ id, name }));
        },
        employeeCosts: async (id, signal) => {
          await authorize(true, signal);
          if (!usageActors.has(id)) throw new ServiceError('not-found');
          return {
            ownerId: id,
            description: 'Individual recorded local attempts; costs not metered.',
            rows: [],
            generatedAt: new Date().toISOString(),
            truncated: usageTruncated,
            requests: usageRequests.filter((row) => row.userId === id),
          };
        },
        employee: async (id, signal) => {
          await authorize(true, signal);
          if (!usageActors.has(id)) throw new ServiceError('not-found');
          return {
            ownerId: id,
            generatedAt: new Date().toISOString(),
            truncated: usageTruncated,
            requests: usageRequests.filter((row) => row.userId === id),
          };
        },
      },
    ),
  };
}
