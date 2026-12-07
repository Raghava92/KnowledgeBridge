import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ServiceError } from '../src/services/errors';
import type { KnowledgeItem } from '../src/domain/knowledge';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

describe('admin, source relationships, and usage behavior', () => {
  it('does not expose the removed entity browsing route', async () => {
    renderWorkspace(createUiServices(), '/entities');
    expect(await screen.findByRole('heading', { name: 'That page isn’t here.' })).toBeVisible();
  });

  it('shows an empty usage report', async () => {
    const services = createUiServices('ADMIN');
    vi.spyOn(services.usage, 'get').mockResolvedValue({ description: 'No records', rows: [] });
    renderWorkspace(services, '/usage');
    expect(await screen.findByText(/Detailed receipts are not connected/)).toBeVisible();
  });
  it('validates a manual note, reports a save failure, and reuses the retry key', async () => {
    const services = createUiServices('ADMIN');
    const create = vi
      .spyOn(services.knowledge, 'create')
      .mockRejectedValueOnce(new ServiceError('network'));
    const { user } = renderWorkspace(services, '/knowledge/new');
    await user.click(await screen.findByRole('button', { name: 'Add knowledge' }));
    expect(await screen.findByText('Enter a title.')).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/^Title/), 'Saved note');
    await user.type(screen.getByRole('textbox', { name: 'Or write a note' }), 'Validated content');
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Could not connect/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Knowledge added/)).toBeVisible();
    const first = create.mock.calls[0];
    const retry = create.mock.calls[1];
    expect(first?.[1]).toBeTruthy();
    expect(retry?.[1]).toBe(first?.[1]);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('retries one selected text file safely and reports success', async () => {
    const services = createUiServices('ADMIN');
    if (!services.files?.saveWorkspace) throw new Error('Workspace file adapter required');
    const upload = vi
      .spyOn(services.files, 'saveWorkspace')
      .mockRejectedValueOnce(new ServiceError('network'));
    const { user } = renderWorkspace(services, '/knowledge/new');
    await screen.findByLabelText('Upload document');
    const file = new File(['Valid knowledge'], 'notes.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Upload document'), file);
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Could not connect/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Knowledge added/)).toBeVisible();
    expect(upload).toHaveBeenCalledWith(
      {
        files: [file],
        notes: '',
        metadata: { title: 'notes', description: '', entities: [], downloadAllowed: false },
        removeFileIds: [],
        removeOriginal: false,
      },
      expect.any(String),
    );
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[1]).toBe(upload.mock.calls[0]?.[1]);
  });

  it('renders actual ingestion states and filters the management list', async () => {
    const services = createUiServices('ADMIN');
    const statuses: KnowledgeItem['status'][] = ['pending', 'processing', 'completed', 'failed'];
    vi.spyOn(services.knowledge, 'list').mockResolvedValue(
      statuses.map((status) => ({
        ...documentFixture,
        id: status,
        title: `Document ${status}`,
        status,
      })),
    );
    const { user } = renderWorkspace(services, '/knowledge');
    expect(await screen.findByText('Pending', { exact: true })).toBeVisible();
    expect(screen.getByText('Processing', { exact: true })).toBeVisible();
    expect(screen.getByText('Completed', { exact: true })).toBeVisible();
    expect(screen.getByText('Failed', { exact: true })).toBeVisible();
    await user.type(screen.getByLabelText('Find knowledge'), 'Document failed');
    expect(screen.queryByRole('link', { name: 'Document completed' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Document failed' })).toBeVisible();
  });

  it('routes related source entities into a new unified chat', async () => {
    const { user } = renderWorkspace(createUiServices(), '/sources/test-source');
    await user.click(await screen.findByRole('link', { name: 'Unnamed entity' }));
    expect(await screen.findByLabelText('Your question')).toHaveValue('Unnamed entity');
    expect(screen.queryByRole('link', { name: 'All entities' })).not.toBeInTheDocument();
  });

  it('shows legacy counts without inventing metered token or cost receipts', async () => {
    renderWorkspace(createUiServices('ADMIN'), '/usage');
    expect(
      await screen.findByText(/Detailed receipts are not connected.*Search: 2.*Synthesis: 1/),
    ).toBeVisible();
    expect(screen.queryByRole('cell', { name: '500' })).not.toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: /USD 0[.,]01/ })).not.toBeInTheDocument();
  });

  it('reports source not found rather than showing invented content', async () => {
    renderWorkspace(createUiServices(), '/sources/missing');
    expect(await screen.findByText('The requested information could not be found.')).toBeVisible();
    expect(screen.queryByText(documentFixture.content)).not.toBeInTheDocument();
  });
});
