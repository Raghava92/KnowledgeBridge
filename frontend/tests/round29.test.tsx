import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createDemoAlerts } from '../src/services/alertsService';
import { createDemoLibrary } from '../src/services/libraryService';
import {
  createUiServices as baseServices,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

function createUiServices() {
  const value = baseServices('USER');
  value.library = createDemoLibrary(() => 'test-user');
  value.alerts = createDemoAlerts(() => 'test-user');
  return value;
}
beforeEach(() => {
  prepareWorkspace();
  window.localStorage.clear();
});

describe('reminder from a note: the bell has a date', () => {
  it('sets a reminder for a chosen date and time', async () => {
    const services = createUiServices();
    const note = await services.library!.add({
      kind: 'note',
      title: 'Weekly plan',
      body: 'Weekly plan',
      content: '',
    });
    const { user } = renderWorkspace(services, '/collections/notes/' + note.id);
    await user.click(await screen.findByRole('button', { name: 'Remind me' }));
    const menu = await screen.findByRole('menu', { name: 'Remind me in' });
    expect(within(menu).getByText('On a date')).toBeVisible();
    fireEvent.change(within(menu).getByLabelText('Date'), { target: { value: '2027-03-09' } });
    fireEvent.change(within(menu).getByLabelText('Time'), { target: { value: '10:15' } });
    const sets = within(menu).getAllByRole('button', { name: 'Set' });
    expect(sets).toHaveLength(2);
    await user.click(sets[1]!);
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(
      Math.abs(new Date(reminder!.dueAt).getTime() - new Date(2027, 2, 9, 10, 15).getTime()),
    ).toBeLessThan(5000);
    expect(reminder).toMatchObject({ noteTitle: 'Weekly plan' });
  });

  it('refuses a date more than a year away', async () => {
    const services = createUiServices();
    const note = await services.library!.add({
      kind: 'note',
      title: 'Weekly plan',
      body: 'Weekly plan',
      content: '',
    });
    const { user } = renderWorkspace(services, '/collections/notes/' + note.id);
    await user.click(await screen.findByRole('button', { name: 'Remind me' }));
    const menu = await screen.findByRole('menu', { name: 'Remind me in' });
    fireEvent.change(within(menu).getByLabelText('Date'), { target: { value: '2030-01-01' } });
    expect(within(menu).getAllByRole('button', { name: 'Set' })[1]).toBeDisabled();
  });
});

describe('chats and reminders that point at them', () => {
  it('keeps chats for the browser session so a link from a reminder still opens one after a reload', async () => {
    const first = renderWorkspace(createUiServices());
    await first.user.type(await screen.findByLabelText('Your question'), 'Migration decision');
    await first.user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await new Promise((resolve) => window.setTimeout(resolve, 1200));
    first.unmount();
    expect(Object.keys(window.sessionStorage).filter((key) => key.includes('chats'))).toHaveLength(
      1,
    );
    const second = renderWorkspace(createUiServices());
    await second.user.click(await screen.findByRole('link', { name: 'Collections' }));
    expect(await screen.findByText('Migration decision')).toBeVisible();
  });

  it('says plainly when the chat is gone and offers to ask its question again', async () => {
    const { user } = renderWorkspace(
      createUiServices(),
      '/?chat=gone-chat&title=Leave%20policy%20questions',
    );
    expect(await screen.findByText(/Chat not found/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Ask .Leave policy questions. again/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('Your question')).toHaveValue('Leave policy questions'),
    );
  });

  it('tags a chat from the Notifications form and the reminder links back to it', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Annual leave policy');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.click(screen.getByRole('link', { name: 'Notifications' }));
    await user.click(await screen.findByRole('button', { name: 'Reminders' }));
    const form = await screen.findByRole('region', { name: 'New reminder' });
    await user.type(within(form).getByLabelText('Remind me to'), 'Revisit leave answer');
    await user.click(within(form).getByRole('button', { name: 'Link to' }));
    await user.click(await screen.findByRole('option', { name: /^Annual leave policy/ }));
    await user.click(within(form).getByRole('button', { name: 'Set reminder' }));
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(reminder).toMatchObject({ chatTitle: 'Annual leave policy' });
    const link = await screen.findByRole('link', { name: 'Annual leave policy' });
    expect(link.getAttribute('href')).toContain('/?chat=' + encodeURIComponent(reminder!.chatId!));
    expect(link.getAttribute('href')).toContain('title=Annual%20leave%20policy');
    await user.click(link);
    expect(await screen.findByText('Annual leave policy')).toBeVisible();
    expect(screen.queryByText(/no longer available/)).toBeNull();
  });
});

describe('the Reminders page', () => {
  it('has your reminders on the left and the settings for a new one on the right', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.click(await screen.findByRole('link', { name: 'Notifications' }));
    await user.click(await screen.findByRole('button', { name: 'Reminders' }));
    const form = await screen.findByRole('region', { name: 'New reminder' });
    const layout = form.closest('.rem-layout')!;
    expect(layout.children).toHaveLength(2);
    expect(layout.children[0]).toHaveClass('rem-list');
    expect(layout.children[1]).toHaveClass('rem-side');
    expect(layout.children[1]).toContainElement(form);
  });
});

describe('renaming does not redraw the list behind the dialog', () => {
  it('renames a chat, and the chat list row stays the same element while typing', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.type(await screen.findByLabelText('Your question'), 'Migration decision');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    await user.click(
      await screen.findByRole('button', { name: 'Rename chat: Migration decision' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Rename chat' });
    const input = within(dialog).getByLabelText('Chat name');
    expect(input).toHaveValue('Migration decision');
    const row = screen.getByRole('link', { name: /Migration decision/ }).closest('li')!;
    await user.clear(input);
    await user.type(input, 'Phoenix database move');
    expect(row.isConnected).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Phoenix database move')).toBeVisible();
  });
});
