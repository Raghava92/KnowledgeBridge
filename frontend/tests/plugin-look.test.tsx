import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { brandFor, calm, parseIcon } from '../src/domain/brands';
import { LookDialog } from '../src/components/ui/LookDialog';
import { PluginDialog } from '../src/features/integrations/PluginDialog';
import { ServicesProvider } from '../src/services/ServicesProvider';
import type { AppServices } from '../src/services/ServicesProvider';
import { createUiServices } from './workspace-fixtures';
import { pluginPresets } from '../src/domain/pluginPresets';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

describe('automatic icons', () => {
  it('gives generated monograms white text with at least WCAG AA 4.5:1 contrast', () => {
    for (const color of calm) expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(brandFor('API model').ink).toBe('#FFFFFF');
  });

  it('finds the brand from the name, provider, model id or endpoint, and falls back to initials', () => {
    expect(brandFor('Fast answers', 'openrouter', 'anthropic/claude-sonnet').label).toBe(
      'Anthropic',
    );
    expect(brandFor('Local', null, 'llama3.1:8b').label).toBe('Meta Llama');
    expect(brandFor('Helpdesk', 'rest').mark).toBe('H');
    expect(brandFor('Team Wiki').mark).toBe('TW');
  });

  it('reads an endpoint by its host, so an OpenAI-compatible path does not make every provider look like OpenAI', () => {
    expect(
      brandFor(
        'Google Gemini',
        'gemini',
        'https://generativelanguage.googleapis.com/v1beta/openai/',
      ).label,
    ).toBe('Google');
    expect(brandFor('Groq', 'other', 'https://api.groq.com/openai/v1').label).toBe('Groq');
    expect(brandFor('Work model', 'other', 'https://api.openai.com/v1').label).toBe('OpenAI');
  });

  it('reads stored icons and ignores anything that is not a symbol or a small image', () => {
    expect(parseIcon('icon:chat')).toEqual({ kind: 'symbol', name: 'chat' });
    expect(parseIcon('data:image/png;base64,AAAA')).toEqual({
      kind: 'image',
      src: 'data:image/png;base64,AAAA',
    });
    expect(parseIcon('javascript:alert(1)')).toEqual({ kind: 'auto' });
    expect(parseIcon(null)).toEqual({ kind: 'auto' });
  });
});

