import { describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../src/domain/session';
import { createKnowledgeService } from '../src/services/knowledgeService';
import { ServiceError } from '../src/services/errors';
import { createDemoProductivity } from '../src/mocks/productivity';
function fixture() {
  const admin: SessionUser = { id: 'demo-admin', name: 'Admin', role: 'ADMIN' };
  const member: SessionUser = { id: 'demo-user', name: 'User', role: 'USER' };
  let current: SessionUser | null = admin;
  let hidden = false;
  const knowledge = createKnowledgeService({
    get: vi.fn(async (id: string) => {
      if (hidden || id !== 's1') throw new ServiceError('not-found');
      return {
        id,
        title: 'Decision source',
        content: 'Evidence',
        owner: admin.name,
        type: 'note',
        createdAt: '2026-09-17T00:00:00.000Z',
        status: 'completed',
        hidden: false,
      };
    }),
    query: vi.fn(),
    list: vi.fn(),
    create: vi.fn(),
    upload: vi.fn(),
    update: vi.fn(),
    retryIngestion: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    delete: vi.fn(),
  });
  return {
    service: createDemoProductivity(() => current, knowledge),
    member,
    setUser: (user: SessionUser | null) => {
      current = user;
    },
    hide: () => {
      hidden = true;
    },
  };
}
describe('productivity boundaries', () => {
  it('requires an assigned review owner and filters locked sources from the queue', async () => {
    const f = fixture();
    await f.service.saveReview({
      sourceId: 's1',
      ownerId: f.member.id,
      dueAt: null,
      outdated: true,
    });
    f.setUser(f.member);
    const review = await f.service.saveReview({
      sourceId: 's1',
      ownerId: f.member.id,
      dueAt: null,
      outdated: true,
      markReviewed: true,
    });
    expect(review.outdated).toBe(false);
    expect(review.lastReviewedAt).not.toBeNull();
    f.hide();
    await expect(f.service.reviews()).resolves.toEqual([]);
  });
  it('requires real accessible evidence before resolving a request', async () => {
    const f = fixture();
    const request = await f.service.createRequest({
      question: 'Who owns onboarding?',
      assigneeId: f.member.id,
    });
    f.setUser(f.member);
    await expect(
      f.service.updateRequest({ id: request.id, status: 'resolved', resolutionSourceId: null }),
    ).rejects.toMatchObject({ code: 'validation' });
    f.hide();
    await expect(
      f.service.updateRequest({ id: request.id, status: 'resolved', resolutionSourceId: 's1' }),
    ).rejects.toMatchObject({ code: 'not-found' });
  });
});
