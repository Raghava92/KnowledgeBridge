import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { shownDate } from '../src/components/ui/DateTimeFields';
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

describe('reminders from the chat box', () => {
  it('sets a reminder from /rem "task" 30 sec without sending a question', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "call finance" 30 sec{Enter}');
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(reminder).toMatchObject({ title: 'call finance' });
    expect(Math.round((Date.parse(reminder!.dueAt) - Date.now()) / 1000)).toBeGreaterThan(20);
    expect(query).not.toHaveBeenCalled();
    expect(await screen.findByText('Reminder set')).toBeVisible();
    expect(question).toHaveValue('');
  });

  it('shows a timer when no time was typed and sets the reminder from it', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "stand up"');
    const group = await screen.findByRole('group', { name: 'Reminder' });
    expect(within(group).getByLabelText('Seconds')).toBeVisible();
    await user.click(within(group).getByRole('button', { name: 'Set reminder' }));
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    expect((await services.alerts!.reminders())[0]).toMatchObject({ title: 'stand up' });
  });

  it('offers chats and notes to tag with @chat and @note', async () => {
    const services = createUiServices();
    await services.library!.add({
      kind: 'note',
      title: 'Weekly plan',
      body: 'Weekly plan',
      content: '',
    });
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "follow up" 5 min @note');
    await user.click(await screen.findByRole('option', { name: /Weekly plan/ }));
    expect(question).toHaveValue('/rem "follow up" 5 min @note:"Weekly plan" ');
    await user.keyboard('{Enter}');
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    expect((await services.alerts!.reminders())[0]).toMatchObject({
      title: 'follow up',
      noteTitle: 'Weekly plan',
    });
  });

  it('shows a calendar for a typed date and sets the reminder on that day', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "renew licence" 09-mar-2027');
    const group = await screen.findByRole('group', { name: 'Reminder' });
    expect(within(group).getByLabelText('Date')).toHaveValue('09-Mar-2027');
    expect(within(group).getByLabelText('Time')).toHaveValue('9:00 AM');
    expect(within(group).getByText(/You will be reminded on Mar 9, 2027/)).toBeVisible();
    fireEvent.change(within(group).getByLabelText('Time'), { target: { value: '14:30' } });
    await user.click(within(group).getByRole('button', { name: 'Set reminder' }));
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(new Date(reminder!.dueAt).getTime()).toBe(new Date(2027, 2, 9, 14, 30).getTime());
    expect(question).toHaveValue('');
  });

  it('turns 10 days into a date the person can change', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "send report" 10 days');
    const group = await screen.findByRole('group', { name: 'Reminder' });
    const expected = new Date(Date.now() + 10 * 86_400_000);
    const pad = (value: number) => String(value).padStart(2, '0');
    expect((within(group).getByLabelText('Date') as HTMLInputElement).value).toBe(
      shownDate(
        expected.getFullYear() + '-' + pad(expected.getMonth() + 1) + '-' + pad(expected.getDate()),
      ),
    );
    await user.keyboard('{Enter}');
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(Math.round((Date.parse(reminder!.dueAt) - Date.now()) / 86_400_000)).toBe(10);
  });

  it('lets Enter use the date that was changed in the calendar', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, '/rem "call" 25/12/2026');
    const group = await screen.findByRole('group', { name: 'Reminder' });
    fireEvent.change(within(group).getByLabelText('Date'), { target: { value: '2027-01-15' } });
    await user.click(question);
    await user.keyboard('{Enter}');
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(new Date(reminder!.dueAt).getFullYear()).toBe(2027);
    expect(new Date(reminder!.dueAt).getMonth()).toBe(0);
    expect(new Date(reminder!.dueAt).getDate()).toBe(15);
  });

  it('offers the calendar next to the timer when no time was typed', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.type(await screen.findByLabelText('Your question'), '/rem "stand up"');
    const group = await screen.findByRole('group', { name: 'Reminder' });
    expect(within(group).getByLabelText('Seconds')).toBeVisible();
    await user.click(within(group).getByRole('radio', { name: 'On a date' }));
    expect(within(group).getByLabelText('Date')).toBeVisible();
    expect(within(group).queryByLabelText('Seconds')).toBeNull();
  });
});
