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

async function openForm(services = createUiServices()) {
  const view = renderWorkspace(services);
  await view.user.click(await screen.findByRole('link', { name: 'Notifications' }));
  await view.user.click(await screen.findByRole('button', { name: 'Reminders' }));
  const form = await screen.findByRole('region', { name: 'New reminder' });
  return { ...view, services, form };
}

describe('New reminder on the Notifications page', () => {
  it('sets a reminder from a quick choice', async () => {
    const { user, services, form } = await openForm();
    const set = within(form).getByRole('button', { name: 'Set reminder' });
    expect(set).toBeDisabled();
    await user.type(within(form).getByLabelText('Remind me to'), 'Send the quarterly report');
    await user.click(within(form).getByRole('button', { name: '30 min' }));
    expect(within(form).getByLabelText('Minutes')).toHaveValue(30);
    expect(within(form).getByRole('button', { name: '30 min' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(set);
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(reminder).toMatchObject({ title: 'Send the quarterly report' });
    expect(Math.round((Date.parse(reminder!.dueAt) - Date.now()) / 60000)).toBeGreaterThanOrEqual(
      29,
    );
    expect(await screen.findByText('Reminder set')).toBeVisible();
    expect(within(form).getByLabelText('Remind me to')).toHaveValue('');
  });

  it('takes hours, minutes and seconds on one line, and keeps the buttons on the right', async () => {
    const { user, services, form } = await openForm();
    await user.type(within(form).getByLabelText('Remind me to'), 'Stretch');
    const hours = within(form).getByLabelText('Hours');
    const minutes = within(form).getByLabelText('Minutes');
    const seconds = within(form).getByLabelText('Seconds');
    expect(hours.closest('.remind-fields')).toBe(minutes.closest('.remind-fields'));
    expect(minutes.closest('.remind-fields')).toBe(seconds.closest('.remind-fields'));
    fireEvent.change(hours, { target: { value: '1' } });
    fireEvent.change(minutes, { target: { value: '2' } });
    fireEvent.change(seconds, { target: { value: '3' } });
    expect(within(form).getByRole('status')).toHaveTextContent('1 hr 2 min 3 sec');
    expect(form.querySelector('.rem-form-actions')?.lastElementChild).toHaveTextContent(
      'Set reminder',
    );
    await user.click(within(form).getByRole('button', { name: 'Set reminder' }));
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(Math.round((Date.parse(reminder!.dueAt) - Date.now()) / 1000)).toBeGreaterThan(3720);
  });

  it('refuses a time that is too short or too far away', async () => {
    const { user, form } = await openForm();
    await user.type(within(form).getByLabelText('Remind me to'), 'Too soon');
    fireEvent.change(within(form).getByLabelText('Minutes'), { target: { value: '0' } });
    fireEvent.change(within(form).getByLabelText('Seconds'), { target: { value: '2' } });
    expect(within(form).getByRole('status')).toHaveTextContent('between 5 seconds and a year');
    expect(within(form).getByRole('button', { name: 'Set reminder' })).toBeDisabled();
  });

  it('links a note through the one Link to search, and sets a reminder for a date and time', async () => {
    const services = createUiServices();
    await services.library!.add({
      kind: 'note',
      title: 'Weekly plan',
      body: 'Weekly plan',
      content: '',
    });
    const { user, form } = await openForm(services);
    await user.type(within(form).getByLabelText('Remind me to'), 'Review the plan');
    await user.click(within(form).getByRole('button', { name: 'Link to' }));
    await user.click(await screen.findByRole('option', { name: /^Weekly plan/ }));
    await user.click(within(form).getByRole('radio', { name: 'At a time' }));
    const when = new Date(Date.now() + 26 * 3600_000);
    const pad = (value: number) => String(value).padStart(2, '0');
    fireEvent.change(within(form).getByLabelText('Date'), {
      target: {
        value: when.getFullYear() + '-' + pad(when.getMonth() + 1) + '-' + pad(when.getDate()),
      },
    });
    fireEvent.change(within(form).getByLabelText('Time'), {
      target: { value: pad(when.getHours()) + ':' + pad(when.getMinutes()) },
    });
    await user.click(within(form).getByRole('button', { name: 'Set reminder' }));
    await waitFor(async () => expect(await services.alerts!.reminders()).toHaveLength(1));
    const [reminder] = await services.alerts!.reminders();
    expect(reminder).toMatchObject({ title: 'Review the plan', noteTitle: 'Weekly plan' });
    expect(Math.abs(Date.parse(reminder!.dueAt) - when.getTime())).toBeLessThan(60_000);
    expect(await screen.findByRole('link', { name: 'Weekly plan' })).toBeVisible();
  });
});
