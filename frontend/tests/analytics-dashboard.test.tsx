import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usageRequestSchema } from '../src/domain/usage';
import { createUiServices, renderWorkspace } from './workspace-fixtures';
import {
  byHour,
  byModel,
  filterRecords,
  latencyBuckets,
  percentile,
  series,
} from '../src/features/usage/analyticsData';

const now = Date.parse('2026-10-23T12:00:00Z');
const make = (index: number, extra: Record<string, unknown> = {}) =>
  usageRequestSchema.parse({
    requestId: 'r' + index,
    occurredAt: new Date(now - index * 3_600_000).toISOString(),
    operation: index % 5 === 0 ? 'search' : 'answer',
    modelId: index % 5 === 0 ? null : index % 2 ? 'm1' : 'm2',
    modelName: index % 2 ? 'OpenRouter: vendor/alpha' : 'beta',
    provider: 'x',
    execution: 'provider',
    status: index % 7 === 0 ? 'failed' : 'completed',
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
    latencyMs: 500 + index * 40,
    ...extra,
  });
const rows = Array.from({ length: 230 }, (_, index) => make(index));
const report = {
  description: 'x',
  rows: [],
  requests: rows,
  generatedAt: new Date(now).toISOString(),
};

describe('analytics numbers', () => {
  it('filters by period and model, and buckets by time', () => {
    expect(filterRecords(report, '1', '').length).toBe(25);
    expect(filterRecords(report, 'all', 'm1').every((row) => row.modelId === 'm1')).toBe(true);
    const buckets = series(filterRecords(report, '7', ''), 'day', now, 7 * 86_400_000);
    expect(buckets.reduce((sum, bucket) => sum + bucket.requests, 0)).toBe(
      filterRecords(report, '7', '').length,
    );
    expect(byHour(rows).reduce((sum, value) => sum + value, 0)).toBe(230);
  });
  it('summarises models, percentiles and speed buckets', () => {
    const models = byModel(rows);
    expect(models.map((model) => model.name)).toEqual(
      expect.arrayContaining(['vendor/alpha', 'beta']),
    );
    expect(percentile([1, 2, 3, 4, 100], 0.5)).toBe(3);
    expect(percentile([], 0.5)).toBeNull();
    expect(latencyBuckets(rows).reduce((sum, bucket) => sum + bucket.value, 0)).toBeGreaterThan(0);
  });
});

async function open(tab = 'Overview') {
  const services = createUiServices('ADMIN');
  vi.spyOn(services.usage, 'get').mockResolvedValue(report);
  const view = renderWorkspace(services, '/usage');
  if (tab !== 'Overview') await view.user.click(await screen.findByRole('button', { name: tab }));
  return view;
}