describe('Name and icon dialog', () => {
  it('renames, picks a built-in symbol, and sends a blank name when the built-in one is kept', async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    render(
      <LookDialog
        open
        title="Name and icon for Slack"
        name="Slack"
        defaultName="Slack"
        icon={null}
        clues={['slack']}
        withName
        busy={false}
        onSave={save}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('radio', { name: 'Chat' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenLastCalledWith({ name: '', icon: 'icon:chat' });
    const field = screen.getByLabelText('Name');
    await user.clear(field);
    await user.type(field, 'Team chat');
    await user.click(screen.getByRole('radio', { name: /Auto/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenLastCalledWith({ name: 'Team chat', icon: '' });
  });

  it('refuses an image that is too large before anything is sent', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const save = vi.fn();
    render(
      <LookDialog
        open
        title="Icon"
        name="M"
        defaultName="M"
        icon={null}
        clues={[]}
        withName={false}
        busy={false}
        onSave={save}
        onClose={vi.fn()}
      />,
    );
    const big = new File([new Uint8Array(60 * 1024)], 'big.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/Upload image/), big);
    expect(await screen.findByRole('alert')).toHaveTextContent('48 KB');
  });
});

describe('Add plugin', () => {
  it('starts with name and home page, then sets up API and MCP and keeps the chosen one active', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => ({
      key: 'team-docs',
      custom: true,
      name: 'Team docs',
      enabled: false,
      active: 'mcp' as const,
    }));
    const saved = vi.fn();
    const services = {
      ...createUiServices('ADMIN'),
      plugins: {
        create,
        custom: vi.fn(),
        get: vi.fn(),
        update: vi.fn(),
        setEnabled: vi.fn(),
        setActive: vi.fn(),
        remove: vi.fn(),
        setLook: vi.fn(),
      },
    } as unknown as AppServices;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServicesProvider services={services}>
          <PluginDialog
            target={{ kind: 'create' }}
            groups={[{ value: 'tg-docs', label: 'Docs' }]}
            scopeHelp=""
            onClose={vi.fn()}
            onSaved={saved}
          />
        </ServicesProvider>
      </QueryClientProvider>,
    );
    // Add starts with the templates; New plugin opens the same form as Configure.
    const gallery = screen.getByRole('list', { name: 'Plugin templates' });
    expect(within(gallery).queryByText('Zendesk Guide')).not.toBeInTheDocument();
    await user.click(within(gallery).getByRole('button', { name: /New plugin/ }));
    await user.type(screen.getByLabelText('Name'), 'Team docs');
    await user.click(screen.getByRole('button', { name: 'Maximize' }));
    expect(screen.getByRole('dialog', { name: 'Add a plugin' })).toHaveAttribute(
      'data-expanded',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Minimize' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Team docs');
    await user.type(screen.getByLabelText('Home page'), 'https://docs.example.com');
    await user.type(screen.getByLabelText('List URL'), 'https://docs.example.com/api/pages');
    await user.click(screen.getByRole('radio', { name: /MCP server/ }));
    expect(screen.getByRole('button', { name: 'Use MCP server' })).toBeDisabled();
    await user.type(screen.getByLabelText('MCP server URL'), 'https://mcp.example.com/mcp');
    await user.click(screen.getByRole('button', { name: 'Use MCP server' }));
    expect(screen.getByRole('radio', { name: /MCP server/ })).toHaveTextContent('In use');
    await user.click(screen.getByRole('button', { name: 'Add plugin' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Team docs',
        homepage: 'https://docs.example.com',
        active: 'mcp',
        mcp: { url: 'https://mcp.example.com/mcp', groups: ['kb-all'], allowedTools: [] },
        api: expect.objectContaining({
          listUrl: 'https://docs.example.com/api/pages',
          titleField: 'title',
        }),
      }),
    );
    expect(saved).toHaveBeenCalledWith(expect.stringContaining('Team docs added'));
  });
});

describe('Add and Configure', () => {
  /** The names of every field and choice in the open plugin form, in order. */
  const fields = () =>
    [
      ...screen
        .getByRole('dialog')
        .querySelectorAll('label, [role=combobox], [role=switch], [role=radio]'),
    ].map((element) => element.getAttribute('aria-label') ?? element.textContent?.trim());

  it('show the same fields for a plugin of the workspace’s own', async () => {
    const user = userEvent.setup();
    const profile = {
      key: 'wiki',
      custom: true,
      name: 'Team wiki',
      enabled: true,
      active: 'api' as const,
      homepage: 'https://wiki.example.com',
      description: 'Pages',
      api: {
        listUrl: 'https://wiki.example.com/api/pages',
        itemsPointer: '',
        idField: 'id',
        titleField: 'title',
        textField: 'body',
        versionField: '',
        nextPointer: '',
        authHeader: 'Authorization',
        hasKey: true,
        groupId: null,
      },
      mcp: { url: '', groups: ['kb-all'], allowedTools: [], hasKey: false },
    };
    const services = {
      ...createUiServices('ADMIN'),
      plugins: {
        create: vi.fn(),
        custom: vi.fn(),
        get: vi.fn(),
        update: vi.fn(),
        setEnabled: vi.fn(),
        setActive: vi.fn(),
        remove: vi.fn(),
        setLook: vi.fn(),
        removed: vi.fn(async () => []),
      },
    } as unknown as AppServices;
    const view = (target: Parameters<typeof PluginDialog>[0]['target']) => (
      <QueryClientProvider client={new QueryClient()}>
        <ServicesProvider services={services}>
          <PluginDialog
            target={target}
            groups={[]}
            scopeHelp=""
            onClose={vi.fn()}
            onSaved={vi.fn()}
          />
        </ServicesProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(view({ kind: 'create' }));
    await user.click(screen.getByRole('button', { name: /New plugin/ }));
    const adding = fields();
    expect(adding).toEqual(
      expect.arrayContaining([
        'Name',
        'Home page',
        'List URL',
        'How the key is sent',
        'Token',
        'Access group for synced items',
      ]),
    );
    rerender(view({ kind: 'custom', profile }));
    expect(await screen.findByRole('dialog', { name: 'Configure Team wiki' })).toBeVisible();
    expect(fields()).toEqual(adding);
    expect(screen.getByLabelText('List URL')).toHaveValue('https://wiki.example.com/api/pages');
    expect(screen.getByText(/Blank keeps the saved key/)).toBeVisible();
  });
});

describe('OpenAPI import', () => {
  it('offers each GET operation that returns a list, with its pointer and fields guessed', async () => {
    const { importOpenApi } = await import('../src/domain/pluginApi');
    const spec = {
      openapi: '3.0.0',
      servers: [{ url: 'https://api.example.com/v1' }],
      paths: {
        '/articles': {
          get: {
            summary: 'List articles',
            responses: {
              200: {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: { type: 'array', items: { $ref: '#/components/schemas/Article' } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        '/articles/{id}': { get: { responses: { 200: {} } } },
      },
      components: {
        schemas: {
          Article: { type: 'object', properties: { id: {}, title: {}, body: {}, updated_at: {} } },
        },
      },
    };
    const [first, ...rest] = importOpenApi(JSON.stringify(spec));
    expect(rest).toHaveLength(0);
    expect(first).toEqual({
      label: 'GET /articles · List articles',
      fields: {
        listUrl: 'https://api.example.com/v1/articles',
        itemsPointer: '/data',
        idField: 'id',
        titleField: 'title',
        textField: 'body',
        versionField: 'updated_at',
        nextPointer: '',
        authHeader: 'Authorization',
      },
    });
    expect(() => importOpenApi('{"hello":1}')).toThrow('not an OpenAPI');
  });
});

describe('Ready plugins', () => {
  it('sets up Jira from the site name, an email and an API token', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => ({
      key: 'jira',
      custom: true,
      name: 'Jira',
      enabled: false,
      active: 'api' as const,
    }));
    const services = {
      ...createUiServices('ADMIN'),
      plugins: {
        create,
        custom: vi.fn(),
        get: vi.fn(),
        update: vi.fn(),
        setEnabled: vi.fn(),
        setActive: vi.fn(),
        remove: vi.fn(),
        setLook: vi.fn(),
      },
    } as unknown as AppServices;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServicesProvider services={services}>
          <PluginDialog
            target={{
              kind: 'create',
              preset: pluginPresets.find((preset) => preset.id === 'jira')!,
            }}
            groups={[]}
            scopeHelp=""
            onClose={vi.fn()}
            onSaved={vi.fn()}
          />
        </ServicesProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Add Jira' })).toBeVisible();
    expect(screen.getByLabelText('Name')).toHaveValue('Jira');
    await user.click(screen.getByRole('button', { name: 'Add plugin' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Fill in Atlassian site first.');
    await user.type(screen.getByLabelText('Atlassian site'), 'acme');
    await user.type(screen.getByLabelText('Email'), 'ana@acme.test');
    await user.type(screen.getByLabelText('API token'), 'tok-123');
    expect((screen.getByLabelText('List URL') as HTMLInputElement).value).toContain(
      'https://acme.atlassian.net/rest/api/3/search/jql',
    );
    await user.click(screen.getByRole('button', { name: 'Add plugin' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Jira',
        homepage: 'https://acme.atlassian.net',
        active: 'api',
        api: expect.objectContaining({
          key: 'Basic ' + btoa('ana@acme.test:tok-123'),
          authHeader: 'Authorization',
        }),
      }),
    );
  });

  it('says plainly when a hosted MCP server needs its own sign-in', async () => {
    const services = {
      ...createUiServices('ADMIN'),
      plugins: {
        create: vi.fn(),
        custom: vi.fn(),
        get: vi.fn(),
        update: vi.fn(),
        setEnabled: vi.fn(),
        setActive: vi.fn(),
        remove: vi.fn(),
        setLook: vi.fn(),
      },
    } as unknown as AppServices;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServicesProvider services={services}>
          <PluginDialog
            target={{
              kind: 'create',
              preset: pluginPresets.find((preset) => preset.id === 'notion-mcp')!,
            }}
            groups={[]}
            scopeHelp=""
            onClose={vi.fn()}
            onSaved={vi.fn()}
          />
        </ServicesProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('note')).toHaveTextContent(/OAuth/);
    expect(screen.getByLabelText('MCP server URL')).toHaveValue('https://mcp.notion.com/mcp');
  });
});
