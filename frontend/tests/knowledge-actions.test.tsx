import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { KnowledgeTable } from '../src/features/knowledge/KnowledgeTable';
import { ServiceError } from '../src/services/errors';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('puts every action, Edit first, in one action hub per item', async () => {
  const user = userEvent.setup();
  const onAction = vi.fn();
  render(
    <MemoryRouter>
      <KnowledgeTable
        items={[documentFixture]}
        busy={false}
        lockAvailable
        canMove
        onAction={onAction}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('link', { name: 'Edit Migration decision' })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Move Migration decision to Trash' }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Actions for Migration decision' }));
  // The menu is named after its item, so it is clear which row it acts on.
  expect(screen.getByRole('menu', { name: 'Actions for Migration decision' })).toBeInTheDocument();
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Edit',
    'Details',
    'Move to folder',
    'Lock retrieval',
    'Move to Trash',
  ]);
  await user.click(screen.getByRole('menuitem', { name: 'Lock retrieval' }));
  expect(onAction).toHaveBeenLastCalledWith({ kind: 'lock', item: documentFixture });
  await user.click(screen.getByRole('button', { name: 'Actions for Migration decision' }));
  await user.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
  expect(onAction).toHaveBeenLastCalledWith({ kind: 'delete', item: documentFixture });
});

it('disables the row actions while busy and keeps admin editing reachable', async () => {
  const onAction = vi.fn();
  const item = {
    id: 'locked-source',
    title: 'Locked source',
    type: 'note' as const,
    owner: 'Owner',
    createdAt: documentFixture.createdAt,
    status: 'completed' as const,
    hidden: true as const,
  };
  render(
    <MemoryRouter>
      <KnowledgeTable items={[item]} busy onAction={onAction} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Actions for Locked source' })).toBeDisabled();
  expect(screen.getByText('Locked')).toBeVisible();
  expect(onAction).not.toHaveBeenCalled();
});

it('orders Add knowledge before Trash in the management header', async () => {
  renderWorkspace(createUiServices('ADMIN'), '/knowledge');
  const add = await screen.findByRole('link', { name: 'Add knowledge' });
  const trash = screen.getByRole('link', { name: /^Trash$/ });
  expect(add.compareDocumentPosition(trash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('does not offer Hide/PIN filters and disables locking for unsupported adapters', async () => {
  const { user } = renderWorkspace(createUiServices('ADMIN'), '/knowledge');
  await user.click(await screen.findByRole('button', { name: 'Actions for Migration decision' }));
  expect(screen.getByRole('menuitem', { name: 'Lock retrieval' })).toBeDisabled();
  expect(screen.queryByLabelText('Include hidden')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Hide knowledge/ })).not.toBeInTheDocument();
});

it('commits lock state after service acknowledgment and leaves a failed unlock unchanged', async () => {
  const services = createUiServices('ADMIN');
  let locked = false;
  services.knowledge.list = async () =>
    locked
      ? [{ ...documentFixture, hidden: true as const }]
      : [{ ...documentFixture, hidden: false as const }];
  services.knowledge.setLocked = vi.fn(async (_id, next) => {
    if (!next) throw new ServiceError('unavailable');
    locked = next;
  });
  const { user } = renderWorkspace(services, '/knowledge');
  await user.click(await screen.findByRole('button', { name: 'Actions for Migration decision' }));
  await user.click(screen.getByRole('menuitem', { name: 'Lock retrieval' }));
  await screen.findByText('Retrieval locked. Admins can still edit this source.');
  expect(screen.getByText('Locked')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Actions for Migration decision' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Actions for Migration decision' }));
  await user.click(screen.getByRole('menuitem', { name: 'Unlock retrieval' }));
  await screen.findByRole('alert');
  expect(screen.getByText('Locked')).toBeVisible();
  expect(services.knowledge.setLocked).toHaveBeenCalledWith(documentFixture.id, false);
});
