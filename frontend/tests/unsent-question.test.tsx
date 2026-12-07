import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { clearAllUnsent, readUnsent, saveUnsent } from '../src/domain/unsentQuestion';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(() => {
  prepareWorkspace();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('the question you are typing', () => {
  it('is still in the box after visiting another page and starting a new chat from the sidebar', async () => {
    const { user } = renderWorkspace(createUiServices('USER'));
    const box = await screen.findByLabelText('Your question');
    await user.type(box, 'What did we decide about the Phoenix migration');
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    await screen.findByRole('heading', { level: 1, name: 'Collections' });
    await user.click(screen.getByRole('link', { name: 'New Chat' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Your question')).toHaveValue(
        'What did we decide about the Phoenix migration',
      ),
    );
  });

  it('is removed when the question is sent', async () => {
    const { user } = renderWorkspace(createUiServices('USER'));
    const box = await screen.findByLabelText('Your question');
    await user.type(box, 'Migration decision');
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(Object.keys(window.sessionStorage).filter((key) => key.includes('unsent'))).toHaveLength(
      0,
    );
  });

  it('is forgotten on sign-out and never kept when empty', () => {
    saveUnsent('user-1', 'Half a thought');
    saveUnsent('user-2', 'Another');
    expect(readUnsent('user-1')).toBe('Half a thought');
    saveUnsent('user-1', '   ');
    expect(readUnsent('user-1')).toBe('');
    clearAllUnsent();
    expect(readUnsent('user-2')).toBe('');
    expect(readUnsent(undefined)).toBe('');
  });
});
