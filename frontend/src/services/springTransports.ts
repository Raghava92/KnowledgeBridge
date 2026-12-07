import { trackUpload } from './activity';
import { streamQuery } from './queryProgress';
import { isMediaFile } from '../domain/media';
import { z } from 'zod';
import type { AppServices } from './ServicesProvider';
import { createBackendServices } from './backendServices';
import type { BackendTransports } from './backendServices';
import { ServiceError } from './errors';
import { createHttpClient } from './httpClient';
import type { KnowledgeInput, KnowledgeMetadata } from '../domain/knowledge';
import type { WorkspaceSaveInput } from './fileService';

type Http = ReturnType<typeof createHttpClient>;
const anything = z.unknown();
const sig = (signal?: AbortSignal) => (signal ? { signal } : {});
const notInPhaseOne = () => Promise.reject(new ServiceError('unavailable'));
const trashPath = (id: string) => '/api/trash/' + encodeURIComponent(id);
const path = (id: string) => '/api/knowledge/' + encodeURIComponent(id);
/** Recordings can be gigabytes: their upload has no client timeout (the server still limits size). */
const uploadTimeout = (file: File) => ({
  ...(isMediaFile(file.name) ? { timeout: 0 } : {}),
  ...trackUpload(file),
});

function noteBody(input: KnowledgeInput | { metadata: KnowledgeMetadata; notes: string }) {
  const meta = 'metadata' in input ? input.metadata : input;
  const content = 'metadata' in input ? input.notes : input.content;
  return {
    title: meta.title,
    description: meta.description,
    downloadAllowed: meta.downloadAllowed ?? false,
    content,
    ...(meta.accessGroup ? { group: meta.accessGroup } : {}),
    ...(meta.entities ? { entities: meta.entities } : {}),
    ...(meta.folderId ? { folderId: meta.folderId } : {}),
  };
}

/** Multipart body for the workspace endpoints: details, notes, new files and the files to remove. */
function workspaceForm(input: WorkspaceSaveInput) {
  const form = new FormData();
  const meta = input.metadata;
  form.append('title', meta.title);
  if (meta.description !== undefined) form.append('description', meta.description);
  form.append('downloadAllowed', String(meta.downloadAllowed ?? false));
  form.append('notes', input.notes);
  if (meta.accessGroup) form.append('group', meta.accessGroup);
  form.append('entities', JSON.stringify(meta.entities ?? []));
  if (meta.folderId) form.append('folder', meta.folderId);
  for (const file of input.files) form.append('files', file);
  for (const id of input.removeFileIds) form.append('removeFileIds', id);
  if (input.removeOriginal) form.append('removeOriginal', 'true');
  return form;
}

function uploadForm(file: File, metadata?: KnowledgeMetadata) {
  const form = new FormData();
  form.append('file', file);
  if (metadata?.title) form.append('title', metadata.title);
  if (metadata?.description) form.append('description', metadata.description);
  form.append('downloadAllowed', String(metadata?.downloadAllowed ?? false));
  if (metadata?.accessGroup) form.append('group', metadata.accessGroup);
  if (metadata?.entities?.length) form.append('entities', JSON.stringify(metadata.entities));
  if (metadata?.folderId) form.append('folder', metadata.folderId);
  return form;
}

/**
 * Spring Boot transports for VITE_KB_BACKEND=spring. Services still validate every response with the zod schemas;
 * Capabilities this server does not offer (trash with PIN, file replacement, entity extraction) reject as unavailable
 * instead of faking success.
 */
