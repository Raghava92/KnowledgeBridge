import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('navigates upload choices by keyboard and Escape returns to the form without closing it', async () => {
  const services = createUiServices('ADMIN');
  const folder = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Policies',
    path: 'Policies',
    items: 0,
  };
  services.folders = {
    list: async () => [folder],
    create: vi.fn(async () => folder),
    update: vi.fn(async () => folder),
    remove: vi.fn(async () => {}),
    ensurePath: vi.fn(async () => folder),
    move: vi.fn(async () => 1),
  };
  const { user } = renderWorkspace(services, '/knowledge/new');
  const trigger = await screen.findByRole('button', { name: /^Upload knowledge$/ });
  trigger.focus();
  await user.keyboard('{ArrowDown}');
  const menu = screen.getByRole('menu', { name: 'Choose what to add' });
  expect(within(menu).getByRole('menuitem', { name: 'Files' })).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(within(menu).getByRole('menuitem', { name: 'Folders' })).toHaveFocus();
  await user.keyboard('{End}');
  expect(within(menu).getByRole('menuitem', { name: 'From your apps' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu', { name: 'Choose what to add' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(screen.getByRole('dialog', { name: 'Add company knowledge' })).toBeVisible();
});

describe('Add knowledge: the title is optional', () => {
  it('uses the file name when the title is left empty, and the typed title when there is one', async () => {
    const services = createUiServices('ADMIN');
    if (!services.files?.saveWorkspace) throw new Error('Adapter required');
    const save = vi.spyOn(services.files, 'saveWorkspace');
    const { user } = renderWorkspace(services, '/knowledge/new');
    const file = new File(['Quarterly numbers'], 'quarterly-report.txt', { type: 'text/plain' });
    await user.upload(await screen.findByLabelText('Upload document'), file);
    expect(screen.getByLabelText(/^Title/)).toHaveAttribute('placeholder', 'quarterly-report');
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]?.[0].metadata.title).toBe('quarterly-report');
  });

  it('keeps a title the person typed', async () => {
    const services = createUiServices('ADMIN');
    if (!services.files?.saveWorkspace) throw new Error('Adapter required');
    const save = vi.spyOn(services.files, 'saveWorkspace');
    const { user } = renderWorkspace(services, '/knowledge/new');
    await user.upload(
      await screen.findByLabelText('Upload document'),
      new File(['x y z'], 'draft-7.txt', { type: 'text/plain' }),
    );
    await user.type(screen.getByLabelText(/^Title/), 'Leave policy 2026');
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]?.[0].metadata.title).toBe('Leave policy 2026');
  });
});

describe('Add knowledge: several groups', () => {
  it('adds a copy to every chosen group', async () => {
    const services = createUiServices('ADMIN');
    Object.assign(services, {
      access: {
        groups: async () => [
          {
            id: 'everyone',
            name: 'Everyone',
            description: '',
            system: true,
            members: 3,
            documents: 1,
            trashed: 0,
            ready: true,
          },
          {
            id: 'eng',
            name: 'Engineering',
            description: '',
            system: false,
            members: 2,
            documents: 0,
            trashed: 0,
            ready: true,
          },
          {
            id: 'sales',
            name: 'Sales',
            description: '',
            system: false,
            members: 1,
            documents: 0,
            trashed: 0,
            ready: true,
          },
        ],
      },
    });
    const create = vi.spyOn(services.knowledge, 'create');
    const { user } = renderWorkspace(services, '/knowledge/new');
    await user.type(await screen.findByLabelText(/^Title/), 'Leave policy');
    await user.type(
      screen.getByRole('textbox', { name: 'Or write a note' }),
      'Twenty days per year.',
    );
    await user.click(await screen.findByRole('combobox', { name: 'Access groups' }));
    await user.click(await screen.findByRole('option', { name: /Engineering/ }));
    await user.click(await screen.findByRole('option', { name: /Sales/ }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(3));
    expect(create.mock.calls.map((call) => call[0].accessGroup).sort()).toEqual([
      'eng',
      'everyone',
      'sales',
    ]);
    expect(new Set(create.mock.calls.map((call) => call[1])).size).toBe(3);
  });
});
