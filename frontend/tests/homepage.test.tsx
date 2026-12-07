import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ServiceError } from '../src/services/errors';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { appearanceStorageKey } from '../src/app/ThemeProvider';
import { defaultAppearanceProfile } from '../src/domain/appearance';

beforeEach(prepareWorkspace);

it('keeps the public homepage available without fetching company records, even when session lookup fails', async () => {
  const services = createUiServices(null);
  vi.spyOn(services.session, 'getSession').mockRejectedValue(new ServiceError('network'));
  const list = vi.spyOn(services.knowledge, 'list');
  const query = vi.spyOn(services.knowledge, 'query');
  const get = vi.spyOn(services.knowledge, 'get');
  const models = vi.fn(async () => []);
  services.models = { list: models };
  const usage = vi.spyOn(services.usage, 'get');
  renderWorkspace(services);
  expect(
    await screen.findByRole('heading', { level: 1, name: /Ask your company knowledge/ }),
  ).toBeVisible();
  // Light, with Blur on by default in a new browser.
  expect(document.documentElement).toHaveAttribute('data-theme', 'blur-light');
  expect(screen.getByRole('region', { name: 'Product overview' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Verifiable answers' })).toBeVisible();
  expect(
    screen.getByRole('img', {
      name: /Illustration: a chat window where a question gets an answer with numbered citations/,
    }),
  ).toBeVisible();
  expect(
    screen.getByRole('img', {
      name: /Illustration: a review calendar, a checked document and two reviewers/,
    }),
  ).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Current knowledge' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Model choice' })).toBeVisible();
  expect(screen.queryByText(/Demo workspace|Sample sessions only/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Switch to dark theme' })).not.toHaveAttribute(
    'aria-expanded',
  );
  expect(screen.queryByRole('group', { name: 'Quick theme' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
  expect(list).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  expect(models).not.toHaveBeenCalled();
  expect(usage).not.toHaveBeenCalled();
});

it.each(['light', 'dark'] as const)(
  'keeps %s mode through credentials and sign-in without overwriting account preferences',
  async (mode) => {
    const saved = {
      ...defaultAppearanceProfile,
      theme: mode === 'dark' ? 'light' : 'dark',
      defaultTheme: mode === 'dark' ? 'light' : 'dark',
      sendKey: 'enter',
      appearance: {
        ...defaultAppearanceProfile.appearance,
        fontFamily: 'source-serif',
        fontType: 'serif',
        fontSize: 18,
        spacing: 'custom',
        spacingPx: 20,
      },
    };
    localStorage.setItem(appearanceStorageKey('test-user'), JSON.stringify(saved));
    const { user } = renderWorkspace(createUiServices(null));
    await screen.findByRole('heading', { level: 1, name: /Ask your company knowledge/ });
    if (mode === 'dark')
      await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.querySelector('.home-page')).toHaveAttribute('data-public-mode', mode);
    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Sign in' }));
    await screen.findByLabelText('Email');
    expect(document.querySelector('.login-page')).toHaveAttribute('data-public-mode', mode);
    expect(
      screen.queryByRole('button', { name: /^Switch to (light|dark) theme$/ }),
    ).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Email'), 'user@example.test');
    await user.type(screen.getByLabelText('Password'), 'valid-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByLabelText('Your question');
    expect(document.documentElement).toHaveAttribute('data-color-mode', mode);
    expect(document.documentElement.style.fontSize).toBe('18px');
    expect(localStorage.getItem(appearanceStorageKey('test-user'))).toBe(JSON.stringify(saved));
  },
);

it('honors a restored account palette instead of applying unresolved guest defaults', async () => {
  localStorage.setItem(
    appearanceStorageKey('test-user'),
    JSON.stringify({
      ...defaultAppearanceProfile,
      theme: 'microsoft-dark',
      defaultTheme: 'microsoft-dark',
    }),
  );
  renderWorkspace(createUiServices('USER'));
  await screen.findByLabelText('Your question');
  expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
});

it('retains a matching account palette after choosing a theme with the keyboard on home', async () => {
  localStorage.setItem(
    appearanceStorageKey('test-user'),
    JSON.stringify({
      ...defaultAppearanceProfile,
      theme: 'microsoft-dark',
      defaultTheme: 'microsoft-dark',
    }),
  );
  const { user } = renderWorkspace(createUiServices(null));
  await screen.findByRole('heading', { level: 1, name: /Ask your company knowledge/ });
  screen.getByRole('button', { name: 'Switch to dark theme' }).focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Switch to light theme' })).toHaveFocus();
  await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Sign in' }));
  await screen.findByLabelText('Email');
  await user.type(screen.getByLabelText('Email'), 'user@example.test');
  await user.type(screen.getByLabelText('Password'), 'valid-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByLabelText('Your question');
  expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
});

it('retains the selected color mode after failed sign-in and reports blocked device storage', async () => {
  const services = createUiServices(null);
  vi.spyOn(services.session, 'signIn').mockRejectedValue(new ServiceError('network'));
  const { user } = renderWorkspace(services);
  await screen.findByRole('heading', { level: 1, name: /Ask your company knowledge/ });
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  try {
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(screen.getByText(/These settings will last only for this session/)).toBeVisible();
    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Sign in' }));
    await screen.findByLabelText('Email');
    await user.type(screen.getByLabelText('Email'), 'user@example.test');
    await user.type(screen.getByLabelText('Password'), 'valid-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
    expect(document.querySelector('.login-page')).toHaveAttribute('data-public-mode', 'dark');
    expect(document.documentElement).toHaveAttribute('data-color-mode', 'dark');
  } finally {
    write.mockRestore();
  }
});

it('enters sign-in from home and preserves the authenticated root chat route', async () => {
  const { user } = renderWorkspace(createUiServices(null));
  await screen.findByRole('heading', { level: 1, name: /Ask your company knowledge/ });
  await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Sign in' }));
  await user.type(await screen.findByLabelText('Email'), 'user@example.test');
  await user.type(screen.getByLabelText('Password'), 'valid-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByLabelText('Your question')).toBeVisible();
  expect(window.location.pathname).toBe('/');
  expect(screen.queryByRole('region', { name: 'Product overview' })).not.toBeInTheDocument();
});

it('keeps protected deep links gated instead of replacing their login with public content', async () => {
  renderWorkspace(createUiServices(null), '/models');
  expect(await screen.findByLabelText('Email')).toBeVisible();
  expect(window.location.pathname).toBe('/login');
  expect(
    screen.queryByRole('heading', { level: 1, name: /Ask your company knowledge/ }),
  ).not.toBeInTheDocument();
});
