import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

const bridge = (overrides: Record<string, unknown> = {}) => ({
  links: [{ provider: 'slack', displayName: 'ana', createdAt: '2026-11-01T10:00:00Z' }],
  settings: { mirrorSlack: false, teamsWorkflow: false },
  slackEnabled: true,
  teamsEnabled: false,
  slackMirror: true,
  ...overrides,
});
const tool = {
  server: 'tickets',
  name: 'create_ticket',
  description: 'Opens a ticket',
  readOnly: false,
  inputSchema: {
    type: 'object',
    properties: { title: { type: 'string' }, priority: { type: 'integer' } },
  },
};

function withConnectors(services: ReturnType<typeof createUiServices>) {
  const connectors = {
    bridge: vi.fn(async () => bridge()),
    bridgeLink: vi.fn(async () => bridge()),
    bridgeUnlink: vi.fn(async () => bridge({ links: [] })),
    bridgeSettings: vi.fn(async (mirrorSlack: boolean) =>
      bridge({ settings: { mirrorSlack, teamsWorkflow: false } }),
    ),
    mcpTools: vi.fn(async () => [tool]),
    mcpCall: vi.fn(async () => ({
      id: 'a1',
      server: 'tickets',
      tool: 'create_ticket',
      arguments: {},
      status: 'pending',
      requestedBy: 1,
      result: null,
      createdAt: '2026-12-01T10:00:00Z',
    })),
    mcpApprovals: vi.fn(async () => []),
    catalog: vi.fn(async () => [
      {
        provider: 'github',
        name: 'GitHub',
        auth: 'oauth2',
        scopes: ['read:user'],
        sourceForms: ['owner/repo'],
        content: ['README and Markdown files', 'issues'],
        sync: 'Full listing',
        permissions: 'One group',
        limits: 'GitHub rate limit',
        docs: 'https://docs.github.com/en/rest',
      },
    ]),
    test: vi.fn(async () => ({ ok: true, account: 'ana' })),
    restList: vi.fn(async () => []),
    restSave: vi.fn(async (input: object) => ({ ...input, hasSecret: false })),
    restRemove: vi.fn(),
    mcpServers: vi.fn(async () => [
      {
        id: 1,
        name: 'tickets',
        url: 'https://mcp.example.com/mcp',
        groups: ['kb-all'],
        allowedTools: ['create_ticket'],
        enabled: true,
        hasSecret: true,
        protocolVersion: null,
        lastError: null,
        lastCheckedAt: null,
      },
    ]),
    mcpTest: vi.fn(async () => [tool]),
    mcpSave: vi.fn(),
    mcpRemove: vi.fn(async () => undefined),
  };
  services.connectors = connectors as unknown as NonNullable<typeof services.connectors>;
  return connectors;
}

describe('Plugins › Channels', () => {
  it('lists each chat app with its state on the left and its controls on the right', async () => {
    const services = createUiServices('USER');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=chat');

    const apps = await screen.findByRole('list', { name: 'Chat apps' });
    const slack = within(apps).getByText('Slack').closest('li')!;
    expect(slack).toHaveTextContent('Linked as ana');
    expect(within(slack).getByText('Linked')).toBeVisible();
    expect(
      within(within(apps).getByText('Microsoft Teams').closest('li')!).getByText('Off'),
    ).toBeVisible();

    await user.type(screen.getByLabelText('Link code'), 'abcd-2345');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(connectors.bridgeLink).toHaveBeenCalledWith('ABCD-2345');
    await user.click(screen.getByRole('button', { name: 'Unlink Slack' }));
    expect(connectors.bridgeUnlink).toHaveBeenCalledWith('slack');
  });

  it('turns Slack notifications on with one switch, and saves a Teams Workflows URL', async () => {
    const services = createUiServices('USER');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=chat');

    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    await user.click(await screen.findByRole('switch', { name: 'Send my notifications to Slack' }));
    expect(connectors.bridgeSettings).toHaveBeenCalledWith(true, null);
    // Slack stays on when the Teams URL is saved.
    await user.type(
      screen.getByLabelText('Teams Workflows URL'),
      'https://prod.logic.azure.com/workflows/1',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(connectors.bridgeSettings).toHaveBeenLastCalledWith(
      true,
      'https://prod.logic.azure.com/workflows/1',
    );
  });

  it('runs a tool with arguments filled in from its schema, and says when it waits for approval', async () => {
    const services = createUiServices('USER');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=chat');

    await user.click(await screen.findByRole('button', { name: 'Tools' }));
    const row = (await screen.findByText('tickets/create_ticket')).closest('li')!;
    expect(within(row).getByText('Needs approval')).toBeVisible();
    await user.click(within(row).getByRole('button', { name: 'Run tickets/create_ticket' }));
    expect(
      JSON.parse((screen.getByLabelText('Arguments (JSON)') as HTMLTextAreaElement).value),
    ).toEqual({ title: '', priority: 0 });
    await user.click(screen.getByRole('button', { name: 'Run create_ticket' }));
    expect(connectors.mcpCall).toHaveBeenCalledWith('tickets', 'create_ticket', {
      title: '',
      priority: 0,
    });
    expect(await screen.findByText(/Sent to an administrator for approval/)).toBeVisible();
  });
});

describe('Plugins › Connectors', () => {
  it('shows each built-in connector as a row with Test and Details', async () => {
    const services = createUiServices('ADMIN');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=connectors');

    const github = (await screen.findByText('GitHub', { selector: 'strong' })).closest('li')!;
    await user.click(within(github).getByRole('button', { name: 'Test my GitHub connection' }));
    expect(connectors.test).toHaveBeenCalledWith('github');
    expect(await within(github).findByText('Working')).toBeVisible();
    await user.click(within(github).getByRole('button', { name: 'Details of GitHub' }));
    expect(github).toHaveTextContent('Permissions asked');
    expect(within(github).getByRole('link', { name: 'GitHub API documentation' })).toBeVisible();
  });

  it('adds a REST connector in a dialog and checks the name first', async () => {
    const services = createUiServices('ADMIN');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=connectors');

    await user.click(await screen.findByRole('button', { name: 'REST / JSON' }));
    await user.click(await screen.findByRole('button', { name: 'Add connector' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a REST connector' });
    await user.type(within(dialog).getByLabelText('Name'), 'Help Desk');
    await user.type(within(dialog).getByLabelText('List URL'), 'https://api.example.com/articles');
    await user.click(within(dialog).getByRole('button', { name: 'Add connector' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/lowercase/);
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'helpdesk');
    await user.click(within(dialog).getByRole('button', { name: 'Add connector' }));
    expect(connectors.restSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'helpdesk', secret: null }),
    );
  });

  it('tests an MCP server, lists what it found, and asks before removing it', async () => {
    const services = createUiServices('ADMIN');
    const connectors = withConnectors(services);
    const { user } = renderWorkspace(services, '/plugins?action=connectors');

    await user.click(await screen.findByRole('button', { name: 'MCP servers' }));
    const row = (await screen.findByText('tickets', { selector: 'strong' })).closest('li')!;
    expect(within(row).getByText('Not tested')).toBeVisible();
    await user.click(within(row).getByRole('button', { name: 'Test tickets' }));
    expect(await within(row).findByText(/changes data/)).toBeVisible();
    await user.click(within(row).getByRole('button', { name: 'Actions for tickets' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove MCP server?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(connectors.mcpRemove).toHaveBeenCalledWith('tickets');
  });
});
