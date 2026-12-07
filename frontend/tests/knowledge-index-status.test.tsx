import { screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
beforeEach(prepareWorkspace);
it('distinguishes failed jobs from queued jobs and exposes bounded failure codes', async () => {
  const services = createUiServices('ADMIN');
  services.knowledge.indexStatus = async () => ({
    enabled: true,
    jobs: [
      { id: 'queued', source_id: 'test-source', revision: 2, action: 'upsert', status: 'queued' },
      {
        id: 'failed',
        source_id: 'test-source',
        revision: 1,
        action: 'remove',
        status: 'failed',
        attempts: 3,
        error_code: 'gbrain-operation-failed',
      },
      { id: 'old', source_id: 'test-source', revision: 0, action: 'upsert', status: 'superseded' },
    ],
  });
  renderWorkspace(services, '/knowledge');
  expect(await screen.findByText(/queued jobs: 1.*failed: 1/)).toBeVisible();
  expect(screen.getByText('gbrain-operation-failed')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Process pending index jobs' })).toBeVisible();
});
