import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { createWebhookService } from '../src/services/webhookService';
import type { WebhookTransport } from '../src/services/webhookService';
import { deliveryState, testOutcome } from '../src/features/integrations/WebhooksSection';

beforeEach(prepareWorkspace);

const SIGNING = 'whsec_test_only_value_0123456789';
const hook = {
  id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  name: 'Support desk',
  url: 'https://hooks.example.com/kb',
  events: ['answer.gap'],
  enabled: true,
  lastStatus: null,
  lastDeliveredAt: null,
  consecutiveFailures: 0,
};

function transport(
  list: unknown[] = [],
): WebhookTransport & Record<string, ReturnType<typeof vi.fn>> {
  return {
    list: vi.fn(async () => list),
    create: vi.fn(async (input: { name: string; url: string; events: string[] }) => ({
      webhook: { ...hook, ...input },
      secret: SIGNING,
    })),
    remove: vi.fn(async () => undefined),
    test: vi.fn(async () => ({ status: '200' })),
  };
}

describe('webhook service', () => {
  it('refuses a plain http address, an unknown event and an empty name before calling the server', async () => {
    const raw = transport();
    const service = createWebhookService(raw);
    const base = { name: 'Desk', url: 'https://hooks.example.com/kb', events: ['answer.gap'] };

    await expect(service.create({ ...base, url: 'http://hooks.example.com/kb' })).rejects.toThrow(
      'Use a public https:// address.',
    );
    await expect(service.create({ ...base, events: ['user.deleted'] })).rejects.toThrow(
      'Choose at least one event for this webhook.',
    );
    await expect(service.create({ ...base, events: [] })).rejects.toThrow(
      'Choose at least one event for this webhook.',
    );
    await expect(service.create({ ...base, name: '   ' })).rejects.toThrow(
      'Enter a name of up to 120 characters.',
    );
    expect(raw.create).not.toHaveBeenCalled();
  });

  it('sends trimmed input and returns the secret once, and a test result as its status', async () => {
    const raw = transport();
    const service = createWebhookService(raw);
    const created = await service.create({
      name: '  Desk ',
      url: ' https://hooks.example.com/kb ',
      events: ['document.failed'],
    });
    expect(raw.create).toHaveBeenCalledWith({
      name: 'Desk',
      url: 'https://hooks.example.com/kb',
      events: ['document.failed'],
    });
    expect(created.secret).toBe(SIGNING);
    await expect(service.test(hook.id)).resolves.toBe('200');
  });

  it('rejects a server answer that does not match the contract', async () => {
    const service = createWebhookService(transport([{ ...hook, consecutiveFailures: -1 }]));
    await expect(service.list()).rejects.toMatchObject({ code: 'invalid-response' });
  });

  it('words delivery states and test answers plainly', () => {
    expect(deliveryState(hook).label).toBe('Not sent yet');
    expect(deliveryState({ ...hook, lastStatus: '200' })).toEqual({
      tone: 'good',
      label: 'Delivering',
    });
    expect(deliveryState({ ...hook, lastStatus: 'unreachable', consecutiveFailures: 3 })).toEqual({
      tone: 'bad',
      label: 'Failing (3)',
    });
    expect(deliveryState({ ...hook, enabled: false }).label).toBe('Paused');
    expect(testOutcome('204')).toBe('Delivered. The endpoint answered 204.');
    expect(testOutcome('http-404')).toBe('Not accepted. The endpoint answered 404.');
    expect(testOutcome('unreachable')).toBe('Not delivered. The endpoint could not be reached.');
  });
});

describe('Plugins › Developers › Webhooks', () => {
  it('is offered to administrators only', async () => {
    const services = createUiServices('USER');
    services.webhooks = createWebhookService(transport());
    renderWorkspace(services, '/plugins?action=developers');
    const tabs = await screen.findByRole('navigation', { name: 'Developer sections' });
    expect(within(tabs).queryByRole('button', { name: 'Webhooks' })).not.toBeInTheDocument();
  });

  it('adds a webhook, shows its secret once, sends a test and removes it after confirming', async () => {
    const services = createUiServices('ADMIN');
    const raw = transport([hook]);
    services.webhooks = createWebhookService(raw);
    const { user } = renderWorkspace(services, '/plugins?action=developers');

    await user.click(await screen.findByRole('button', { name: 'Webhooks' }));
    const list = await screen.findByRole('list', { name: 'Your webhooks' });
    expect(within(list).getByText('Not sent yet')).toBeVisible();

    await user.type(screen.getByLabelText('Webhook name'), 'Alerts');
    await user.type(screen.getByLabelText('Endpoint address'), 'https://alerts.example.com/in');
    await user.click(screen.getByRole('button', { name: 'Add webhook' }));
    expect(await screen.findByText(SIGNING)).toBeVisible();
    expect(raw.create).toHaveBeenCalledWith({
      name: 'Alerts',
      url: 'https://alerts.example.com/in',
      events: ['answer.gap'],
    });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(SIGNING)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send a test to Support desk' }));
    expect(await screen.findByText(/Delivered\. The endpoint answered 200\./)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Remove Support desk' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(raw.remove).toHaveBeenCalledWith(hook.id);
  });
});