describe('analytics dashboard', () => {
  it('shows measured tokens, the token tiles and the day squares for the period chosen on the period bar', async () => {
    const { user } = await open();
    const period = await screen.findByRole('group', { name: 'Analytics period' });
    expect(within(period).getByRole('button', { name: '7d' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary).toHaveTextContent(/Tokens used/);
    expect(summary).toHaveTextContent(/Measured on \d+ of \d+ answers/);
    expect(summary).toHaveTextContent(/Cost\s*Not set up/);
    const usage = screen.getByRole('region', { name: 'Token usage' });
    expect(usage).toHaveTextContent(/Input/);
    expect(usage).toHaveTextContent(/Output/);
    expect(screen.getByRole('list', { name: 'Requests per day' })).toBeVisible();
    await user.click(within(period).getByRole('button', { name: '24h' }));
    expect(within(period).getByRole('button', { name: '24h' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByText(/Report scope/i)).not.toBeInTheDocument();
  });
  it('filters by text, a minimum token count with a custom value, and offers token filtering only on Overview and Requests', async () => {
    const { user } = await open('Requests');
    await user.click(await screen.findByRole('button', { name: 'All' }));
    const log = () => screen.getByRole('region', { name: 'Request log' });
    expect(within(log()).getByRole('status')).toHaveTextContent('1–10 of 230');
    await user.type(
      screen.getByRole('searchbox', { name: /Search by date, model, person/ }),
      'alpha',
    );
    const rows = within(log()).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => /vendor\/alpha|Search/.test(row.textContent ?? ''))).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.click(screen.getByRole('combobox', { name: 'Minimum tokens' }));
    await user.click(screen.getByRole('option', { name: 'Custom…' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Minimum tokens per request' }), '151');
    expect(screen.getByText(/0 of 230 requests/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.click(screen.getByRole('button', { name: 'Models' }));
    expect(screen.queryByRole('combobox', { name: 'Minimum tokens' })).not.toBeInTheDocument();
  });
  it('opens every figure of a request in one details dialog', async () => {
    const { user } = await open('Requests');
    await user.click(await screen.findByRole('button', { name: 'All' }));
    const log = screen.getByRole('region', { name: 'Request log' });
    expect(
      within(log)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Date', 'Model', 'Tokens', 'Response', 'Cost', 'Details']);
    await user.click(within(log).getAllByRole('button', { name: /^Details for/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Request details' });
    for (const term of [
      'Type',
      'Person',
      'Result',
      'Input tokens',
      'Output tokens',
      'Input cost',
      'Output cost',
      'Total cost',
    ])
      expect(within(dialog).getByText(term)).toBeVisible();
  });
  it('lists requests 10 at a time in a table, with a page-size choice and newer and older buttons', async () => {
    const { user } = await open('Requests');
    await user.click(await screen.findByRole('button', { name: 'All' }));
    const requests = screen.getByRole('region', { name: 'Request log' });
    expect(within(requests).getByRole('combobox', { name: 'Rows per page' })).toHaveTextContent(
      '10 per page',
    );
    expect(within(requests).getAllByRole('row')).toHaveLength(11);
    expect(within(requests).getByRole('button', { name: 'Newer requests' })).toBeDisabled();
    await user.click(within(requests).getByRole('button', { name: 'Older requests' }));
    expect(within(requests).getByRole('status')).toHaveTextContent('11–20 of 230');
  });
  it('offers Clear and History in the options menu; History shows every request and goes back to current', async () => {
    const services = createUiServices('ADMIN');
    const since = new Date(now - 86_400_000).toISOString();
    vi.spyOn(services.usage, 'get').mockResolvedValue({ ...report, since });
    const history = vi.fn(async () => ({ ...report, since }));
    services.usage = {
      ...services.usage,
      getHistory: history,
      reset: vi.fn(async () => undefined),
    };
    const { user } = renderWorkspace(services, '/usage');
    await screen.findByRole('region', { name: 'Summary' });
    await user.click(screen.getByRole('button', { name: 'Analytics options' }));
    expect(screen.getByRole('menuitem', { name: 'Clear' })).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: 'History' }));
    expect(
      await screen.findByText(/History: every request ever recorded, including before the clear/),
    ).toBeVisible();
    expect(history).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Back to current' }));
    expect(screen.queryByText(/History: every request ever recorded/)).not.toBeInTheDocument();
  });
  it('shows models and people as compact tables, most tokens first, each with a details dialog', async () => {
    const { user } = await open('Models');
    const models = await screen.findByRole('region', { name: 'Model ranking' });
    expect(
      within(models)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Model', 'Tokens', 'Share', 'Requests', 'Success', 'Cost', 'Details']);
    expect(within(models).getAllByRole('row').length).toBeGreaterThan(2);
    await user.click(within(models).getAllByRole('button', { name: /^Details for/ })[0]!);
    expect(within(await screen.findByRole('dialog')).getByText('Slowest 5%')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'People' }));
    expect(await screen.findByRole('region', { name: 'People ranking' })).toBeVisible();
  });
});
