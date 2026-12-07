import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { createDemoModels } from '../src/mocks/models';
import { ServiceError } from '../src/services/errors';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);
describe('personalization and model settings', () => {
  it('preserves the entered key after local model identifier validation fails and clears it before a network save', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    const save = vi.fn(async () => {
      throw new ServiceError('server');
    });
    Object.assign(services, catalog, { modelAdmin: { ...catalog.modelAdmin, save } });
    const { user } = renderWorkspace(services, '/models');
    await user.click(await screen.findByRole('button', { name: 'Add model' }));
    await user.click(await screen.findByRole('button', { name: /New model/ }));
    await user.type(screen.getByLabelText('Display name (optional)'), 'OpenRouter');
    await user.type(screen.getByLabelText('Service base URL'), 'https://openrouter.ai/api/v1');
    const key = screen.getByLabelText(/^API key/);
    await user.type(key, 'synthetic-form-key');
    await user.click(screen.getByRole('button', { name: 'Save model' }));
    expect(key).toHaveValue('synthetic-form-key');
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Enter an API key');
    await user.type(screen.getByLabelText('Model ID'), 'vendor/model');
    await user.click(screen.getByRole('button', { name: 'Save model' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(key).toHaveValue('');
    expect(JSON.stringify(localStorage)).not.toContain('synthetic-form-key');
  });
  it('offers one configured backend model with an explicit paid connection test', async () => {
    const services = createUiServices('ADMIN');
    const save = vi.fn();
    let record = {
      id: 'demo-openrouter',
      name: 'Claude Haiku 4.5',
      providerModel: 'anthropic/claude-haiku-4.5',
      hosting: 'api' as const,
      protocol: 'openai-compatible' as const,
      endpoint: 'https://openrouter.ai/api/v1',
      enabled: true,
      availableToUsers: true,
      temperature: 0,
      maxOutputTokens: 1600,
      credentialConfigured: true,
      status: 'untested' as 'untested' | 'ready',
    };
    const test = vi.fn(async (id: string) => {
      expect(id).toBe('demo-openrouter');
      record = { ...record, status: 'ready' };
      return record;
    });
    Object.assign(services, {
      mode: 'backend',
      modelAdmin: { list: async () => [record], save, remove: async () => {}, test },
    });
    const { user } = renderWorkspace(services, '/models');
    const button = await screen.findByRole('button', { name: 'Test connection (API request)' });
    expect(screen.queryByRole('button', { name: 'Add model' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^API key/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Enable hybrid retrieval' }),
    ).not.toBeInTheDocument();
    expect(test).not.toHaveBeenCalled();
    await user.click(button);
    await waitFor(() => expect(test).toHaveBeenCalledOnce());
    expect(await screen.findByText(/The model returned a valid answer/)).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });
  it('disables backend connection tests until the local API key is configured', async () => {
    const services = createUiServices('ADMIN');
    const test = vi.fn();
    const record = {
      id: 'demo-openrouter',
      name: 'Claude Haiku 4.5',
      providerModel: 'anthropic/claude-haiku-4.5',
      hosting: 'api' as const,
      protocol: 'openai-compatible' as const,
      endpoint: 'https://openrouter.ai/api/v1',
      enabled: false,
      availableToUsers: true,
      temperature: 0,
      maxOutputTokens: 1600,
      credentialConfigured: false,
      status: 'untested' as const,
    };
    Object.assign(services, {
      mode: 'backend',
      modelAdmin: {
        list: async () => [record],
        save: async () => {
          throw new ServiceError('unavailable');
        },
        remove: async () => {},
        test,
      },
    });
    renderWorkspace(services, '/models');
    expect(
      await screen.findByRole('button', { name: 'Test connection (API request)' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('combobox', { name: 'Embedding runtime location' }),
    ).not.toBeInTheDocument();
    expect(test).not.toHaveBeenCalled();
  });
  it('places model editor Cancel immediately before Save in one bottom action group', async () => {
    const services = createUiServices('ADMIN');
    Object.assign(
      services,
      createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' })),
    );
    const { user } = renderWorkspace(services, '/models');
    await user.click(await screen.findByRole('button', { name: 'Add model' }));
    await user.click(await screen.findByRole('button', { name: /New model/ }));
    const group = screen.getByRole('button', { name: 'Save model' }).parentElement!;
    expect(group).toHaveClass('form-actions');
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Cancel', 'Save model']);
    await user.click(within(group).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Save model' })).not.toBeInTheDocument();
  });
  it('uses switches for model availability and invalidates the approved catalog', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    Object.assign(services, catalog);
    const { user } = renderWorkspace(services, '/models');
    const toggle = await screen.findByRole('switch', { name: 'Enable Local model' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(screen.queryByText('Model availability updated.')).not.toBeInTheDocument();
    expect((await catalog.models.list()).map((model) => model.id)).not.toContain('demo-local');
  });
  it('offers personalization to users without exposing admin model management', async () => {
    const { user } = renderWorkspace(createUiServices());
    await screen.findByLabelText('Your question');
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(screen.queryByRole('button', { name: 'AI models' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Preferences' }));
    expect(screen.getByRole('combobox', { name: 'Default mode' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Default tone' })).toBeVisible();
  });

  it('clears write-only credentials before a failed save and presents only safe failure text', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    const save = vi.fn(async () => {
      throw new ServiceError('server', 'synthetic-key-ui');
    });
    Object.assign(services, catalog, { modelAdmin: { ...catalog.modelAdmin, save } });
    const { user } = renderWorkspace(services);
    await screen.findByLabelText('Your question');
    await user.click(screen.getByRole('link', { name: 'AI models' }));
    await user.click(await screen.findByRole('button', { name: 'Add model' }));
    await user.click(await screen.findByRole('button', { name: /New model/ }));
    await user.type(screen.getByLabelText('Display name (optional)'), 'Provider');
    await user.type(screen.getByLabelText('Model ID'), 'provider-model');
    await user.type(screen.getByLabelText('Service base URL'), 'https://provider.example/v1');
    const key = screen.getByLabelText(/^API key/);
    await user.type(key, 'synthetic-key-ui');
    await user.click(screen.getByRole('button', { name: 'Save model' }));
    expect(await screen.findByText('The server could not complete the request.')).toBeVisible();
    expect(key).toHaveValue('');
    expect(screen.queryByText('synthetic-key-ui')).not.toBeInTheDocument();
    expect(save.mock.calls).toHaveLength(1);
    expect(JSON.stringify(localStorage)).not.toContain('synthetic-key-ui');
  });

  it('toggles consecutive models without moving rows or changing neighboring state', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    await catalog.modelAdmin.save({
      name: 'Third model',
      providerModel: 'third',
      hosting: 'local',
      protocol: 'ollama',
      endpoint: 'http://local.example',
      enabled: true,
      availableToUsers: true,
      temperature: 0.3,
      maxOutputTokens: 4096,
    });
    Object.assign(services, catalog);
    const { user } = renderWorkspace(services, '/models');
    const api = await screen.findByRole('switch', { name: 'Enable API model' });
    expect(api).toHaveAttribute('data-tooltip', 'Disable');
    const third = screen.getByRole('switch', { name: 'Enable Third model' });
    const positions = screen
      .getAllByRole('switch')
      .map((control) => control.getAttribute('aria-label'));
    await user.click(api);
    await waitFor(() => expect(api).toHaveAttribute('aria-checked', 'false'));
    expect(api).toHaveAttribute('data-tooltip', 'Enable');
    expect(third).toHaveAttribute('aria-checked', 'true');
    await user.click(third);
    await waitFor(() => expect(third).toHaveAttribute('aria-checked', 'false'));
    expect(api).toHaveAttribute('aria-checked', 'false');
    await user.click(api);
    await waitFor(() => expect(api).toHaveAttribute('aria-checked', 'true'));
    expect(third).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getAllByRole('switch').map((control) => control.getAttribute('aria-label')),
    ).toEqual(positions);
  });

  it('places the admin page right after Access and before Plugins and redirects its old Settings bookmark', async () => {
    const services = createUiServices('ADMIN');
    Object.assign(
      services,
      createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' })),
    );
    renderWorkspace(services, '/settings?section=models');
    await screen.findByRole('heading', { name: 'AI models' });
    const links = within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole(
      'link',
    );
    const modelIndex = links.findIndex((link) => link.getAttribute('href') === '/models');
    expect(links[modelIndex + 1]).toHaveAttribute('href', '/plugins');
    expect(window.location.pathname).toBe('/models');
  });

  it('denies direct USER access to the admin page before loading its catalog', async () => {
    const services = createUiServices();
    const list = vi.fn(async () => []);
    services.modelAdmin = {
      list,
      save: async () => {
        throw new Error('Not permitted');
      },
      remove: async () => {},
    };
    renderWorkspace(services, '/models');
    await screen.findByRole('heading', { name: 'This area requires an admin.' });
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'AI models' })).not.toBeInTheDocument();
  });

  it('preserves advanced metadata when an older adapter uses the full-write availability fallback', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    const api = (await catalog.modelAdmin.list()).find((record) => record.id === 'demo-api');
    if (!api) throw new Error('API fixture required.');
    const configured = await catalog.modelAdmin.save({
      ...api,
      contextWindow: 32768,
      topP: 0.8,
      timeoutSeconds: 90,
      streaming: true,
      structuredOutput: true,
    });
    const save = vi.fn(catalog.modelAdmin.save);
    Object.assign(services, catalog, {
      modelAdmin: { list: catalog.modelAdmin.list, save, remove: catalog.modelAdmin.remove },
    });
    const { user } = renderWorkspace(services, '/models');
    await user.click(await screen.findByRole('switch', { name: 'Enable API model' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: configured.id,
          enabled: false,
          contextWindow: 32768,
          topP: 0.8,
          timeoutSeconds: 90,
          streaming: true,
          structuredOutput: true,
        }),
      ),
    );
    expect(
      (await catalog.modelAdmin.list()).find((record) => record.id === 'demo-local')?.enabled,
    ).toBe(true);
  });
});

describe('Add model presets', () => {
  it('starts with empty fields and no example text, tests the model and makes it the default when none is chosen', async () => {
    const services = createUiServices('ADMIN');
    const catalog = createDemoModels(() => ({ id: 'test-user', name: 'Admin', role: 'ADMIN' }));
    const saved = { ...(await catalog.modelAdmin.list())[0]!, id: 'openai-new' };
    const save = vi.fn(async () => saved);
    const test = vi.fn(async () => saved);
    const policy = {
      strategy: 'manual' as const,
      modelId: null,
      lookbackDays: 30,
      minimumSamples: 5,
      currency: 'USD',
    };
    const setDefaultPolicy = vi.fn(async (value: typeof policy) => value);
    Object.assign(services, catalog, {
      modelAdmin: {
        ...catalog.modelAdmin,
        save,
        test,
        getDefaultPolicy: vi.fn(async () => policy),
        setDefaultPolicy,
      },
    });
    // Made fresh for every run, so no key is written in the source.
    const pasted = crypto.randomUUID();
    const { user } = renderWorkspace(services, '/models');

    await user.click(await screen.findByRole('button', { name: 'Add model' }));
    const gallery = await screen.findByRole('list', { name: 'Model presets' });
    expect(within(gallery).getByRole('button', { name: /New model/ })).toBeVisible();
    expect(within(gallery).getByRole('button', { name: /Anthropic \(Claude\)/ })).toBeVisible();
    expect(within(gallery).queryByRole('button', { name: /Groq|Mistral|DeepSeek/ })).toBeNull();
    await user.click(within(gallery).getByRole('button', { name: /^OpenAI/ }));
    expect(await screen.findByRole('dialog', { name: 'Add OpenAI model' })).toBeVisible();
    expect(screen.getByText(/paste your OpenAI API key/)).toBeVisible();
    const address = screen.getByLabelText('Service base URL');
    expect(address).toHaveValue('');
    expect(address).not.toHaveAttribute('readonly');
    expect(address).not.toHaveAttribute('placeholder');
    for (const field of [
      screen.getByLabelText('Model ID'),
      screen.getByLabelText(/Display name/),
    ]) {
      expect(field).toHaveValue('');
      expect(field).not.toHaveAttribute('placeholder');
    }
    await user.type(screen.getByLabelText('Model ID'), 'gpt-5-mini');
    await user.type(screen.getByLabelText(/^API key/), pasted);
    await user.click(screen.getByRole('button', { name: 'Save model' }));
    expect(await screen.findByText('Enter the service base URL from your provider.')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    await user.type(address, 'https://api.openai.com/v1');
    expect(screen.getByLabelText(/^API key/)).toHaveValue(pasted);
    await user.click(screen.getByRole('button', { name: 'Save model' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'openai',
          providerModel: 'gpt-5-mini',
          endpoint: 'https://api.openai.com/v1',
          protocol: 'openai-compatible',
          apiKey: pasted,
          enabled: true,
        }),
      ),
    );
    await waitFor(() =>
      expect(setDefaultPolicy).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'openai-new' }),
      ),
    );
    expect(await screen.findByText(/It is now the default for answers/)).toBeVisible();
  });
});
