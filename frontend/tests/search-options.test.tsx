import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import {
  chooseQueryMode,
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('starts with Regex and OCR on and Deep thinking off, and sends what the chat box menu sets', async () => {
  const services = createUiServices();
  const query = vi.spyOn(services.knowledge, 'query');
  const { user } = renderWorkspace(services);
  const question = await screen.findByLabelText('Your question');
  await user.click(screen.getByRole('button', { name: 'Query settings' }));
  expect(screen.getByRole('menuitemcheckbox', { name: /Regex/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(screen.getByRole('menuitemcheckbox', { name: /OCR/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(screen.getByRole('menuitemcheckbox', { name: /Deep thinking/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await user.click(screen.getByRole('button', { name: 'Close dialog' }));
  await chooseQueryMode(user, 'Search');
  await user.click(screen.getByRole('button', { name: 'Query settings' }));
  // Deep thinking only applies to AI answers.
  expect(screen.getByRole('menuitemcheckbox', { name: /Deep thinking/ })).toBeDisabled();
  await user.click(screen.getByRole('menuitemcheckbox', { name: /OCR/ }));
  expect(screen.getByRole('menuitemcheckbox', { name: /OCR/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await user.click(screen.getByRole('button', { name: 'Close dialog' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Query settings' })).not.toBeInTheDocument(),
  );
  await user.type(question, 'INV-\\d{{6}{Enter}');
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
  expect(query.mock.calls[0]?.[0]).toMatchObject({
    question: 'INV-\\d{6}',
    mode: 'search',
    regex: true,
    ocr: false,
  });
});
