import { beforeEach, describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);
describe('routed utilities and consistent actions', () => {
  it('separates footer routes, preserves drafts on return and keeps account out of Settings', async () => {
    const { user } = renderWorkspace(createUiServices());
    const question = await screen.findByLabelText('Your question');
    await user.type(question, 'Keep this draft');
    const utilities = screen.getByRole('navigation', { name: 'Workspace utilities' });
    expect(
      within(utilities)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/settings', '/account']);
    await user.click(within(utilities).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Settings categories' })).queryByRole(
        'button',
        { name: 'Account' },
      ),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to chat' })).not.toBeInTheDocument();
    act(() => {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByLabelText('Your question')).toHaveValue('Keep this draft');
    await user.click(screen.getByRole('link', { name: 'Account' }));
    expect(await screen.findByRole('heading', { name: 'Account' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('has no entity search default in personalization: entity matching is always on and # tags make it explicit', async () => {
    renderWorkspace(createUiServices(), '/settings?section=personalization');
    expect(await screen.findByRole('combobox', { name: 'Default tone' })).toBeVisible();
    expect(
      screen.queryByRole('combobox', { name: 'Default entity search' }),
    ).not.toBeInTheDocument();
  });

  it('requires confirmation for individual chat deletion and supports cancellation', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.type(await screen.findByLabelText('Your question'), 'Migration question');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    const remove = await screen.findByRole('button', { name: 'Delete chat: Migration question' });
    await user.click(remove);
    let dialog = await screen.findByRole('dialog', { name: 'Delete this chat?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('link', { name: /Migration question/ })).toBeVisible();
    await user.click(remove);
    dialog = await screen.findByRole('dialog', { name: 'Delete this chat?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete chat' }));
    expect(screen.queryByRole('link', { name: /Migration question/ })).not.toBeInTheDocument();
  });

  it('opens editing from the action hub of an item', async () => {
    const services = createUiServices('ADMIN');
    const { user } = renderWorkspace(services, '/knowledge');
    const hub = await screen.findByRole('button', { name: 'Actions for Migration decision' });
    expect(hub).toHaveAttribute('aria-haspopup', 'menu');
    await user.click(hub);
    expect(screen.getByRole('menu', { name: 'Actions for Migration decision' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByRole('heading', { name: 'Edit knowledge' })).toBeVisible();
  });

  it('keeps saving blocked while another queued empty file remains', async () => {
    const { user } = renderWorkspace(createUiServices('ADMIN'), '/knowledge/new');
    const input = await screen.findByLabelText('Upload document');
    await user.upload(input, [
      new File([], 'empty-one.txt', { type: 'text/plain' }),
      new File([], 'empty-two.txt', { type: 'text/plain' }),
    ]);
    await user.click(screen.getByRole('button', { name: 'Remove selected file empty-one.txt' }));
    expect(screen.getByRole('button', { name: 'Add knowledge' })).toBeDisabled();
    expect(
      screen.getByText('Empty files cannot be uploaded. Remove them from the list.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Remove selected file empty-two.txt' }));
    expect(
      screen.queryByText('Empty files cannot be uploaded. Remove them from the list.'),
    ).not.toBeInTheDocument();
  });
});
