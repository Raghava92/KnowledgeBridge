import { describe, expect, it } from 'vitest';
import { createBackendServices } from '../src/services/backendServices';
import { ServiceError } from '../src/services/errors';
import { createSpringTransports } from '../src/services/springTransports';

type Call = {
  method?: string;
  url?: string;
  data?: unknown;
  params?: unknown;
  headers?: Record<string, string>;
};

function harness(responses: Record<string, unknown>) {
  const calls: Call[] = [];
  const http = {
    request: (config: Call, schema: { parse: (value: unknown) => unknown }) => {
      calls.push(config);
      const key = `${config.method} ${config.url}`;
      if (!(key in responses)) return Promise.reject(new Error('unexpected ' + key));
      return Promise.resolve(schema.parse(responses[key]));
    },
  };
  const services = createBackendServices(createSpringTransports(http as never));
  return { calls, services };
}

const id = '95f05d09-c518-411c-99e8-839584a43ed8';
const source = {
  id,
  title: 'onboarding.md',
  type: 'md',
  owner: 'Admin',
  createdAt: '2026-10-20T23:08:44.243Z',
  rank: 1,
  snippet: 'New hire laptops',
};
const item = {
  id,
  title: 'onboarding.md',
  content: '# Onboarding',
  type: 'md',
  owner: 'Admin',
  status: 'completed',
  hidden: false,
  createdAt: '2026-10-20T23:08:44.243Z',
  downloadAllowed: false,
  fileName: 'onboarding.md',
  attachments: [
    { id, name: 'onboarding.md', size: 80, mime: 'application/octet-stream', status: 'ready' },
  ],
};

