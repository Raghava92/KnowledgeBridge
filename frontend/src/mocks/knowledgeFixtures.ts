import type { KnowledgeItem } from '../domain/knowledge';

export const knowledgeFixtures: KnowledgeItem[] = [
  {
    id: 'adr-017',
    title: 'Project Phoenix · Architecture Decision #17',
    type: 'note',
    owner: 'Avery Chen · Engineering',
    createdAt: '2026-03-14T09:00:00.000Z',
    status: 'completed',
    hidden: false,
    content:
      'Project Phoenix moved to PostgreSQL to reduce licensing costs, improve JSON support, and add indexing suited to the new workload. Avery Chen and the platform team approved Architecture Decision #17 on March 14. This decision covers the customer database, not every company database.',
  },
  {
    id: 'meeting-0314',
    title: 'Engineering meeting · March 14',
    type: 'text',
    owner: 'Jordan Patel · Platform',
    createdAt: '2026-03-14T14:00:00.000Z',
    status: 'completed',
    hidden: false,
    content:
      'The platform team reviewed Project Phoenix. Jordan Patel owns the PostgreSQL migration plan. Before rollout, the team must test backups, restore procedures, and the indexing strategy. Avery Chen will review the results before approving rollout.',
  },
  {
    id: 'onboarding',
    title: 'New hire · First-week checklist',
    type: 'note',
    owner: 'Morgan Lee · People',
    createdAt: '2026-08-20T09:00:00.000Z',
    status: 'completed',
    hidden: false,
    content:
      'New hires should ask their manager for access to the team workspace, read the onboarding checklist, and schedule a meeting with their buddy. Morgan Lee coordinates onboarding. Security training must be completed during the first week.',
  },
  {
    id: 'upload-failed',
    title: 'Ingestion needs attention',
    type: 'text',
    owner: 'Workspace admin',
    createdAt: '2026-09-01T09:00:00.000Z',
    status: 'failed',
    hidden: false,
    content:
      '[demo:fail-ingestion]\nThis synthetic item demonstrates a failed ingestion. Edit out the marker to allow the mock ingestion to complete.',
  },
];
