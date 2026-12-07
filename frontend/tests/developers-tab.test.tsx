import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

const SECRET = 'kbp_test_only_secret';
const saved = {
  id: 1,
  name: 'Sales assistant',
  prefix: 'kbp_7Hq',
  createdAt: '2026-11-01T10:00:00Z',
  expiresAt: '2099-01-01T00:00:00Z',
  lastUsedAt: null,
};

function withConnectors(
  services: ReturnType<typeof createUiServices>,
  apiEnabled: boolean,
  tokens: unknown[] = [],
) {
  const connectors = {
    developer: vi.fn(async () => ({
      apiEnabled,
      mcpEnabled: false,
      perMinute: 60,
      publicUrl: 'https://kb.example.com',
    })),
    tokens: vi.fn(async () => tokens),
    createToken: vi.fn(async (name: string, days: number) => ({
      token: { ...saved, name, expiresAt: new Date(Date.now() + days * 86_400_000).toISOString() },
      secret: SECRET,
    })),
    revokeToken: vi.fn(async () => undefined),
    checkToken: vi.fn(async () => ({
      id: 7,
      name: 'Dev Person',
      email: 'dev@example.com',
      role: 'user',
    })),
    mcpTools: vi.fn(async () => []),
  };
  services.connectors = connectors as unknown as NonNullable<typeof services.connectors>;
  return connectors;
}

describe('Plugins › Developers', () => {
  it('opens on an overview of what is on, with sub-tabs for tokens, REST API, SDKs and MCP', async () => {
    const services = createUiServices('USER');
    withConnectors(services, true);
    renderWorkspace(services, '/plugins?action=developers');

    expect(await screen.findByRole('button', { name: 'Developers', pressed: true })).toBeVisible();
    const tabs = await screen.findByRole('navigation', { name: 'Developer sections' });
    expect(
      within(tabs)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Overview', 'Access tokens', 'REST API', 'SDKs', 'MCP']);
    // Each sub-tab has its own icon, so no two of them look the same.
    const icons = within(tabs)
      .getAllByRole('button')
      .map((button) => button.querySelector('svg')?.outerHTML);
    expect(new Set(icons).size).toBe(5);
    const status = (await screen.findByRole('heading', { name: 'Status' })).closest('section')!;
    expect(await within(status).findByText('https://kb.example.com/api/v1')).toBeVisible();
    expect(within(status).getByText(/KB_MCP_SERVER_ENABLED=true/)).toBeVisible();
    expect(within(status).getByText('60 calls a minute per person')).toBeVisible();
  });

  it('fills in the server address in every sample and takes the token from KB_TOKEN', async () => {
    const services = createUiServices('USER');
    withConnectors(services, true);
    const { user } = renderWorkspace(services, '/plugins?action=developers');

    await user.click(await screen.findByRole('button', { name: 'SDKs' }));
    const curl = screen.getByLabelText('Shell');
    expect(curl).toHaveTextContent('https://kb.example.com/api/v1/ask');
    expect(curl).toHaveTextContent('$KB_TOKEN');
    await user.click(screen.getByRole('button', { name: 'Python' }));
    expect(screen.getByLabelText('Install', { selector: 'pre' })).toHaveTextContent(
      'pip install ./sdk/python',
    );
    expect(screen.getByLabelText('Python', { selector: 'pre' })).toHaveTextContent(
      'os.environ["KB_TOKEN"]',
    );

    expect(
      screen.getAllByRole('button', { name: /^(cURL|JavaScript \(npm\)|Python|Java|Rust)$/ }),
    ).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: 'Java' }));
    expect(
      screen.getByLabelText('Java (AskKnowledgeBridge.java)', { selector: 'pre' }),
    ).toHaveTextContent('System.getenv("KB_TOKEN")');
    await user.click(screen.getByRole('button', { name: 'Rust' }));
    expect(screen.getByLabelText('Install', { selector: 'pre' })).toHaveTextContent(
      'cargo add reqwest',
    );
    expect(screen.getByLabelText('Rust (src/main.rs)', { selector: 'pre' })).toHaveTextContent(
      'std::env::var("KB_TOKEN")',
    );

    await user.click(screen.getByRole('button', { name: 'MCP' }));
    expect(screen.getByRole('link', { name: 'Open Channels' })).toHaveAttribute(
      'href',
      '/plugins?action=chat',
    );
    expect(screen.getByText('Microsoft Copilot Studio')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Cursor' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'VS Code' }));
    expect(screen.getByLabelText('.vscode/mcp.json')).toHaveTextContent(
      'https://kb.example.com/mcp',
    );
    await user.click(screen.getByRole('button', { name: 'Codex (OpenAI)' }));
    expect(screen.getByLabelText('~/.codex/config.toml')).toHaveTextContent(
      'bearer_token_env_var = "KB_TOKEN"',
    );
    await user.click(screen.getByRole('button', { name: 'Antigravity (Google)' }));
    expect(screen.getByLabelText('Antigravity mcp_config.json')).toHaveTextContent(
      '"serverUrl": "https://kb.example.com/mcp"',
    );

    await user.click(screen.getByRole('button', { name: 'REST API' }));
    expect(screen.getByRole('link', { name: /OpenAPI contract/ })).toHaveAttribute(
      'href',
      '/api/v1/openapi.yaml',
    );
    expect(screen.getByRole('table', { name: 'Error answers' })).toHaveTextContent('rate-limited');
  });
});

describe('Plugins › Developers › Access tokens', () => {
  it('creates a token, shows it once and checks it against the API', async () => {
    const services = createUiServices('USER');
    const connectors = withConnectors(services, true);
    const { user } = renderWorkspace(services, '/plugins?action=developers');

    await user.click(await screen.findByRole('button', { name: 'Access tokens' }));
    await user.type(await screen.findByLabelText('Token name'), 'Sales assistant');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    expect(connectors.createToken).toHaveBeenCalledWith('Sales assistant', 90);
    expect(await screen.findByText(SECRET)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(connectors.checkToken).toHaveBeenCalledWith(SECRET);
    expect(await screen.findByText(/Works\. Signed in as Dev Person/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('offers no token test while the REST API is off', async () => {
    const services = createUiServices('USER');
    withConnectors(services, false);
    const { user } = renderWorkspace(services, '/plugins?action=developers');

    expect(await screen.findByText(/KB_PUBLIC_API_ENABLED=true/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Access tokens' }));
    await user.type(screen.getByLabelText('Token name'), 'Script');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    expect(await screen.findByText(SECRET)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Test' })).not.toBeInTheDocument();
  });

  it('asks before revoking a token', async () => {
    const services = createUiServices('USER');
    const connectors = withConnectors(services, true, [saved]);
    const { user } = renderWorkspace(services, '/plugins?action=developers');

    await user.click(await screen.findByRole('button', { name: 'Access tokens' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke Sales assistant' }));
    const dialog = await screen.findByRole('dialog', { name: 'Revoke token?' });
    expect(connectors.revokeToken).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    expect(connectors.revokeToken).toHaveBeenCalledWith(1);
  });
});