describe('spring transports', () => {
  it('reads a signed-out session as null and a signed-in one as the SPA user', async () => {
    const out = harness({ 'GET /api/session': null });
    await expect(out.services.session.getSession()).resolves.toBeNull();
    const inn = harness({ 'POST /api/session/login': { id: '1', name: 'Admin', role: 'ADMIN' } });
    await expect(
      inn.services.session.signIn({ email: 'admin@knowledgebridge.local', password: 'x' }),
    ).resolves.toEqual({ id: '1', name: 'Admin', role: 'ADMIN' });
  });

  it('accepts the backend search, answer and gap payloads', async () => {
    const request = { requestId: 'r1', modelId: 'anthropic/claude-haiku-5.5' };
    const { services, calls } = harness({
      'POST /api/query': {
        kind: 'search',
        sources: [source],
        request: { requestId: 'r', modelId: null },
      },
    });
    await expect(
      services.knowledge.query({ question: 'laptops?', mode: 'search' }),
    ).resolves.toMatchObject({ kind: 'search' });
    expect(calls[0]?.data).toMatchObject({ question: 'laptops?', mode: 'search' });

    const answer = {
      kind: 'answer',
      answer: 'Two days.',
      summary: { text: 'Two days.', sourceIds: [id] },
      citations: [{ sourceId: id, snippet: 'within two business days' }],
      sources: [source],
      request,
    };
    await expect(
      harness({ 'POST /api/query': answer }).services.knowledge.query({
        question: 'q',
        mode: 'synthesis',
      }),
    ).resolves.toMatchObject({ kind: 'answer' });

    const gap = { kind: 'gap', message: 'Not enough information.', sources: [source], request };
    await expect(
      harness({ 'POST /api/query': gap }).services.knowledge.query({
        question: 'q',
        mode: 'synthesis',
      }),
    ).resolves.toMatchObject({ kind: 'gap' });
  });

  it('rejects an answer whose citation is outside the supplied sources', async () => {
    const bad = {
      kind: 'answer',
      answer: 'x',
      citations: [{ sourceId: 'other', snippet: 's' }],
      sources: [source],
    };
    await expect(
      harness({ 'POST /api/query': bad }).services.knowledge.query({
        question: 'q',
        mode: 'synthesis',
      }),
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('lists and gets knowledge items in the frontend shape', async () => {
    const { services } = harness({
      'GET /api/knowledge': [item],
      [`GET /api/knowledge/${id}`]: item,
    });
    await expect(services.knowledge.list()).resolves.toHaveLength(1);
    await expect(services.knowledge.get(id)).resolves.toMatchObject({ id, status: 'completed' });
  });

  it('uploads a file as multipart with the request id', async () => {
    const { services, calls } = harness({
      'POST /api/knowledge/workspace': { ...item, status: 'pending' },
    });
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' });
    await services.files!.saveWorkspace!(
      {
        metadata: { title: 'A' },
        notes: '',
        files: [file],
        removeFileIds: [],
        removeOriginal: false,
      },
      'req-1',
    );
    expect(calls[0]?.data).toBeInstanceOf(FormData);
    expect(calls[0]?.headers).toEqual({ 'X-Request-Id': 'req-1' });
    expect((calls[0]?.data as FormData).get('title')).toBe('A');
  });

  it('maps Trash, retention and retrieval locks to the backend routes', async () => {
    const entry = {
      id,
      title: 'onboarding.md',
      trashedAt: '2026-10-20T10:00:00.000Z',
      purgeAt: '2026-11-19T10:00:00.000Z',
      hidden: false,
      files: [{ id, name: 'onboarding.md', size: 80 }],
    };
    const state = { retentionDays: 30, entries: [entry] };
    const { services, calls } = harness({
      'GET /api/trash': state,
      [`POST /api/trash/${id}`]: null,
      [`POST /api/trash/${id}/restore`]: null,
      [`DELETE /api/trash/${id}`]: null,
      [`DELETE /api/trash/${id}/files/f`]: null,
      'DELETE /api/trash': null,
      'PUT /api/trash/retention': { ...state, retentionDays: 7 },
      [`PUT /api/knowledge/${id}/lock`]: null,
    });
    await expect(services.trash!.list()).resolves.toMatchObject({ retentionDays: 30 });
    await services.trash!.move(id);
    await services.trash!.restore(id);
    await services.trash!.delete(id);
    await services.trash!.empty('DELETE');
    await expect(services.trash!.setRetention(7)).resolves.toMatchObject({ retentionDays: 7 });
    await services.knowledge.setLocked!(id, true);
    expect(
      calls.find((call) => call.url === '/api/trash' && call.method === 'DELETE'),
    ).toMatchObject({ params: { confirm: 'DELETE' } });
    expect(calls.at(-1)?.data).toEqual({ locked: true });
    await services.trash!.deleteFile(id, 'f');
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: `/api/trash/${id}/files/f` });
  });

  it('maps the model registry and never needs a key in a response', async () => {
    const mid = '11111111-1111-4111-8111-111111111111';
    const managed = {
      id: mid,
      provider: 'anthropic',
      purpose: 'generation',
      name: 'Claude',
      providerModel: 'claude-haiku-5-5',
      enabled: true,
      availableToUsers: true,
      temperature: 0,
      maxOutputTokens: 1000,
      hosting: 'api',
      protocol: 'anthropic',
      endpoint: 'https://api.anthropic.com',
      authentication: 'api-key',
      credentialConfigured: true,
      status: 'untested',
    };
    const { services, calls } = harness({
      'GET /api/models': [{ id: mid, name: 'Claude', hosting: 'api', isDefault: true }],
      'GET /api/admin/models': [managed],
      'POST /api/admin/models': managed,
      [`PUT /api/admin/models/${mid}`]: managed,
      [`POST /api/admin/models/${mid}/test`]: { ...managed, status: 'ready' },
      [`PUT /api/admin/models/${mid}/enabled`]: { ...managed, enabled: false },
      'GET /api/admin/models/default-policy': {
        strategy: 'manual',
        modelId: mid,
        lookbackDays: 30,
        minimumSamples: 5,
        currency: 'USD',
      },
    });
    await expect(services.models!.list()).resolves.toHaveLength(1);
    await expect(services.modelAdmin!.list()).resolves.toMatchObject([
      { provider: 'anthropic', credentialConfigured: true },
    ]);
    const write = {
      provider: 'anthropic',
      purpose: 'generation',
      name: 'Claude',
      providerModel: 'claude-haiku-5-5',
      enabled: true,
      availableToUsers: true,
      temperature: 0,
      maxOutputTokens: 1000,
      hosting: 'api',
      protocol: 'anthropic',
      endpoint: 'https://api.anthropic.com',
      authentication: 'api-key',
      apiKey: 'sk-test',
    } as const;
    await services.modelAdmin!.save(write);
    await services.modelAdmin!.save({ ...write, id: mid });
    await expect(services.modelAdmin!.test!(mid)).resolves.toMatchObject({ status: 'ready' });
    await expect(services.modelAdmin!.setEnabled!(mid, false)).resolves.toMatchObject({
      enabled: false,
    });
    await expect(services.modelAdmin!.getDefaultPolicy!()).resolves.toMatchObject({ modelId: mid });
    expect(
      calls.filter((call) => call.method === 'POST' && call.url === '/api/admin/models'),
    ).toHaveLength(1);
    expect(JSON.stringify(calls.filter((call) => call.method === 'GET'))).not.toContain('sk-test');
  });

  it('accepts the productivity, integration and usage payloads the backend returns', async () => {
    const cid = '22222222-2222-4222-8222-222222222222';
    const review = {
      sourceId: id,
      ownerId: '2',
      dueAt: '2030-01-01T00:00:00Z',
      outdated: false,
      lastReviewedAt: '2026-10-20T10:00:00Z',
      reviewedBy: 'Alice',
    };
    const request = {
      id: cid,
      question: 'Where?',
      context: '',
      assigneeId: '3',
      createdBy: '2',
      createdAt: '2026-10-20T10:00:00Z',
      status: 'open',
      resolutionSourceId: null,
    };
    const integration = {
      provider: 'slack',
      name: 'Slack',
      scopes: ['#general'],
      syncPolicy: 'daily',
      enabled: true,
      connection: { status: 'not-connected', accountLabel: null },
      status: 'not-connected',
      lastSyncedAt: null,
    };
    const personal = {
      ownerId: '2',
      generatedAt: '2026-10-20T10:00:00Z',
      truncated: false,
      requests: [
        {
          requestId: 'evt-1',
          occurredAt: '2026-10-20T10:00:00Z',
          operation: 'synthesis',
          modelId: null,
          modelName: null,
          inputTokens: 100,
          outputTokens: 20,
          totalTokens: 120,
        },
      ],
    };
    const report = {
      rows: [{ operation: 'search', count: 1, estimatedTokens: null, estimatedCost: null }],
      description: 'd',
      generatedAt: '2026-10-20T10:00:00Z',
      truncated: false,
      requests: [
        {
          requestId: 'evt-2',
          occurredAt: '2026-10-20T10:00:00Z',
          operation: 'search',
          userId: '2',
          userName: 'Alice',
          modelId: null,
          modelName: null,
          provider: null,
          execution: 'unknown',
          status: 'completed',
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          latencyMs: 40,
          cost: null,
        },
      ],
    };
    const { services, calls } = harness({
      'GET /api/people': [{ id: '2', name: 'Alice' }],
      'GET /api/reviews': [review],
      'PUT /api/reviews': review,
      'GET /api/requests': [request],
      [`PUT /api/requests/${cid}`]: { ...request, status: 'resolved', resolutionSourceId: id },
      'GET /api/integrations': [integration],
      'PUT /api/integrations/slack': integration,
      'PUT /api/integrations/slack/enabled': integration,
      'GET /api/usage/self': personal,
      'GET /api/usage': report,
    });
    await expect(services.productivity!.people()).resolves.toHaveLength(1);
    await expect(services.productivity!.reviews()).resolves.toMatchObject([
      { reviewedBy: 'Alice' },
    ]);
    await services.productivity!.saveReview({
      sourceId: id,
      ownerId: '2',
      dueAt: null,
      outdated: false,
      markReviewed: true,
    });
    await expect(services.productivity!.requests()).resolves.toHaveLength(1);
    await expect(
      services.productivity!.updateRequest({ id: cid, status: 'resolved', resolutionSourceId: id }),
    ).resolves.toMatchObject({ status: 'resolved' });
    await expect(services.integrations!.list()).resolves.toMatchObject([
      { provider: 'slack', status: 'not-connected' },
    ]);
    await services.integrations!.saveDraft({
      provider: 'slack',
      scopes: ['#general'],
      syncPolicy: 'daily',
    });
    await services.integrations!.setEnabled!('slack', true);
    await expect(services.usage.getSelf!('2')).resolves.toMatchObject({ ownerId: '2' });
    await expect(services.usage.get()).resolves.toMatchObject({
      requests: [{ requestId: 'evt-2' }],
    });
    expect(calls.some((call) => call.method === 'PUT' && call.url === `/api/requests/${cid}`)).toBe(
      true,
    );
  });

  it('exposes the full model registry so the AI models page shows the management UI', () => {
    const { services } = harness({});
    expect(services.modelAdmin?.setEnabled).toBeTypeOf('function');
    expect(services.modelAdmin?.getDefaultPolicy).toBeTypeOf('function');
  });

  it('maps account administration and accepts the backend user shape', async () => {
    const person = {
      id: '3',
      email: 'eng@example.com',
      name: 'Eng',
      role: 'USER',
      enabled: true,
      locked: false,
      groups: ['kb-eng'],
      createdAt: '2026-10-20T10:00:00Z',
    };
    const { services, calls } = harness({
      'GET /api/admin/users': [person],
      'GET /api/admin/groups': [
        { id: 'kb-all', name: 'Everyone' },
        { id: 'kb-eng', name: 'Engineering' },
      ],
      'POST /api/admin/users': person,
      'PUT /api/admin/users/3': { ...person, role: 'ADMIN' },
      'POST /api/admin/users/3/password': null,
      'POST /api/admin/users/3/unlock': person,
    });
    await expect(services.access!.users()).resolves.toMatchObject([
      { email: 'eng@example.com', groups: ['kb-eng'] },
    ]);
    await expect(services.access!.groups()).resolves.toHaveLength(2);
    await services.access!.createUser({
      email: 'eng@example.com',
      name: 'Eng',
      role: 'USER',
      groups: ['kb-eng'],
      password: 'a-long-passphrase-1',
    });
    await expect(
      services.access!.updateUser('3', { name: 'Eng', role: 'ADMIN', enabled: true, groups: [] }),
    ).resolves.toMatchObject({ role: 'ADMIN' });
    await services.access!.resetPassword('3', 'another-long-passphrase');
    await services.access!.unlock('3');
    expect(calls.find((call) => call.url === '/api/admin/users/3/password')?.data).toEqual({
      password: 'another-long-passphrase',
    });
  });

  it('rejects short passwords before any request is sent', async () => {
    const { services, calls } = harness({});
    await expect(services.access!.resetPassword('3', 'short')).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(
      services.access!.createUser({
        email: 'a@example.com',
        name: 'A',
        role: 'USER',
        groups: [],
        password: 'short',
      }),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(services.session.changePassword!('old', 'short')).rejects.toMatchObject({
      code: 'validation',
    });
    expect(calls).toHaveLength(0);
  });

  it('changes the password through the session route', async () => {
    const { services, calls } = harness({ 'POST /api/session/password': null });
    await services.session.changePassword!('current-password', 'a-brand-new-passphrase');
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: '/api/session/password',
      data: { current: 'current-password', next: 'a-brand-new-passphrase' },
    });
  });

  it('sends the chosen access group with notes and uploads', async () => {
    const { services, calls } = harness({
      'POST /api/knowledge': item,
      'POST /api/knowledge/workspace': { ...item, status: 'pending' },
    });
    await services.knowledge.create({ title: 'N', content: 'text', accessGroup: 'kb-eng' }, 'r1');
    expect((calls[0]?.data as { group?: string }).group).toBe('kb-eng');
    await services.knowledge.create({ title: 'N', content: 'text', accessGroup: '' }, 'r2');
    expect((calls[1]?.data as { group?: string }).group).toBeUndefined();
    await services.knowledge.upload(new File(['x'], 'a.txt'), 'r3', {
      title: 'A',
      accessGroup: 'kb-eng',
    });
    expect((calls[2]?.data as FormData).get('group')).toBe('kb-eng');
  });

  it('maps group, member, audit, health and re-index calls and validates their payloads', async () => {
    const grp = {
      id: 'eng',
      name: 'Engineering',
      description: '',
      system: false,
      members: 1,
      documents: 2,
      trashed: 0,
      ready: true,
      createdAt: '2026-10-20T10:00:00Z',
    };
    const member = { id: '3', email: 'a@example.com', name: 'A', role: 'USER', enabled: true };
    const { services, calls } = harness({
      'GET /api/admin/groups/capabilities': { groupProvisioning: true },
      'POST /api/admin/groups': grp,
      'PUT /api/admin/groups/eng': grp,
      'DELETE /api/admin/groups/eng': null,
      'GET /api/admin/groups/eng/members': [member],
      'PUT /api/admin/groups/eng/members': [member],
      'POST /api/admin/groups/eng/move-members': null,
      'POST /api/admin/users/3/sign-out': {
        id: '3',
        email: 'a@example.com',
        name: 'A',
        role: 'USER',
        enabled: true,
        locked: false,
        groups: [],
        createdAt: '2026-10-20T10:00:00Z',
      },
      'DELETE /api/admin/users/3': null,
      'GET /api/admin/audit': [
        {
          id: 1,
          at: '2026-10-20T10:00:00Z',
          actor: null,
          action: 'login.locked',
          target: 'x@example.com',
          detail: null,
        },
      ],
      'GET /api/admin/health': {
        database: true,
        search: [{ group: 'kb-all', ok: true }],
        answerModels: 1,
        defaultModel: null,
        secretStorage: true,
        groupProvisioning: false,
        documents: { completed: 2 },
        checkedAt: '2026-10-20T10:00:00Z',
      },
      'POST /api/admin/reindex': { queued: 2 },
      'GET /api/admin/reindex': {
        total: 2,
        completed: 1,
        pending: 1,
        processing: 0,
        failed: 0,
        running: true,
      },
    });
    const access = services.access!;
    await expect(access.capabilities()).resolves.toEqual({ groupProvisioning: true });
    await access.createGroup({ id: 'eng', name: 'Engineering', description: '' });
    await access.updateGroup('eng', { name: 'Engineering', description: 'd' });
    await access.deleteGroup('eng', 'eng');
    await expect(access.groupMembers('eng')).resolves.toHaveLength(1);
    await access.changeMembers('eng', ['3'], ['4']);
    await access.moveMembers('eng', 'ops', ['3']);
    await access.signOutEverywhere('3');
    await access.deleteUser('3', 'a@example.com');
    await expect(access.audit()).resolves.toMatchObject([{ action: 'login.locked', actor: null }]);
    await expect(access.health()).resolves.toMatchObject({ database: true });
    await expect(access.startReindex()).resolves.toBe(2);
    await expect(access.reindexProgress()).resolves.toMatchObject({ running: true });
    expect(
      calls.find((call) => call.url === '/api/admin/groups/eng/members' && call.method === 'PUT')
        ?.data,
    ).toEqual({ add: [3], remove: [4] });
    expect(calls.find((call) => call.url === '/api/admin/groups/eng/move-members')?.data).toEqual({
      to: 'ops',
      people: [3],
    });
    expect(
      calls.find((call) => call.url === '/api/admin/groups/eng' && call.method === 'DELETE'),
    ).toMatchObject({ params: { confirm: 'eng' } });
    expect(
      calls.find((call) => call.url === '/api/admin/users/3' && call.method === 'DELETE'),
    ).toMatchObject({ params: { confirm: 'a@example.com' } });
  });

  it('rejects malformed group ids and empty moves before any request is sent', async () => {
    const { services, calls } = harness({});
    await expect(
      services.access!.createGroup({ id: 'Bad Id', name: 'x', description: '' }),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(services.access!.moveMembers('a', 'b', [])).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(services.access!.changeMembers('a', ['not-a-number'], [])).rejects.toMatchObject({
      code: 'validation',
    });
    expect(calls).toHaveLength(0);
  });

  it('sends entity tags with notes and uploads', async () => {
    const tag = { name: 'Ana Silva', kind: 'person' as const, email: 'ana@example.com' };
    const { services, calls } = harness({
      'POST /api/knowledge': item,
      'POST /api/knowledge/workspace': { ...item, status: 'pending' },
    });
    await services.knowledge.create({ title: 'N', content: 'text', entities: [tag] }, 'r1');
    expect((calls[0]?.data as { entities?: unknown[] }).entities).toEqual([tag]);
    await services.knowledge.upload(new File(['x'], 'a.txt'), 'r2', {
      title: 'A',
      entities: [tag],
    });
    expect(JSON.parse(String((calls[1]?.data as FormData).get('entities')))).toEqual([tag]);
  });

  it('accepts matched entities and the group on knowledge items', async () => {
    const entity = { name: 'Ana Silva', kind: 'person' as const };
    const source = {
      id,
      title: 'Handbook',
      type: 'md',
      owner: 'Admin',
      createdAt: '2026-10-20T10:00:00Z',
      rank: 1,
      snippet: 'Listed as Ana Silva (person)',
    };
    const { services } = harness({
      'POST /api/query': {
        kind: 'search',
        sources: [source],
        matchedEntities: [{ entity, sourceIds: [id] }],
        request: { requestId: 'r', modelId: null },
      },
      [`GET /api/knowledge/${id}`]: { ...item, accessGroup: 'eng', entities: [entity] },
      [`GET /api/entities/source/${id}`]: [
        { id: 'person:ana silva', name: 'Ana Silva', kind: 'person', sourceCount: 2 },
      ],
    });
    await expect(
      services.knowledge.query({
        question: 'who is Ana Silva',
        mode: 'search',
        entitySearch: true,
      }),
    ).resolves.toMatchObject({ matchedEntities: [{ entity }] });
    await expect(services.knowledge.get(id)).resolves.toMatchObject({
      accessGroup: 'eng',
      entities: [entity],
    });
    await expect(services.entities.forSource(id)).resolves.toMatchObject([
      { name: 'Ana Silva', sourceCount: 2 },
    ]);
  });

  it('maps chat reports for users and administrators', async () => {
    const mid = '11111111-1111-4111-8111-111111111111';
    const row = {
      id: 'r1',
      turnId: 't1',
      requestId: 'req',
      modelId: mid,
      category: 'incorrect-answer',
      question: 'q',
      response: 'a',
      comment: 'wrong',
      submittedAt: '2026-10-20T10:00:00Z',
      submittedBy: '2',
      submittedByName: 'Alice',
      status: 'open',
      resolution: null,
    };
    const { services, calls } = harness({
      'GET /api/reports': [row],
      'POST /api/reports': row,
      'PUT /api/reports/r1/review': {
        ...row,
        status: 'confirmed',
        resolution: 'Fixed the source.',
        reviewedAt: '2026-10-20T11:00:00Z',
        reviewedBy: '1',
      },
    });
    await expect(services.modelReports!.list()).resolves.toHaveLength(1);
    await expect(
      services.modelReports!.submit({
        turnId: 't1',
        requestId: 'req',
        modelId: mid,
        category: 'incorrect-answer',
        question: 'q',
        response: 'a',
        comment: 'wrong',
      }),
    ).resolves.toMatchObject({ status: 'open' });
    await expect(
      services.modelReports!.review('r1', 'confirmed', 'Fixed the source.'),
    ).resolves.toMatchObject({ status: 'confirmed', reviewedBy: '1' });
    expect(calls.find((call) => call.url === '/api/reports/r1/review')?.data).toEqual({
      status: 'confirmed',
      resolution: 'Fixed the source.',
    });
  });

  it('maps workspace saves, per-file downloads and the removal of a file in Trash', async () => {
    const workspace = {
      id,
      title: 'Handbook',
      content: 'Notes',
      type: 'note',
      owner: 'Admin',
      status: 'pending',
      hidden: false,
      createdAt: '2026-10-21T10:00:00Z',
      workspaceNotes: 'Notes',
      attachments: [
        { id: 'a1', name: 'a.pdf', size: 3, mime: 'application/pdf', status: 'stored' },
      ],
    };
    const { services, calls } = harness({
      [`PUT /api/knowledge/${id}/workspace`]: workspace,
      'POST /api/knowledge/workspaces': workspace,
      'POST /api/knowledge/workspace': item,
      [`GET /api/knowledge/${id}`]: workspace,
      [`GET /api/knowledge/${id}/files/a1`]: new Blob(['abc']),
      [`DELETE /api/trash/${id}/files/a1`]: null,
    });
    const metadata = { title: 'Handbook' };
    const edit = await services.files!.saveWorkspace!(
      {
        workspaceId: id,
        metadata,
        notes: 'Notes',
        files: [new File(['abc'], 'b.pdf')],
        removeFileIds: ['a1'],
        removeOriginal: false,
      },
      'req-1',
    );
    expect(edit.attachments).toHaveLength(1);
    const form = calls[0]?.data as FormData;
    expect(form.get('notes')).toBe('Notes');
    expect(form.getAll('files')).toHaveLength(1);
    expect(form.getAll('removeFileIds')).toEqual(['a1']);
    expect(form.get('removeOriginal')).toBeNull();
    await services.files!.saveWorkspace!(
      {
        metadata,
        notes: 'Notes',
        files: [new File(['1'], 'a.md'), new File(['2'], 'b.md')],
        removeFileIds: [],
        removeOriginal: false,
      },
      'req-2',
    );
    await services.files!.saveWorkspace!(
      {
        metadata,
        notes: '',
        files: [new File(['1'], 'a.md')],
        removeFileIds: [],
        removeOriginal: false,
      },
      'req-3',
    );
    expect(calls.map((call) => call.url).slice(1, 4)).toEqual([
      '/api/knowledge/workspaces',
      '/api/knowledge/workspace',
    ]);
    expect(calls.some((call) => call.url === '/api/knowledge/workspaces')).toBe(true);
    expect(calls.some((call) => call.url === '/api/knowledge/workspace')).toBe(true);
    const file = await services.files!.read(id, 'download', undefined, 'a1');
    expect(file.name).toBe('a.pdf');
    await services.trash!.deleteFile(id, 'a1');
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: `/api/trash/${id}/files/a1` });
  });

  it('maps plugin connect, disconnect, group selection and sync', async () => {
    const row = {
      provider: 'github',
      name: 'GitHub',
      scopes: ['acme/handbook'],
      syncPolicy: 'daily',
      enabled: true,
      connection: { status: 'connected', accountLabel: 'octo' },
      status: 'syncing',
      lastSyncedAt: null,
      groupId: 'eng',
      message: null,
    };
    const { services, calls } = harness({
      'PUT /api/integrations/github': row,
      'POST /api/integrations/github/connect': {
        provider: 'github',
        authorizationUrl: 'https://github.com/login/oauth/authorize?client_id=x',
      },
      'DELETE /api/integrations/github/connection': null,
      'POST /api/integrations/github/sync': row,
    });
    await expect(
      services.integrations!.saveDraft({
        provider: 'github',
        scopes: ['acme/handbook'],
        syncPolicy: 'daily',
        groupId: 'eng',
      }),
    ).resolves.toMatchObject({ groupId: 'eng' });
    expect(calls[0]?.data).toEqual({
      scopes: ['acme/handbook'],
      syncPolicy: 'daily',
      groupId: 'eng',
    });
    await expect(services.integrations!.connect!('github')).resolves.toMatchObject({
      authorizationUrl: expect.stringContaining('https://github.com/'),
    });
    await services.integrations!.disconnect!('github');
    await expect(services.integrations!.sync!('github')).resolves.toMatchObject({
      status: 'syncing',
    });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'PUT /api/integrations/github',
      'POST /api/integrations/github/connect',
      'DELETE /api/integrations/github/connection',
      'POST /api/integrations/github/sync',
    ]);
  });

  it('maps people and group Trash', async () => {
    const trash = {
      retentionDays: 30,
      people: [
        {
          id: '9',
          email: 'old@example.com',
          name: 'Old',
          role: 'USER',
          trashedAt: '2026-10-01T10:00:00Z',
          purgeAt: '2026-10-31T10:00:00Z',
          documents: 0,
        },
      ],
      groups: [],
    };
    const person = {
      id: '9',
      email: 'old@example.com',
      name: 'Old',
      role: 'USER',
      enabled: true,
      locked: false,
      groups: [],
      createdAt: '2026-10-01T10:00:00Z',
    };
    const { services, calls } = harness({
      'GET /api/admin/trash': trash,
      'POST /api/admin/users/9/trash': null,
      'POST /api/admin/users/9/restore': person,
      'POST /api/admin/groups/ops/trash': null,
      'POST /api/admin/groups/ops/restore': { id: 'ops', name: 'Operations' },
    });
    await expect(services.access!.trash()).resolves.toMatchObject({
      retentionDays: 30,
      people: [{ name: 'Old' }],
    });
    await services.access!.trashUser('9');
    await expect(services.access!.restoreUser('9')).resolves.toMatchObject({ id: '9' });
    await services.access!.trashGroup('ops');
    await expect(services.access!.restoreGroup('ops')).resolves.toMatchObject({ id: 'ops' });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/admin/trash',
      'POST /api/admin/users/9/trash',
      'POST /api/admin/users/9/restore',
      'POST /api/admin/groups/ops/trash',
      'POST /api/admin/groups/ops/restore',
    ]);
  });

  it('maps the sign-in security flow endpoints', async () => {
    const expiresAt = '2026-10-21T10:05:00Z';
    const profile = {
      ownerId: '1',
      revision: '3',
      passwordEnabled: true,
      emailCodeEnabled: false,
      mfa: 'totp',
      phone: null,
      recoveryEmail: null,
      totpEnabled: true,
      passkeys: [
        { id: '7', name: 'Work key', storage: 'hardware', createdAt: '2026-10-21T09:00:00Z' },
      ],
      policy: {
        revision: '1',
        forceEmailMfa: false,
        allowSyncedPasskeys: true,
        allowHardwareKeys: true,
      },
    };
    const { services, calls } = harness({
      'GET /api/security/public': { methods: ['password', 'passkey'] },
      'GET /api/security/profile': profile,
      'POST /api/security/begin': {
        step: 'code',
        flowId: 'f1',
        expiresAt,
        method: 'totp',
        purpose: 'sign-in',
      },
      'POST /api/security/flows/f1/advance': { step: 'complete', result: 'signed-in' },
      'DELETE /api/security/flows/f1': null,
    });
    await expect(services.security!.publicConfiguration()).resolves.toMatchObject({
      methods: ['password', 'passkey'],
    });
    await expect(services.security!.profile()).resolves.toMatchObject({
      mfa: 'totp',
      passkeys: [{ name: 'Work key' }],
    });
    await expect(
      services.security!.begin({
        action: 'login',
        email: 'a@b.co',
        method: 'password',
        password: 'secret-value',
      }),
    ).resolves.toMatchObject({ step: 'code', method: 'totp' });
    await expect(
      services.security!.advance('f1', { kind: 'code', value: '123456' }),
    ).resolves.toEqual({ step: 'complete', result: 'signed-in' });
    await services.security!.cancel('f1');
    expect(calls.find((call) => call.url === '/api/security/begin')?.data).toMatchObject({
      action: 'login',
      method: 'password',
    });
    expect(calls.find((call) => call.url === '/api/security/flows/f1/advance')?.data).toEqual({
      kind: 'code',
      value: '123456',
    });
  });

  it('maps price checks and accepts measured and estimated cost in the usage report', async () => {
    const mid = '11111111-1111-4111-8111-111111111111';
    const check = {
      modelId: mid,
      checkedAt: '2026-10-20T10:00:00Z',
      status: 'changed',
      message:
        'OpenRouter lists USD 0.1 input / 0.5 output per 1M tokens; configured as USD 0.2 input / 0.5 output per 1M tokens.',
      detectedPricing: {
        mode: 'manual',
        currency: 'USD',
        inputPerMillion: 0.1,
        outputPerMillion: 0.5,
        source: 'https://openrouter.ai/api/v1/models',
        effectiveAt: '2026-10-20T10:00:00Z',
      },
    };
    const usage = {
      rows: [
        {
          operation: 'synthesis',
          count: 2,
          estimatedTokens: 330,
          estimatedCost: { amount: 0.001, currency: 'USD' },
        },
      ],
      description: 'd',
      generatedAt: '2026-10-20T10:00:00Z',
      truncated: false,
      requests: [
        {
          requestId: 'evt-1',
          occurredAt: '2026-10-20T10:00:00Z',
          operation: 'synthesis',
          userId: '2',
          userName: 'Alice',
          modelId: mid,
          modelName: 'Claude',
          provider: 'openrouter',
          execution: 'provider',
          status: 'completed',
          inputTokens: 100,
          outputTokens: 20,
          totalTokens: 120,
          cachedInputTokens: 10,
          latencyMs: 900,
          cost: {
            amount: 0.0004,
            currency: 'USD',
            kind: 'measured',
            provenance: 'provider-receipt',
            inputAmount: null,
            outputAmount: null,
          },
        },
        {
          requestId: 'evt-2',
          occurredAt: '2026-10-20T10:01:00Z',
          operation: 'synthesis',
          userId: '2',
          modelId: null,
          modelName: 'Old model',
          provider: null,
          execution: 'unknown',
          status: 'completed',
          inputTokens: 200,
          outputTokens: 10,
          totalTokens: 210,
          cachedInputTokens: null,
          latencyMs: 700,
          cost: {
            amount: 0.0006,
            currency: 'USD',
            kind: 'estimated',
            provenance: 'official-rate-card',
            pricingSource: 'https://example.com/rates',
            pricingEffectiveAt: '2026-10-01T00:00:00Z',
            inputAmount: 0.0004,
            outputAmount: 0.0002,
          },
        },
        {
          requestId: 'evt-3',
          occurredAt: '2026-10-20T10:02:00Z',
          operation: 'search',
          userId: '2',
          modelId: null,
          modelName: null,
          provider: null,
          execution: 'unknown',
          status: 'completed',
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          cachedInputTokens: null,
          latencyMs: 30,
          cost: null,
        },
      ],
    };
    const { services, calls } = harness({
      [`POST /api/admin/models/${mid}/pricing-check`]: check,
      'GET /api/admin/models/pricing-alerts': [check],
      'GET /api/usage': usage,
    });
    await expect(services.modelAdmin!.verifyPricing!(mid)).resolves.toMatchObject({
      status: 'changed',
      detectedPricing: { mode: 'manual' },
    });
    await expect(services.modelAdmin!.pricingAlerts!()).resolves.toHaveLength(1);
    const report = await services.usage.get();
    expect(report.requests?.[0]?.cost).toMatchObject({
      kind: 'measured',
      provenance: 'provider-receipt',
    });
    expect(report.requests?.[1]?.cost).toMatchObject({ kind: 'estimated', inputAmount: 0.0004 });
    expect(report.requests?.[2]?.cost).toBeNull();
    expect(
      calls.some(
        (call) => call.method === 'POST' && call.url === `/api/admin/models/${mid}/pricing-check`,
      ),
    ).toBe(true);
  });

  it('rejects operations the server does not offer as unavailable instead of faking success', async () => {
    const { services } = harness({});
    await expect(services.knowledge.softDelete(id, '123456')).rejects.toMatchObject({
      code: 'unavailable',
    });
    await expect(services.knowledge.restore(id, '123456')).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('replaces the file of a single-file item with the title and download setting', async () => {
    const { services, calls } = harness({ [`POST /api/knowledge/${id}/replace`]: item });
    await services.files!.replace(id, new File(['x'], 'b.txt'), 'r', {
      title: 'T',
      downloadAllowed: true,
    });
    const form = calls[0]?.data as FormData;
    expect(form.get('title')).toBe('T');
    expect(form.get('downloadAllowed')).toBe('true');
    expect((form.get('file') as File).name).toBe('b.txt');
    expect(calls[0]?.headers).toEqual({ 'X-Request-Id': 'r' });
  });

  it('reads and changes the answer cache and clears the activity log through the admin endpoints', async () => {
    const stats = {
      enabled: true,
      ttlHours: 24,
      entries: 2,
      reuses: 5,
      hitsSinceStart: 1,
      missesSinceStart: 1,
    };
    const { services, calls } = harness({
      'GET /api/admin/cache': stats,
      'PUT /api/admin/cache': { ...stats, enabled: false },
      'DELETE /api/admin/cache': { removed: 2 },
      'DELETE /api/admin/audit': undefined,
    });
    expect((await services.access!.cache()).entries).toBe(2);
    expect((await services.access!.saveCache({ enabled: false })).enabled).toBe(false);
    expect(await services.access!.clearCache()).toBe(2);
    await services.access!.clearAudit('CLEAR');
    expect(calls.map((call) => call.method + ' ' + call.url)).toEqual([
      'GET /api/admin/cache',
      'PUT /api/admin/cache',
      'DELETE /api/admin/cache',
      'DELETE /api/admin/audit',
    ]);
    expect(calls[3]?.params).toEqual({ confirm: 'CLEAR' });
    await expect(services.access!.clearAudit('clear')).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('saves and lists the library items of one person per kind', async () => {
    const saved = {
      id,
      kind: 'bookmark',
      title: 'Refund time',
      body: 'How long do refunds take?',
      mode: 'synthesis',
      createdAt: '2026-10-21T10:00:00Z',
    };
    const { services, calls } = harness({
      'GET /api/library/items': [saved],
      'POST /api/library/items': saved,
      [`DELETE /api/library/items/${id}`]: undefined,
    });
    expect(await services.library!.list('bookmark')).toHaveLength(1);
    expect(calls[0]?.params).toEqual({ kind: 'bookmark' });
    await services.library!.add({
      kind: 'bookmark',
      title: 'Refund time',
      body: 'How long do refunds take?',
      mode: 'synthesis',
    });
    await services.library!.remove(id);
    await expect(
      services.library!.add({ kind: 'bookmark', title: ' ', body: 'x' }),
    ).rejects.toMatchObject({ code: 'validation' });
  });
});
