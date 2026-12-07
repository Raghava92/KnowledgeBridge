import type { SessionUser } from '../domain/session';
import type { KnowledgeService } from '../services/knowledgeService';
import type { SourceReview, KnowledgeRequest } from '../domain/productivity';
import { createProductivityService } from '../services/productivityService';
import { ServiceError } from '../services/errors';
const directory = [
  { id: 'demo-user', name: 'Workspace member' },
  { id: 'demo-admin', name: 'Workspace admin' },
];
export function createDemoProductivity(
  readUser: () => SessionUser | null,
  knowledge: KnowledgeService,
) {
  const reviews = new Map<string, SourceReview>();
  const requests = new Map<string, KnowledgeRequest>();
  function user(signal?: AbortSignal) {
    if (signal?.aborted) throw new ServiceError('cancelled');
    const identity = readUser();
    if (!identity) throw new ServiceError('unauthenticated');
    return identity;
  }
  function same(identity: SessionUser) {
    if (readUser() !== identity) throw new ServiceError('unauthenticated');
  }
  function person(id: string) {
    if (!directory.some((entry) => entry.id === id))
      throw new ServiceError('validation', 'Choose an available owner.');
  }
  async function source(id: string, identity: SessionUser, signal?: AbortSignal) {
    const value = await knowledge.get(id, signal);
    same(identity);
    if (value.hidden || value.status !== 'completed')
      throw new ServiceError('validation', 'Choose a visible, completed source.');
    return value;
  }
  return createProductivityService({
    async sourceInfo(id, signal) {
      const identity = user(signal);
      const value = await source(id, identity, signal);
      return {
        id: value.id,
        title: value.title,
        type: value.type,
        owner: value.owner,
        createdAt: value.createdAt,
      };
    },
    async people(signal) {
      user(signal);
      return directory;
    },
    async reviews(signal) {
      const identity = user(signal);
      const visible = [];
      const entries = [...reviews.values()];
      for (let offset = 0; offset < entries.length; offset += 20) {
        const batch = await Promise.all(
          entries.slice(offset, offset + 20).map(async (review) => {
            try {
              await source(review.sourceId, identity, signal);
              return review;
            } catch (error) {
              if (
                error instanceof ServiceError &&
                ['not-found', 'forbidden', 'validation'].includes(error.code)
              )
                return null;
              throw error;
            }
          }),
        );
        for (const review of batch) if (review) visible.push(review);
      }
      same(identity);
      return visible;
    },
    async saveReview(input) {
      const identity = user();
      person(input.ownerId);
      await source(input.sourceId, identity);
      const previous = reviews.get(input.sourceId);
      if (identity.role !== 'ADMIN' && (!previous || previous.ownerId !== identity.id))
        throw new ServiceError(
          'forbidden',
          'Only an administrator or assigned owner can update a review.',
        );
      if (identity.role !== 'ADMIN' && input.ownerId !== previous?.ownerId)
        throw new ServiceError('forbidden');
      const value = {
        sourceId: input.sourceId,
        ownerId: input.ownerId,
        dueAt: input.dueAt,
        outdated: input.markReviewed ? false : input.outdated,
        lastReviewedAt: input.markReviewed
          ? new Date().toISOString()
          : (previous?.lastReviewedAt ?? null),
        reviewedBy: input.markReviewed ? identity.name : (previous?.reviewedBy ?? null),
      };
      reviews.set(value.sourceId, value);
      return value;
    },
    async requests(signal) {
      const identity = user(signal);
      return [...requests.values()]
        .filter(
          (entry) =>
            identity.role === 'ADMIN' ||
            entry.createdBy === identity.id ||
            entry.assigneeId === identity.id,
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async createRequest(input) {
      const identity = user();
      person(input.assigneeId);
      const value: KnowledgeRequest = {
        id: crypto.randomUUID(),
        question: input.question,
        context: input.context ?? '',
        assigneeId: input.assigneeId,
        createdBy: identity.id,
        createdAt: new Date().toISOString(),
        status: 'open',
        resolutionSourceId: null,
      };
      requests.set(value.id, value);
      return value;
    },
    async deleteRequest(id) {
      const identity = user();
      if (!requests.has(id)) throw new ServiceError('not-found');
      if (identity.role !== 'ADMIN')
        throw new ServiceError('forbidden', 'Only an administrator can delete a request.');
      requests.delete(id);
    },
    async updateRequest(input) {
      const identity = user();
      const previous = requests.get(input.id);
      if (!previous) throw new ServiceError('not-found');
      if (identity.role !== 'ADMIN' && previous.assigneeId !== identity.id)
        throw new ServiceError(
          'forbidden',
          'Only the assignee or an administrator can update this request.',
        );
      if (input.resolutionSourceId) await source(input.resolutionSourceId, identity);
      const value = {
        ...previous,
        status: input.status,
        resolutionSourceId: input.resolutionSourceId,
      };
      requests.set(value.id, value);
      return value;
    },
  });
}
