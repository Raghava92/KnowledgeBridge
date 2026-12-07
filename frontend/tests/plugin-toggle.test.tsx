import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import type { Integration } from '../src/services/integrationService';
import { ServiceError } from '../src/services/errors';

const integration = (
  provider: Integration['provider'],
  name: string,
  enabled: boolean,
): Integration => ({
  provider,
  name,
  enabled,
  scopes: [],
  syncPolicy: 'manual',
  status: 'not-connected',
  lastSyncedAt: null,
});
/** A built-in plugin that is on, set up and connected, so every menu entry applies. */
const working = (provider: Integration['provider'], name: string): Integration => ({
  ...integration(provider, name, true),
  scopes: ['acme/handbook'],
  groupId: 'kb-all',
  status: 'connected',
  signIn: 'ready',
  connection: { status: 'connected', accountLabel: 'ana' },
});

function pluginService(custom: unknown[] = []) {
  return {
    custom: vi.fn(async () => custom),
    removed: vi.fn(async () => []),
    trashed: vi.fn(async () => []),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    setEnabled: vi.fn(),
    setActive: vi.fn(),
    remove: vi.fn(),
    setLook: vi.fn(),
    trash: vi.fn(),
  };
}

beforeEach(prepareWorkspace);

describe('Plugins page toggles', () => {
  it('flips one plugin at once and leaves every other card enabled while it saves', async () => {
    const services = createUiServices('ADMIN');
    // The save never finishes during the test, so the page stays in its "saving" state.
    const setEnabled = vi.fn(() => new Promise<Integration>(() => {}));
    services.integrations = {
      list: vi.fn(async () => [
        integration('slack', 'Slack', true),
        integration('github', 'GitHub', true),
        integration('gmail', 'Gmail', false),
      ]),
      saveDraft: vi.fn(),
      setEnabled,
    } as unknown as NonNullable<typeof services.integrations>;
    const { user } = renderWorkspace(services, '/plugins');

    const github = await screen.findByRole('switch', { name: /GitHub/ });
    await user.click(github);

    expect(setEnabled).toHaveBeenCalledWith('github', false);
    expect(screen.getByRole('switch', { name: /GitHub/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: /Slack/ })).toBeEnabled();
    expect(screen.getByRole('switch', { name: /Gmail/ })).toBeEnabled();
    for (const configure of screen.queryAllByRole('button', { name: /Configure/ }))
      expect(configure).toBeEnabled();
  });
});