export function createSpringTransports(http: Http): BackendTransports {
  const call = (config: Parameters<Http['request']>[0]) => http.request(config, anything);
  const withRequestId = (requestId: string) => ({ 'X-Request-Id': requestId });

  return {
    session: {
      getSession: (signal) => call({ method: 'GET', url: '/api/session', ...sig(signal) }),
      signIn: (input) => call({ method: 'POST', url: '/api/session/login', data: input }),
      signOut: async () => {
        await call({ method: 'POST', url: '/api/session/logout' });
      },
      changePassword: async (current, next) => {
        await call({ method: 'POST', url: '/api/session/password', data: { current, next } });
      },
      devices: (signal) => call({ method: 'GET', url: '/api/session/devices', ...sig(signal) }),
      revokeDevice: async (id) => {
        await call({ method: 'DELETE', url: '/api/session/devices/' + encodeURIComponent(id) });
      },
      revokeOtherDevices: () => call({ method: 'POST', url: '/api/session/devices/revoke-others' }),
      stepUp: (password) =>
        call({ method: 'POST', url: '/api/session/step-up', data: { password } }),
      stepUpStatus: () => call({ method: 'GET', url: '/api/session/step-up' }),
    },
    privacy: {
      documents: (signal) =>
        call({ method: 'GET', url: '/api/admin/data-policy/documents', ...sig(signal) }),
      setDocument: (id, classification) =>
        call({
          method: 'PUT',
          url: '/api/admin/data-policy/documents/' + encodeURIComponent(id),
          data: { classification },
        }),
      setFolder: (id, classification) =>
        call({
          method: 'PUT',
          url: '/api/admin/data-policy/folders/' + encodeURIComponent(id),
          data: { classification },
        }),
      models: (signal) =>
        call({ method: 'GET', url: '/api/admin/data-policy/models', ...sig(signal) }),
      setModel: (id, zeroRetention) =>
        call({
          method: 'PUT',
          url: '/api/admin/data-policy/models/' + encodeURIComponent(id),
          data: { zeroRetention },
        }),
      people: (signal) =>
        call({ method: 'GET', url: '/api/admin/data-policy/people', ...sig(signal) }),
      exportPerson: (id) => call({ method: 'GET', url: '/api/admin/personal-data/' + id }),
      erasePerson: (id, confirm) =>
        call({
          method: 'POST',
          url: '/api/admin/personal-data/' + id + '/erase',
          data: { confirm },
        }),
    },
    librarySearch: {
      search: (q, page, size, signal) =>
        call({
          method: 'GET',
          url: '/api/knowledge/search',
          params: { q, page, size },
          ...sig(signal),
        }),
    },
    maintenance: {
      status: (signal) => call({ method: 'GET', url: '/api/admin/maintenance', ...sig(signal) }),
      run: (job) => call({ method: 'POST', url: '/api/admin/maintenance/' + job + '/run' }),
      sampleOffer: (signal) => call({ method: 'GET', url: '/api/admin/samples', ...sig(signal) }),
      loadSamples: () => call({ method: 'POST', url: '/api/admin/samples' }),
    },
    webhooks: {
      list: (signal) => call({ method: 'GET', url: '/api/admin/webhooks', ...sig(signal) }),
      create: (input) => call({ method: 'POST', url: '/api/admin/webhooks', data: input }),
      remove: async (id) => {
        await call({ method: 'DELETE', url: '/api/admin/webhooks/' + encodeURIComponent(id) });
      },
      test: (id) =>
        call({ method: 'POST', url: '/api/admin/webhooks/' + encodeURIComponent(id) + '/test' }),
    },
    budgets: {
      list: (signal) => call({ method: 'GET', url: '/api/admin/budgets', ...sig(signal) }),
      set: (groupId, monthlyLimit, currency) =>
        call({
          method: 'PUT',
          url: '/api/admin/budgets/' + encodeURIComponent(groupId),
          data: { monthlyLimit, currency },
        }),
      remove: async (groupId) => {
        await call({ method: 'DELETE', url: '/api/admin/budgets/' + encodeURIComponent(groupId) });
      },
    },
    duplicates: {
      list: (signal) => call({ method: 'GET', url: '/api/admin/duplicates', ...sig(signal) }),
      keep: (hash, keepId) =>
        call({ method: 'POST', url: '/api/admin/duplicates/keep', data: { hash, keepId } }),
      ignore: async (hash) => {
        await call({ method: 'POST', url: '/api/admin/duplicates/ignore', data: { hash } });
      },
      keepPair: async (keepId, otherId) => {
        await call({
          method: 'POST',
          url: '/api/admin/duplicates/keep-pair',
          data: { keepId, otherId },
        });
      },
      ignorePair: async (first, second) => {
        await call({
          method: 'POST',
          url: '/api/admin/duplicates/ignore-pair',
          data: { first, second },
        });
      },
      compare: (first, second, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/duplicates/compare',
          params: { first, second },
          ...sig(signal),
        }),
      check: (text) => call({ method: 'POST', url: '/api/admin/duplicates/check', data: { text } }),
      checkFile: (file) => {
        const form = new FormData();
        form.append('file', file);
        return call({ method: 'POST', url: '/api/admin/duplicates/check-file', data: form });
      },
    },
    connectors: {
      mediaStatuses: (signal) =>
        call({ method: 'GET', url: '/api/knowledge/media', ...sig(signal) }),
      mediaStatus: (id, signal) =>
        call({ method: 'GET', url: path(id) + '/media/status', ...sig(signal) }),
      cancelMedia: (id) => call({ method: 'POST', url: path(id) + '/media/cancel' }),
      retryMedia: (id) => call({ method: 'POST', url: path(id) + '/media/retry' }),
      catalog: (signal) => call({ method: 'GET', url: '/api/admin/connectors', ...sig(signal) }),
      test: (provider) =>
        call({
          method: 'POST',
          url: '/api/admin/connectors/' + encodeURIComponent(provider) + '/test',
        }),
      restList: (signal) =>
        call({ method: 'GET', url: '/api/admin/connectors/rest', ...sig(signal) }),
      restSave: ({ name, ...body }) =>
        call({
          method: 'PUT',
          url: '/api/admin/connectors/rest/' + encodeURIComponent(name),
          data: body,
        }),
      restRemove: async (name) => {
        await call({
          method: 'DELETE',
          url: '/api/admin/connectors/rest/' + encodeURIComponent(name),
        });
      },
      mcpServers: (signal) =>
        call({ method: 'GET', url: '/api/admin/mcp/servers', ...sig(signal) }),
      mcpSave: ({ name, ...body }) =>
        call({
          method: 'PUT',
          url: '/api/admin/mcp/servers/' + encodeURIComponent(name),
          data: body,
        }),
      mcpRemove: async (name) => {
        await call({ method: 'DELETE', url: '/api/admin/mcp/servers/' + encodeURIComponent(name) });
      },
      mcpTest: (name) =>
        call({
          method: 'POST',
          url: '/api/admin/mcp/servers/' + encodeURIComponent(name) + '/test',
        }),
      mcpApprovals: (signal) =>
        call({ method: 'GET', url: '/api/admin/mcp/approvals', ...sig(signal) }),
      mcpDecide: (id, approve) =>
        call({
          method: 'POST',
          url:
            '/api/admin/mcp/approvals/' +
            encodeURIComponent(id) +
            (approve ? '/approve' : '/reject'),
        }),
      mcpTools: (signal) => call({ method: 'GET', url: '/api/mcp/tools', ...sig(signal) }),
      mcpCall: (server, tool, args) =>
        call({
          method: 'POST',
          url: '/api/mcp/tools/' + encodeURIComponent(server) + '/' + encodeURIComponent(tool),
          data: args,
        }),
      tokens: (signal) => call({ method: 'GET', url: '/api/me/tokens', ...sig(signal) }),
      createToken: (name, days) =>
        call({ method: 'POST', url: '/api/me/tokens', data: { name, days } }),
      revokeToken: async (id) => {
        await call({ method: 'DELETE', url: '/api/me/tokens/' + String(id) });
      },
      developer: (signal) => call({ method: 'GET', url: '/api/developer', ...sig(signal) }),
      checkToken: (secret) =>
        call({ method: 'GET', url: '/api/v1/me', headers: { Authorization: 'Bearer ' + secret } }),
      retrieval: (signal) => call({ method: 'GET', url: '/api/admin/retrieval', ...sig(signal) }),
      saveRetrieval: (settings) =>
        call({ method: 'PUT', url: '/api/admin/retrieval', data: settings }),
      bridge: (signal) => call({ method: 'GET', url: '/api/me/bridge', ...sig(signal) }),
      bridgeLink: (code) => call({ method: 'POST', url: '/api/me/bridge/link', data: { code } }),
      bridgeUnlink: (provider) =>
        call({ method: 'DELETE', url: '/api/me/bridge/link/' + provider }),
      bridgeSettings: (mirrorSlack, teamsWorkflowUrl) =>
        call({
          method: 'PUT',
          url: '/api/me/bridge/settings',
          data: { mirrorSlack, teamsWorkflowUrl },
        }),
    },
    folders: {
      list: (signal) => call({ method: 'GET', url: '/api/knowledge/folders', ...sig(signal) }),
      create: (input) => call({ method: 'POST', url: '/api/knowledge/folders', data: input }),
      update: (id, input) =>
        call({
          method: 'PUT',
          url: '/api/knowledge/folders/' + encodeURIComponent(id),
          data: input,
        }),
      remove: async (id) => {
        await call({ method: 'DELETE', url: '/api/knowledge/folders/' + encodeURIComponent(id) });
      },
      ensurePath: (path, parentId) =>
        call({ method: 'POST', url: '/api/knowledge/folders/path', data: { path, parentId } }),
      move: (ids, folderId) =>
        call({ method: 'PUT', url: '/api/knowledge/folders/items', data: { ids, folderId } }),
      merge: (id, targetId) =>
        call({
          method: 'POST',
          url: '/api/knowledge/folders/' + encodeURIComponent(id) + '/merge',
          data: { targetId },
        }),
    },
    knowledge: {
      // Streams stages and sources while the answer is prepared; falls back to the plain request when streaming fails.
      query: async (input, signal) =>
        (await streamQuery('/api/query/stream', input, signal)) ??
        call({ method: 'POST', url: '/api/query', data: input, ...sig(signal) }),
      list: (signal) => call({ method: 'GET', url: '/api/knowledge', ...sig(signal) }),
      get: (id, signal) => call({ method: 'GET', url: path(id), ...sig(signal) }),
      create: (input, requestId) =>
        call({
          method: 'POST',
          url: '/api/knowledge',
          data: noteBody(input),
          headers: withRequestId(requestId),
        }),
      upload: (file, requestId, metadata) =>
        call({
          method: 'POST',
          url: '/api/knowledge/workspace',
          data: uploadForm(file, metadata),
          headers: withRequestId(requestId),
          ...uploadTimeout(file),
        }),
      expandArchive: async (file, signal) => {
        const form = new FormData();
        form.append('file', file);
        return http.request(
          {
            method: 'POST',
            url: '/api/knowledge/archives/expand',
            data: form,
            responseType: 'blob',
            timeout: 0,
            ...sig(signal),
          },
          z.instanceof(Blob),
        );
      },
      update: (id, input) => call({ method: 'PUT', url: path(id), data: noteBody(input) }),
      retryIngestion: (id) => call({ method: 'POST', url: path(id) + '/retry' }),
      setLocked: async (id, locked) => {
        await call({ method: 'PUT', url: path(id) + '/lock', data: { locked } });
      },
      // Legacy PIN protection is superseded by retrieval locks (setLocked); Trash is the delete path.
      softDelete: notInPhaseOne,
      restore: notInPhaseOne,
      delete: async (id) => {
        await call({ method: 'DELETE', url: path(id) });
      },
    },
    trash: {
      list: (signal) => call({ method: 'GET', url: '/api/trash', ...sig(signal) }),
      move: async (id) => {
        await call({ method: 'POST', url: trashPath(id) });
      },
      restore: async (id) => {
        await call({ method: 'POST', url: trashPath(id) + '/restore' });
      },
      delete: async (id) => {
        await call({ method: 'DELETE', url: trashPath(id) });
      },
      deleteFile: async (id, fileId) => {
        await call({
          method: 'DELETE',
          url: trashPath(id) + '/files/' + encodeURIComponent(fileId),
        });
      },
      empty: async (confirmation) => {
        await call({ method: 'DELETE', url: '/api/trash', params: { confirm: confirmation } });
      },
      setRetention: (days) => call({ method: 'PUT', url: '/api/trash/retention', data: { days } }),
      restoreFolder: async (id) => {
        await call({
          method: 'POST',
          url: '/api/trash/folders/' + encodeURIComponent(id) + '/restore',
        });
      },
      deleteFolder: async (id) => {
        await call({ method: 'DELETE', url: '/api/trash/folders/' + encodeURIComponent(id) });
      },
    },
    files: {
      saveWorkspace: (input, requestId) => {
        // An existing item is always saved through the workspace endpoint; a new one with a single file and no notes keeps
        // the original single-file path, anything richer becomes a workspace.
        if (input.workspaceId)
          return call({
            method: 'PUT',
            url: path(input.workspaceId) + '/workspace',
            data: workspaceForm(input),
            headers: withRequestId(requestId),
          });
        if (input.files.length === 1 && !input.notes.trim())
          return call({
            method: 'POST',
            url: '/api/knowledge/workspace',
            data: uploadForm(input.files[0]!, input.metadata),
            headers: withRequestId(requestId),
            ...uploadTimeout(input.files[0]!),
          });
        if (input.files.length)
          return call({
            method: 'POST',
            url: '/api/knowledge/workspaces',
            data: workspaceForm(input),
            headers: withRequestId(requestId),
          });
        return call({
          method: 'POST',
          url: '/api/knowledge',
          data: noteBody(input),
          headers: withRequestId(requestId),
        });
      },
      async read(id, _purpose, signal, attachmentId) {
        const item = z
          .object({
            fileName: z.string().min(1).optional(),
            attachments: z.array(z.object({ id: z.string(), name: z.string().min(1) })).optional(),
          })
          .parse(await call({ method: 'GET', url: path(id), ...sig(signal) }));
        const name = attachmentId
          ? item.attachments?.find((file) => file.id === attachmentId)?.name
          : item.fileName;
        if (!name) throw new ServiceError('not-found');
        const url = attachmentId
          ? path(id) + '/files/' + encodeURIComponent(attachmentId)
          : path(id) + '/file';
        const blob = await http.request(
          { method: 'GET', url, responseType: 'blob', ...sig(signal) },
          z.instanceof(Blob),
        );
        return new File([blob], name, { type: blob.type });
      },
      replace: (id, file, requestId, metadata) => {
        const form = new FormData();
        form.append('file', file);
        form.append('title', metadata.title);
        if (metadata.description !== undefined) form.append('description', metadata.description);
        form.append('downloadAllowed', String(metadata.downloadAllowed ?? false));
        return call({
          method: 'POST',
          url: path(id) + '/replace',
          data: form,
          headers: withRequestId(requestId),
        });
      },
    },
    entities: {
      forSource: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/entities/source/' + encodeURIComponent(id),
          ...sig(signal),
        }),
      choices: (signal) => call({ method: 'GET', url: '/api/entities', ...sig(signal) }),
    },
    access: {
      users: (signal) => call({ method: 'GET', url: '/api/admin/users', ...sig(signal) }),
      groups: (signal) => call({ method: 'GET', url: '/api/admin/groups', ...sig(signal) }),
      createUser: (input) => call({ method: 'POST', url: '/api/admin/users', data: input }),
      updateUser: (id, input) =>
        call({ method: 'PUT', url: '/api/admin/users/' + encodeURIComponent(id), data: input }),
      resetPassword: async (id, password) => {
        await call({
          method: 'POST',
          url: '/api/admin/users/' + encodeURIComponent(id) + '/password',
          data: { password },
        });
      },
      unlock: (id) =>
        call({ method: 'POST', url: '/api/admin/users/' + encodeURIComponent(id) + '/unlock' }),
      resetSecurity: (id) =>
        call({
          method: 'POST',
          url: '/api/admin/users/' + encodeURIComponent(id) + '/reset-security',
        }),
      signOutEverywhere: (id) =>
        call({ method: 'POST', url: '/api/admin/users/' + encodeURIComponent(id) + '/sign-out' }),
      freeze: (id, frozen) =>
        call({
          method: 'POST',
          url: '/api/admin/users/' + encodeURIComponent(id) + '/freeze',
          data: { frozen },
        }),
      domains: (signal) =>
        call({ method: 'GET', url: '/api/admin/access-domains', ...(signal ? { signal } : {}) }),
      saveDomains: (rules) =>
        call({ method: 'PUT', url: '/api/admin/access-domains', data: { rules } }),
      signUp: (signal) =>
        call({ method: 'GET', url: '/api/admin/access-sign-up', ...(signal ? { signal } : {}) }),
      setSignUp: (open) =>
        call({ method: 'PUT', url: '/api/admin/access-sign-up', data: { open } }),
      sso: (signal) =>
        call({ method: 'GET', url: '/api/admin/sso', ...(signal ? { signal } : {}) }),
      saveSso: (provider, update) =>
        call({
          method: 'PUT',
          url: '/api/admin/sso/' + encodeURIComponent(provider),
          data: update,
        }),
      trashUser: async (id) => {
        await call({
          method: 'POST',
          url: '/api/admin/users/' + encodeURIComponent(id) + '/trash',
        });
      },
      restoreUser: (id) =>
        call({ method: 'POST', url: '/api/admin/users/' + encodeURIComponent(id) + '/restore' }),
      trash: (signal) => call({ method: 'GET', url: '/api/admin/trash', ...sig(signal) }),
      trashGroup: async (id) => {
        await call({
          method: 'POST',
          url: '/api/admin/groups/' + encodeURIComponent(id) + '/trash',
        });
      },
      restoreGroup: (id) =>
        call({ method: 'POST', url: '/api/admin/groups/' + encodeURIComponent(id) + '/restore' }),
      deleteUser: async (id, confirmEmail) => {
        await call({
          method: 'DELETE',
          url: '/api/admin/users/' + encodeURIComponent(id),
          params: { confirm: confirmEmail },
        });
      },
      capabilities: (signal) =>
        call({ method: 'GET', url: '/api/admin/groups/capabilities', ...sig(signal) }),
      createGroup: (input) => call({ method: 'POST', url: '/api/admin/groups', data: input }),
      updateGroup: (id, input) =>
        call({ method: 'PUT', url: '/api/admin/groups/' + encodeURIComponent(id), data: input }),
      deleteGroup: async (id, confirm) => {
        await call({
          method: 'DELETE',
          url: '/api/admin/groups/' + encodeURIComponent(id),
          params: { confirm },
        });
      },
      groupMembers: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/groups/' + encodeURIComponent(id) + '/members',
          ...sig(signal),
        }),
      changeMembers: (id, add, remove) =>
        call({
          method: 'PUT',
          url: '/api/admin/groups/' + encodeURIComponent(id) + '/members',
          data: { add: add.map(Number), remove: remove.map(Number) },
        }),
      moveMembers: async (from, to, people) => {
        await call({
          method: 'POST',
          url: '/api/admin/groups/' + encodeURIComponent(from) + '/move-members',
          data: { to, people: people.map(Number) },
        });
      },
      audit: (limit, signal) =>
        call({ method: 'GET', url: '/api/admin/audit', params: { limit }, ...sig(signal) }),
      setTrashRetention: (days) =>
        call({ method: 'PUT', url: '/api/admin/trash/retention', data: { retentionDays: days } }),
      stepUp: (signal) =>
        call({ method: 'GET', url: '/api/admin/security/step-up', ...sig(signal) }),
      setStepUp: (required) =>
        call({ method: 'PUT', url: '/api/admin/security/step-up', data: { required } }),
      clearAudit: async (confirm) => {
        await call({ method: 'DELETE', url: '/api/admin/audit', params: { confirm } });
      },
      cache: (signal) => call({ method: 'GET', url: '/api/admin/cache', ...sig(signal) }),
      saveCache: (change) => call({ method: 'PUT', url: '/api/admin/cache', data: change }),
      clearCache: () => call({ method: 'DELETE', url: '/api/admin/cache' }),
      cacheEntries: (query, page, size, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/cache/entries',
          params: { query, page, size },
          ...sig(signal),
        }),
      removeCacheEntry: async (key) => {
        await call({
          method: 'DELETE',
          url: '/api/admin/cache/entries/' + encodeURIComponent(key),
        });
      },
      removeCacheBySource: (sourceId) =>
        call({ method: 'DELETE', url: '/api/admin/cache/entries', params: { source: sourceId } }),
      health: (signal) => call({ method: 'GET', url: '/api/admin/health', ...sig(signal) }),
      startReindex: () => call({ method: 'POST', url: '/api/admin/reindex' }),
      testModel: () => call({ method: 'POST', url: '/api/admin/health/model' }),
      reindexProgress: (signal) =>
        call({ method: 'GET', url: '/api/admin/reindex', ...sig(signal) }),
    },
    // Sign-in security flows: the server owns every step; secrets travel only in these request bodies.
    security: {
      publicConfiguration: (signal) =>
        call({ method: 'GET', url: '/api/security/public', ...sig(signal) }),
      ssoResult: (signal) =>
        call({ method: 'GET', url: '/api/security/sso/result', ...sig(signal) }),
      start: (signal) => call({ method: 'GET', url: '/api/setup', ...sig(signal) }),
      firstAdmin: (input) => call({ method: 'POST', url: '/api/setup/first-admin', data: input }),
      replaceAdmin: (input) =>
        call({ method: 'POST', url: '/api/setup/replace-admin', data: input }),
      demoSignIn: (role) =>
        call({ method: 'POST', url: '/api/setup/demo/' + (role === 'ADMIN' ? 'admin' : 'user') }),
      profile: (signal) => call({ method: 'GET', url: '/api/security/profile', ...sig(signal) }),
      begin: (command, signal) =>
        call({ method: 'POST', url: '/api/security/begin', data: command, ...sig(signal) }),
      advance: (flowId, proof, signal) =>
        call({
          method: 'POST',
          url: '/api/security/flows/' + encodeURIComponent(flowId) + '/advance',
          data: proof,
          ...sig(signal),
        }),
      cancel: async (flowId) => {
        await call({ method: 'DELETE', url: '/api/security/flows/' + encodeURIComponent(flowId) });
      },
    },
    // Answer-issue reports: users submit, administrators review; users see only their own.
    modelReports: {
      list: (signal) => call({ method: 'GET', url: '/api/reports', ...sig(signal) }),
      submit: (value) => call({ method: 'POST', url: '/api/reports', data: value }),
      review: (id, status, resolution) =>
        call({
          method: 'PUT',
          url: '/api/reports/' + encodeURIComponent(id) + '/review',
          data: { status, resolution },
        }),
    },
    models: (signal) => call({ method: 'GET', url: '/api/models', ...sig(signal) }),
    modelAdmin: {
      list: (signal) => call({ method: 'GET', url: '/api/admin/models', ...sig(signal) }),
      localOptions: (signal) =>
        call({ method: 'GET', url: '/api/admin/models/local/options', ...sig(signal) }),
      discoverLocal: (endpoint, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/models/local/installed',
          params: { runtime: endpoint.endsWith(':11435') ? 'ssh' : 'pc' },
          ...sig(signal),
        }),
      importWeights: (path, name) =>
        call({ method: 'POST', url: '/api/admin/models/local/import', data: { path, name } }),
      importStatus: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/models/local/import/' + encodeURIComponent(id),
          ...sig(signal),
        }),
      // The API key travels only in this request body; responses report credentialConfigured, never the key.
      save: (input) =>
        input.id
          ? call({
              method: 'PUT',
              url: '/api/admin/models/' + encodeURIComponent(input.id),
              data: input,
            })
          : call({ method: 'POST', url: '/api/admin/models', data: input }),
      remove: async (id) => {
        await call({ method: 'DELETE', url: '/api/admin/models/' + encodeURIComponent(id) });
      },
      reorder: (ids) => call({ method: 'PUT', url: '/api/admin/models/order', data: { ids } }),
      setIcon: (id, icon) =>
        call({
          method: 'PUT',
          url: '/api/admin/appearance/model/' + encodeURIComponent(id),
          data: { icon },
        }),
      listTrash: (signal) =>
        call({ method: 'GET', url: '/api/admin/models/trash', ...sig(signal) }),
      restore: async (id) => {
        await call({
          method: 'POST',
          url: '/api/admin/models/' + encodeURIComponent(id) + '/restore',
        });
      },
      purge: async (id) => {
        await call({
          method: 'DELETE',
          url: '/api/admin/models/' + encodeURIComponent(id) + '/permanent',
        });
      },
      setEnabled: (id, enabled) =>
        call({
          method: 'PUT',
          url: '/api/admin/models/' + encodeURIComponent(id) + '/enabled',
          data: { enabled },
        }),
      test: (id) =>
        call({ method: 'POST', url: '/api/admin/models/' + encodeURIComponent(id) + '/test' }),
      verifyPricing: (id) =>
        call({
          method: 'POST',
          url: '/api/admin/models/' + encodeURIComponent(id) + '/pricing-check',
        }),
      pricingAlerts: (signal) =>
        call({ method: 'GET', url: '/api/admin/models/pricing-alerts', ...sig(signal) }),
      modelHealth: (signal) =>
        call({ method: 'GET', url: '/api/admin/models/health', ...sig(signal) }),
      getDefaultPolicy: (signal) =>
        call({ method: 'GET', url: '/api/admin/models/default-policy', ...sig(signal) }),
      setDefaultPolicy: (policy) =>
        call({ method: 'PUT', url: '/api/admin/models/default-policy', data: policy }),
    },
    productivity: {
      sourceInfo: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/sources/' + encodeURIComponent(id) + '/info',
          ...sig(signal),
        }),
      people: (signal) => call({ method: 'GET', url: '/api/people', ...sig(signal) }),
      reviews: (signal) => call({ method: 'GET', url: '/api/reviews', ...sig(signal) }),
      saveReview: (input) => call({ method: 'PUT', url: '/api/reviews', data: input }),
      requests: (signal) => call({ method: 'GET', url: '/api/requests', ...sig(signal) }),
      createRequest: (input) => call({ method: 'POST', url: '/api/requests', data: input }),
      deleteRequest: (id) =>
        call({ method: 'DELETE', url: '/api/requests/' + encodeURIComponent(id) }),
      updateRequest: (input) =>
        call({
          method: 'PUT',
          url: '/api/requests/' + encodeURIComponent(input.id),
          data: { status: input.status, resolutionSourceId: input.resolutionSourceId },
        }),
    },
    // Availability and draft settings only: connecting a provider needs OAuth client registration, which is not available yet.
    // Chat history: each person's own chats; the server refuses anyone else's.
    chats: {
      list: (signal) => call({ method: 'GET', url: '/api/chats', ...sig(signal) }),
      save: (id, chat) =>
        call({ method: 'PUT', url: '/api/chats/' + encodeURIComponent(id), data: chat }),
      remove: (id) => call({ method: 'DELETE', url: '/api/chats/' + encodeURIComponent(id) }),
      clear: () => call({ method: 'DELETE', url: '/api/chats' }),
    },
    alerts: {
      reminders: (signal) => call({ method: 'GET', url: '/api/reminders', ...sig(signal) }),
      addReminder: (input) => call({ method: 'POST', url: '/api/reminders', data: input }),
      completeReminder: (id, done) =>
        call({ method: 'PUT', url: '/api/reminders/' + encodeURIComponent(id), data: { done } }),
      removeReminder: async (id) => {
        await call({ method: 'DELETE', url: '/api/reminders/' + encodeURIComponent(id) });
      },
      // Polled every 20 seconds: marked as background so it never keeps an administrator's session alive.
      notifications: (signal) =>
        call({
          method: 'GET',
          url: '/api/notifications',
          headers: { 'X-KB-Background': 'true' },
          ...sig(signal),
        }),
      addNotification: (input) => call({ method: 'POST', url: '/api/notifications', data: input }),
      markRead: async (ids) => {
        await call({ method: 'POST', url: '/api/notifications/read', data: { ids: ids ?? [] } });
      },
      removeNotification: async (id) => {
        await call({ method: 'DELETE', url: '/api/notifications/' + encodeURIComponent(id) });
      },
      clearNotifications: async () => {
        await call({ method: 'DELETE', url: '/api/notifications' });
      },
    },
    library: {
      list: (kind, signal, trashed) =>
        call({
          method: 'GET',
          url: '/api/library/items',
          params: { kind, ...(trashed ? { trashed: true } : {}) },
          ...sig(signal),
        }),
      add: (input) => call({ method: 'POST', url: '/api/library/items', data: input }),
      get: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/library/items/' + encodeURIComponent(id),
          ...sig(signal),
        }),
      update: (id, input) =>
        call({ method: 'PUT', url: '/api/library/items/' + encodeURIComponent(id), data: input }),
      remove: async (id, permanent) => {
        await call({
          method: 'DELETE',
          url: '/api/library/items/' + encodeURIComponent(id),
          ...(permanent ? { params: { permanent: true } } : {}),
        });
      },
      restore: async (id) => {
        await call({
          method: 'POST',
          url: '/api/library/items/' + encodeURIComponent(id) + '/restore',
        });
      },
    },
    plugins: {
      custom: (signal) => call({ method: 'GET', url: '/api/plugins/custom', ...sig(signal) }),
      get: (key, signal) =>
        call({
          method: 'GET',
          url: '/api/admin/plugins/' + encodeURIComponent(key),
          ...sig(signal),
        }),
      create: (input) => call({ method: 'POST', url: '/api/admin/plugins', data: input }),
      update: (key, input) =>
        call({ method: 'PUT', url: '/api/admin/plugins/' + encodeURIComponent(key), data: input }),
      setEnabled: (key, enabled) =>
        call({
          method: 'PUT',
          url: '/api/admin/plugins/' + encodeURIComponent(key) + '/enabled',
          data: { enabled },
        }),
      setActive: (key, active) =>
        call({
          method: 'PUT',
          url: '/api/admin/plugins/' + encodeURIComponent(key) + '/active',
          data: { active },
        }),
      remove: async (key) => {
        await call({ method: 'DELETE', url: '/api/admin/plugins/' + encodeURIComponent(key) });
      },
      setLook: (key, look) =>
        call({
          method: 'PUT',
          url: '/api/admin/appearance/plugin/' + encodeURIComponent(key),
          data: look,
        }),
      trash: async (key) => {
        await call({
          method: 'POST',
          url: '/api/admin/plugins/' + encodeURIComponent(key) + '/trash',
        });
      },
      restore: (key) =>
        call({ method: 'POST', url: '/api/admin/plugins/' + encodeURIComponent(key) + '/restore' }),
      trashed: (signal) => call({ method: 'GET', url: '/api/admin/plugins/trash', ...sig(signal) }),
      removed: (signal) =>
        call({ method: 'GET', url: '/api/admin/plugins/removed', ...sig(signal) }),
      addBack: (key) =>
        call({
          method: 'POST',
          url: '/api/admin/plugins/' + encodeURIComponent(key) + '/add-back',
        }),
      linkAccount: (key, token) =>
        call({
          method: 'PUT',
          url: '/api/plugins/' + encodeURIComponent(key) + '/account',
          data: { token },
        }),
      unlinkAccount: async (key) => {
        await call({
          method: 'DELETE',
          url: '/api/plugins/' + encodeURIComponent(key) + '/account',
        });
      },
    },
    integrations: {
      list: (signal) => call({ method: 'GET', url: '/api/integrations', ...sig(signal) }),
      saveDraft: (value) =>
        call({
          method: 'PUT',
          url: '/api/integrations/' + encodeURIComponent(value.provider),
          data: {
            scopes: value.scopes,
            syncPolicy: value.syncPolicy,
            groupId: value.groupId ?? null,
            sourceGroups: value.sourceGroups,
          },
        }),
      connect: (provider) =>
        call({
          method: 'POST',
          url: '/api/integrations/' + encodeURIComponent(provider) + '/connect',
        }),
      disconnect: async (provider) => {
        await call({
          method: 'DELETE',
          url: '/api/integrations/' + encodeURIComponent(provider) + '/connection',
        });
      },
      sync: (provider) =>
        call({
          method: 'POST',
          url: '/api/integrations/' + encodeURIComponent(provider) + '/sync',
        }),
      runs: (provider, signal) =>
        call({
          method: 'GET',
          url: '/api/integrations/' + encodeURIComponent(provider) + '/runs',
          ...sig(signal),
        }),
      setEnabled: (provider, enabled) =>
        call({
          method: 'PUT',
          url: '/api/integrations/' + encodeURIComponent(provider) + '/enabled',
          data: { enabled },
        }),
      signInApps: (signal) =>
        call({ method: 'GET', url: '/api/admin/plugin-apps', ...sig(signal) }),
      saveSignInApp: (id, value) =>
        call({
          method: 'PUT',
          url: '/api/admin/plugin-apps/' + encodeURIComponent(id),
          data: value,
        }),
      removeSignInApp: (id) =>
        call({ method: 'DELETE', url: '/api/admin/plugin-apps/' + encodeURIComponent(id) }),
      setLook: (provider, look) =>
        call({
          method: 'PUT',
          url: '/api/admin/appearance/plugin/' + encodeURIComponent(provider),
          data: look,
        }),
    },
    usageAccess: {
      history: (signal) => call({ method: 'GET', url: '/api/usage?history=true', ...sig(signal) }),
      reset: () => call({ method: 'POST', url: '/api/usage/reset' }),
      undoReset: () => call({ method: 'DELETE', url: '/api/usage/reset' }),
      self: (signal) => call({ method: 'GET', url: '/api/usage/self', ...sig(signal) }),
      employees: (signal) => call({ method: 'GET', url: '/api/usage/employees', ...sig(signal) }),
      employee: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/usage/employees/' + encodeURIComponent(id),
          ...sig(signal),
        }),
      employeeCosts: (id, signal) =>
        call({
          method: 'GET',
          url: '/api/usage/employees/' + encodeURIComponent(id) + '/costs',
          ...sig(signal),
        }),
    },
    usage: (signal) => call({ method: 'GET', url: '/api/usage', ...sig(signal) }),
  };
}

/** Same-origin by default: the Vite dev server proxies /api to Spring Boot, so cookies and CSRF stay first-party. */
export function createSpringServices(baseUrl: string = window.location.origin): AppServices {
  return createBackendServices(
    createSpringTransports(
      createHttpClient({ springBootBaseUrl: baseUrl, timeoutMs: 120_000, withCredentials: true }),
    ),
  );
}
