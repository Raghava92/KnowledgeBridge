import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocalModelFiles } from '../src/features/models/LocalModelFiles';
import type { LocalOptions, ModelAdminService } from '../src/services/modelAdminService';

function show(options: LocalOptions, onRemote = vi.fn()) {
  const service = {
    list: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    localOptions: vi.fn(async () => options),
  } as unknown as ModelAdminService;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LocalModelFiles
        service={service}
        endpoint="http://127.0.0.1:11434/v1"
        onRegistered={vi.fn()}
        onRemote={onRemote}
      />
    </QueryClientProvider>,
  );
  return { onRemote };
}

describe('Local model files', () => {
  it('tells the operator how to point the app at a models folder when none is configured', async () => {
    show({ configured: false, weights: [], remoteHosts: [], importAvailable: true });
    expect(await screen.findByText(/KB_MODELS_DIR/)).toBeVisible();
    expect(screen.queryByText('Runtime on another computer')).toBeNull();
  });

  it('says when the folder holds no model files', async () => {
    show({ configured: true, weights: [], remoteHosts: [], importAvailable: true });
    expect(await screen.findByText(/No GGUF files or safetensors folders/)).toBeVisible();
  });

  it('offers a remote runtime only for hosts the operator allowed', async () => {
    const { onRemote } = show({
      configured: false,
      weights: [],
      remoteHosts: ['gpu-box.lan'],
      importAvailable: false,
    });
    const input = await screen.findByLabelText(/Runtime address/);
    expect(screen.getByText(/Allowed hosts: gpu-box.lan/)).toBeVisible();
    await userEvent.type(input, 'http://gpu-box.lan:11434/v1');
    await userEvent.click(screen.getByRole('button', { name: 'Use this runtime' }));
    expect(onRemote).toHaveBeenCalledWith('http://gpu-box.lan:11434/v1');
  });
});
