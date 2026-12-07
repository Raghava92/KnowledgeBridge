import { Profiler } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { QueryResults } from '../src/features/ask/QueryResults';
import type { QueryResult } from '../src/domain/knowledge';
import { sourceFixture } from './workspace-fixtures';
import { writeFileSync } from 'node:fs';

it('reuses unchanged evidence during draft updates and renders new results', () => {
  const sources = Array.from({ length: 60 }, (_, index) => ({
    ...sourceFixture,
    id: 'source-' + index,
    title: 'Decision ' + index,
    rank: index + 1,
  }));
  // Search results list every source with its date, so repeated date formatting shows whether evidence is re-rendered.
  const result = { kind: 'search', sources } as QueryResult;
  const format = vi.spyOn(Date.prototype, 'toLocaleDateString');
  const durations: number[] = [];
  const content = (value: QueryResult) => (
    <MemoryRouter>
      <Profiler
        id="evidence"
        onRender={(_id, phase, duration) => {
          if (phase === 'update') durations.push(duration);
        }}
      >
        <QueryResults result={value} demo={false} question="Decision?" />
      </Profiler>
    </MemoryRouter>
  );
  const view = render(content(result));
  const initialCalls = format.mock.calls.length;
  for (let index = 0; index < 25; index++) view.rerender(content(result));
  const repeatCalls = format.mock.calls.length - initialCalls;
  const sorted = durations.slice(5).sort((a, b) => a - b);
  const metric = {
    metric: 'unchanged-evidence-render',
    sources: 60,
    updates: 25,
    repeatedDateFormats: repeatCalls,
    meanMs: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    p95Ms: sorted[Math.floor(sorted.length * 0.95)],
  };
  if (process.env.KB_PROFILE_OUTPUT)
    writeFileSync(process.env.KB_PROFILE_OUTPUT, JSON.stringify(metric));
  view.rerender(
    content({
      ...result,
      sources: [{ ...sources[0]!, title: 'Updated decision' }, ...sources.slice(1)],
    } as QueryResult),
  );
  expect(screen.getByText(/Updated decision/)).toBeVisible();
  expect(format.mock.calls.length).toBeGreaterThan(initialCalls);
  format.mockRestore();
  expect(initialCalls).toBeGreaterThan(0);
  expect(repeatCalls).toBe(0);
});