describe('Plugins tab layout', () => {
  it('lists added plugins first, then ready templates under Available to add', async () => {
    const services = createUiServices('ADMIN');
    services.integrations = {
      list: vi.fn(async () => [integration('slack', 'Slack', true)]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    services.plugins = pluginService([
      { key: 'jira', custom: true, name: 'Jira', enabled: true, active: 'api' },
    ]) as unknown as NonNullable<typeof services.plugins>;
    const { user } = renderWorkspace(services, '/plugins');

    const added = await screen.findByRole('region', { name: 'Added plugins' });
    expect(within(added).getByRole('article', { name: 'Jira' })).toBeVisible();
    expect(within(added).getByRole('article', { name: 'Slack' })).toBeVisible();
    const available = screen.getByRole('region', { name: 'Available to add' });
    const asana = within(available).getByRole('article', { name: 'Asana tasks' });
    expect(asana).toHaveTextContent('Available');
    // Jira is already added, so it is not offered again; the removed templates are gone.
    expect(screen.queryByRole('button', { name: 'Add Jira' })).not.toBeInTheDocument();
    for (const gone of [
      'ServiceNow knowledge',
      'Zendesk Guide',
      'Freshdesk solutions',
      'GitLab wiki',
    ]) {
      expect(screen.queryByRole('article', { name: gone })).not.toBeInTheDocument();
    }
    await user.click(within(asana).getByRole('button', { name: 'Add Asana tasks' }));
    expect(await screen.findByRole('dialog', { name: 'Add Asana tasks' })).toBeVisible();
    expect(screen.getByLabelText('Project id')).toBeVisible();
  });

  it('gives every added plugin the same actions menu, built in or the workspace’s own', async () => {
    const services = createUiServices('ADMIN');
    services.integrations = {
      list: vi.fn(async () => [
        working('github', 'GitHub'),
        { ...working('rest', 'REST / JSON connectors'), signIn: 'none' as const },
      ]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
      sync: vi.fn(),
      runs: vi.fn(async () => []),
      setLook: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    services.plugins = pluginService([
      {
        key: 'wiki',
        custom: true,
        name: 'Team wiki',
        enabled: true,
        active: 'api',
        homepage: 'https://wiki.example.com',
        api: {
          listUrl: 'https://wiki.example.com/api/pages',
          itemsPointer: '',
          idField: 'id',
          titleField: 'title',
          textField: 'body',
          versionField: '',
          nextPointer: '',
          authHeader: 'Authorization',
          hasKey: false,
        },
      },
    ]) as unknown as NonNullable<typeof services.plugins>;
    const { user } = renderWorkspace(services, '/plugins');

    for (const name of ['GitHub', 'Team wiki']) {
      const card = await screen.findByRole('article', { name });
      await user.click(within(card).getByRole('button', { name: 'Actions for ' + name }));
      const labels = screen.getAllByRole('menuitem').map((item) => item.textContent);
      expect(labels).toEqual(
        expect.arrayContaining([
          'Configure',
          'Sync now',
          'Sync history',
          'Change icon',
          'Move to Trash',
        ]),
      );
      expect(screen.getByRole('menuitem', { name: 'Sync now' })).toBeEnabled();
      await user.keyboard('{Escape}');
    }
  });
});

describe('Plugin tiles', () => {
  it('shows what went wrong on the plugin that failed, not at the bottom of the page', async () => {
    const services = createUiServices('ADMIN');
    services.integrations = {
      list: vi.fn(async () => [working('github', 'GitHub'), working('slack', 'Slack')]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
      sync: vi.fn(async () => {
        throw new ServiceError(
          'provider-rate-limited',
          'The provider is limiting requests. Try again later.',
        );
      }),
      runs: vi.fn(async () => []),
    } as unknown as NonNullable<typeof services.integrations>;
    const { user } = renderWorkspace(services, '/plugins');

    const github = await screen.findByRole('article', { name: 'GitHub' });
    await user.click(within(github).getByRole('button', { name: 'Actions for GitHub' }));
    await user.click(screen.getByRole('menuitem', { name: 'Sync now' }));
    expect(await within(github).findByText(/limiting requests/)).toBeVisible();
    expect(
      within(screen.getByRole('article', { name: 'Slack' })).queryByText(/limiting requests/),
    ).not.toBeInTheDocument();
  });

  it('says Setup needed, with the server settings to add, instead of offering a Connect that can only fail', async () => {
    const services = createUiServices('ADMIN');
    services.integrations = {
      list: vi.fn(async () => [
        { ...integration('confluence', 'Confluence', true), signIn: 'missing' as const },
      ]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      sync: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    const { user } = renderWorkspace(services, '/plugins');

    const card = await screen.findByRole('article', { name: 'Confluence' });
    expect(card).toHaveTextContent('Setup needed');
    expect(card).toHaveTextContent(
      'Set KB_ATLASSIAN_CLIENT_ID and KB_ATLASSIAN_CLIENT_SECRET on the server',
    );
    expect(within(card).queryByRole('button', { name: /Connect/ })).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Actions for Confluence' }));
    expect(screen.getByRole('menuitem', { name: 'Sync now' })).toBeDisabled();
  });
});

describe('Sign-in apps for built-in plugins', () => {
  const app = {
    id: 'atlassian',
    name: 'Atlassian',
    plugins: ['confluence'],
    clientId: '',
    secretSet: false,
    directory: '',
    serverSettings: false,
    ready: false,
    redirectUris: ['https://kb.example/api/integrations/confluence/callback'],
  };

  it('lets an administrator store the app from the tile, with the redirect address to copy', async () => {
    const services = createUiServices('ADMIN');
    const saveSignInApp = vi.fn(async () => [
      { ...app, clientId: 'atl-1', secretSet: true, ready: true },
    ]);
    services.integrations = {
      list: vi.fn(async () => [
        { ...integration('confluence', 'Confluence', true), signIn: 'missing' as const },
      ]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
      connect: vi.fn(),
      sync: vi.fn(),
      signInApps: vi.fn(async () => [app]),
      saveSignInApp,
      removeSignInApp: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    const { user } = renderWorkspace(services, '/plugins');
    // Made fresh for every run, so no client secret is written in the source.
    const pasted = crypto.randomUUID();

    const card = await screen.findByRole('article', { name: 'Confluence' });
    expect(card).toHaveTextContent('Needs its Atlassian sign-in app');
    await user.click(within(card).getByRole('button', { name: 'Set up sign-in for Confluence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set up sign-in for Confluence' });
    expect(
      within(dialog).getByText('https://kb.example/api/integrations/confluence/callback'),
    ).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Client ID'), 'atl-1');
    await user.type(within(dialog).getByLabelText('Client secret'), pasted);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(saveSignInApp).toHaveBeenCalledWith('atlassian', {
      clientId: 'atl-1',
      clientSecret: pasted,
    });
    expect(await screen.findByText(/Atlassian sign-in app is saved/)).toBeVisible();
  });

  it('hides a plugin still waiting for its sign-in app from people who are not administrators', async () => {
    const services = createUiServices('USER');
    services.integrations = {
      list: vi.fn(async () => [
        { ...integration('teams', 'Microsoft Teams', true), signIn: 'missing' as const },
        { ...working('github', 'GitHub') },
      ]),
      saveDraft: vi.fn(),
      connect: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    renderWorkspace(services, '/plugins');

    expect(await screen.findByRole('article', { name: 'GitHub' })).toBeVisible();
    expect(screen.queryByRole('article', { name: 'Microsoft Teams' })).not.toBeInTheDocument();
    expect(screen.queryByText(/finishing its setup/)).not.toBeInTheDocument();
  });
});

describe('Plugins for people who are not administrators', () => {
  it('shows only plugins that are on, to connect and ask with, and nothing to manage', async () => {
    const services = createUiServices('USER');
    services.integrations = {
      list: vi.fn(async () => [
        integration('slack', 'Slack', true),
        { ...integration('rest', 'REST / JSON connectors', true), status: 'connected' },
      ]),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    services.plugins = pluginService([
      { key: 'jira', custom: true, name: 'Jira', enabled: true, active: 'api' },
      { key: 'wiki', custom: true, name: 'Old wiki', enabled: false, active: 'api' },
    ]) as unknown as NonNullable<typeof services.plugins>;
    renderWorkspace(services, '/plugins');
    expect(await screen.findByRole('article', { name: 'Jira' })).toBeVisible();
    expect(screen.queryByRole('article', { name: 'Old wiki' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add / })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Available to add' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect my Slack account' })).toBeVisible();
    // The REST plugin reads with the administrator's key, so there is nothing to connect.
    expect(
      screen.queryByRole('button', { name: 'Connect my REST / JSON connectors account' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask with Jira' })).toBeVisible();
    // Until the person connects Slack, Connect is the one action; Ask follows once it is linked.
    expect(screen.queryByRole('link', { name: 'Ask with Slack' })).not.toBeInTheDocument();
  });

  it('lets a person connect their own account to an MCP plugin, and lists admin actions as disabled with the reason', async () => {
    const services = createUiServices('USER');
    services.integrations = {
      list: vi.fn(async () => []),
      saveDraft: vi.fn(),
      setEnabled: vi.fn(),
    } as unknown as NonNullable<typeof services.integrations>;
    const notion = {
      key: 'notion',
      custom: true,
      name: 'Notion',
      enabled: true,
      active: 'mcp',
      account: 'available',
    };
    const linkAccount = vi.fn(async () => ({ ...notion, account: 'linked' }));
    services.plugins = {
      ...pluginService([notion]),
      linkAccount,
      unlinkAccount: vi.fn(),
    } as unknown as NonNullable<typeof services.plugins>;
    const { user } = renderWorkspace(services, '/plugins');
    const tile = await screen.findByRole('article', { name: 'Notion' });
    await user.click(within(tile).getByRole('button', { name: 'Actions for Notion' }));
    for (const name of ['Configure', 'Sync now', 'Move to Trash'])
      expect(screen.getByRole('menuitem', { name })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Connect my account' })).toBeEnabled();
    await user.keyboard('{Escape}');
    await user.click(within(tile).getByRole('button', { name: 'Connect your Notion account' }));
    await user.type(
      screen.getByLabelText('Personal access token or API key'),
      'sample-personal-value',
    );
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(linkAccount).toHaveBeenCalledWith('notion', 'sample-personal-value');
    expect(await within(tile).findByText(/Your account is connected/)).toBeVisible();
  });
});
