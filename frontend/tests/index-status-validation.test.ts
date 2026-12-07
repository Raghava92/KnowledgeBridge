import { expect, it } from 'vitest';
import { createKnowledgeService } from '../src/services/knowledgeService';
import { createUiServices } from './workspace-fixtures';

it('retains safe upstream error identifiers containing underscores in index status', async () => {
  const transport = createUiServices('ADMIN').knowledge;
  transport.indexStatus = async () => ({
    enabled: true,
    jobs: [{ id: 'job', status: 'failed', error_code: 'gbrain-page_not_found' }],
  });
  const service = createKnowledgeService(transport);
  await expect(service.indexStatus?.()).resolves.toMatchObject({
    jobs: [{ error_code: 'gbrain-page_not_found' }],
  });
});
