import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ServiceError } from '../src/services/errors';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);
const entry = {
  id: documentFixture.id,
  title: documentFixture.title,
  hidden: false,
  trashedAt: '2026-10-01T10:00:00.000Z',
  purgeAt: '2026-10-31T10:00:00.000Z',
  files: [{ id: 'original', name: 'original.txt', size: 10 }],
};

describe('Trash and combined knowledge UI', () => {
  it('moves knowledge to Trash through the adapter, preserving permanent deletion for Trash', async () => {
    const services = createUiServices('ADMIN');
    if (!services.trash) throw new Error('Adapter required');
    const move = vi.spyOn(services.trash, 'move');
    const permanent = vi.spyOn(services.knowledge, 'delete');
    const { user } = renderWorkspace(services, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Actions for Migration decision' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Move to Trash' }),
    );
    await waitFor(() => expect(move).toHaveBeenCalledWith(documentFixture.id));
    expect(permanent).not.toHaveBeenCalled();
    expect(await screen.findByText('Knowledge moved to Trash.')).toBeVisible();
  });

  it('requires exact DELETE for emptying Trash and confirms individual file purge', async () => {
    const services = createUiServices('ADMIN');
    if (!services.trash) throw new Error('Adapter required');
    vi.spyOn(services.trash, 'list').mockResolvedValue({
      retentionDays: 30,
      entries: [entry],
      folders: [],
    });
    const empty = vi.spyOn(services.trash, 'empty');
    const deleteFile = vi.spyOn(services.trash, 'deleteFile');
    const { user } = renderWorkspace(services, '/knowledge/trash');
    await user.click(await screen.findByRole('button', { name: /^Empty Trash$/ }));
    const dialog = screen.getByRole('dialog');
    const action = within(dialog).getByRole('button', { name: 'Empty Trash permanently' });
    expect(action).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Confirmation'), 'delete');
    expect(action).toBeDisabled();
    await user.clear(within(dialog).getByLabelText('Confirmation'));
    await user.type(within(dialog).getByLabelText('Confirmation'), 'DELETE');
    await user.click(action);
    await waitFor(() => expect(empty).toHaveBeenCalledWith('DELETE'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByText('Files (1)'));
    await user.click(screen.getByRole('button', { name: 'Permanently delete file original.txt' }));
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Confirmation'), 'DELETE');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete permanently' }),
    );
    await waitFor(() => expect(deleteFile).toHaveBeenCalledWith(entry.id, 'original'));
  });

  it('restores an item and passes the selected retention policy to its adapter', async () => {
    const services = createUiServices('ADMIN');
    if (!services.trash) throw new Error('Adapter required');
    vi.spyOn(services.trash, 'list').mockResolvedValue({
      retentionDays: 30,
      entries: [entry],
      folders: [],
    });
    const restore = vi.spyOn(services.trash, 'restore');
    const retention = vi.spyOn(services.trash, 'setRetention');
    const { user } = renderWorkspace(services, '/knowledge/trash');
    await user.click(await screen.findByRole('button', { name: 'Restore Migration decision' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith(entry.id));
    const field = screen.getByRole('combobox', { name: 'Auto-delete after' });
    await waitFor(() => expect(field).toBeEnabled());
    expect(field).toHaveTextContent('30 days');
    expect(screen.queryByRole('button', { name: 'Save retention' })).not.toBeInTheDocument();
    await user.click(field);
    for (const days of [7, 14, 30, 50, 90, 100, 180, 365])
      expect(screen.getByRole('option', { name: new RegExp('^' + days + ' days$') })).toBeVisible();
    await user.click(screen.getByRole('option', { name: /^14 days$/ }));
    await waitFor(() => expect(retention).toHaveBeenCalledWith(14));
    await waitFor(() => expect(field).toHaveTextContent('14 days'));
  });

  it('retains the confirmed policy when saving the dropdown selection fails', async () => {
    const services = createUiServices('ADMIN');
    if (!services.trash) throw new Error('Adapter required');
    vi.spyOn(services.trash, 'list').mockResolvedValue({
      retentionDays: 30,
      entries: [entry],
      folders: [],
    });
    vi.spyOn(services.trash, 'setRetention').mockRejectedValue(
      new ServiceError('unavailable', 'Policy save failed.'),
    );
    const { user } = renderWorkspace(services, '/knowledge/trash');
    const field = await screen.findByRole('combobox', { name: 'Auto-delete after' });
    await user.click(field);
    await user.click(screen.getByRole('option', { name: /^7 days$/ }));
    expect(await screen.findByText('Policy save failed.')).toBeVisible();
    expect(field).toHaveTextContent('30 days');
  });

  it('reports missing backend adapters without a demo fallback', async () => {
    const services = createUiServices('ADMIN');
    services.mode = 'backend';
    delete services.trash;
    renderWorkspace(services, '/knowledge/trash');
    expect(await screen.findByText('Trash is not connected.')).toBeVisible();
    expect(screen.queryByText('Trash is empty.')).not.toBeInTheDocument();
  });

  it('stages file removals and combines them with notes/new files on save', async () => {
    const services = createUiServices('ADMIN');
    if (!services.files?.saveWorkspace) throw new Error('Adapter required');
    const item = {
      ...documentFixture,
      content: 'Extracted evidence',
      workspaceNotes: 'Original notes',
      attachments: [
        {
          id: 'remove-me',
          name: 'old.txt',
          size: 10,
          mime: 'text/plain',
          status: 'ready' as const,
        },
      ],
    };
    vi.spyOn(services.knowledge, 'get').mockResolvedValue(item);
    const save = vi.spyOn(services.files, 'saveWorkspace');
    const { user } = renderWorkspace(services, '/knowledge/test-source/edit');
    const notes = await screen.findByRole('textbox', { name: 'Or write a note' });
    expect(notes).toHaveValue('Original notes');
    expect(screen.queryByRole('radio', { name: 'Upload files' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove file old.txt' }));
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Undo removal of old.txt' }));
    await user.click(screen.getByRole('button', { name: 'Remove file old.txt' }));
    await user.clear(notes);
    await user.type(notes, 'Edited notes');
    const file = new File(['New content'], 'new.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Upload document'), file);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: item.id,
          notes: 'Edited notes',
          files: [file],
          removeFileIds: ['remove-me'],
          removeOriginal: false,
        }),
        expect.any(String),
      ),
    );
  });
});
