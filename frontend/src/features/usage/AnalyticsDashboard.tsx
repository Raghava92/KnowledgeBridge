import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pager } from '../../components/ui/Pager';
import type { UsageReport, UsageRequest } from '../../domain/usage';
import { usageRequestsToCsv, usageToCsv } from '../../domain/usage';
import { requestTokens } from '../../domain/usageAnalytics';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { Button, Dialog } from '../../components/primitives';
import { Presence } from '../../motion/Presence';
import { Info20Regular } from '../../components/ui/appIcons';
import {
  compact,
  filterRecords,
  isAI,
  isSearch,
  money,
  ms,
  percentile,
  rangeOptions,
} from './analyticsData';
import type { Range } from './analyticsData';
import './analytics.css';

export type DashboardTab = 'overview' | 'activity' | 'performance' | 'employees';

const periodWords: Record<Range, string> = {
  '1': 'Last 24 hours',
  '7': 'Last 7 days',
  '30': 'Last 30 days',
  '60': 'Last 60 days',
  '90': 'Last 90 days',
  all: 'All time',
};
const percent = (part: number, whole: number) =>
  whole === 0 ? '—' : Math.round((part / whole) * 100) + '%';
const modelName = (row: UsageRequest) =>
  (row.modelName ?? row.modelId ?? 'No model').replace(/^[^:]+:\s*/, '');
const kindOf = (row: UsageRequest) => (isSearch(row) && !row.modelId ? 'Search' : 'AI answer');
const resultOf = (row: UsageRequest) =>
  row.status === 'completed' ? 'Completed' : row.status === 'failed' ? 'Failed' : 'Stopped';
const when = (at: string) =>
  new Date(at).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const count = (value: number | null) => (value === null ? '—' : value.toLocaleString());

/**
 * Token figures for a set of requests, from the provider's own usage reports only. Requests whose provider sent no report
 * are counted apart and never guessed, so every number shown is a measured one.
 */
type Tokens = {
  input: number;
  output: number;
  cached: number;
  total: number;
  measured: number;
  unmeasured: number;
};
function tokensOf(rows: readonly UsageRequest[]): Tokens {
  const out: Tokens = { input: 0, output: 0, cached: 0, total: 0, measured: 0, unmeasured: 0 };
  for (const row of rows) {
    if (isSearch(row) && !row.modelId) continue;
    const total = requestTokens(row);
    if (total === null || total === 0) {
      if (row.status === 'completed') out.unmeasured++;
      continue;
    }
    out.measured++;
    out.total += total;
    out.input += row.inputTokens ?? 0;
    out.output += row.outputTokens ?? 0;
    out.cached += row.cachedInputTokens ?? 0;
  }
  return out;
}

/**
 * Cost of the priced requests in their main currency: the total, and its input and output parts where the price says how it
 * splits. Requests without a price are counted apart, never estimated.
 */
type Spend = {
  amount: number;
  input: number;
  output: number;
  split: number;
  currency: string | null;
  priced: number;
  charged: number;
  mixed: boolean;
};
function spendOf(rows: readonly UsageRequest[]): Spend {
  const totals = new Map<string, number>();
  for (const row of rows)
    if (row.cost)
      totals.set(row.cost.currency, (totals.get(row.cost.currency) ?? 0) + row.cost.amount);
  const [first] = [...totals].sort((a, b) => b[1] - a[1]);
  const currency = first?.[0] ?? null;
  const out: Spend = {
    amount: first?.[1] ?? 0,
    input: 0,
    output: 0,
    split: 0,
    currency,
    priced: 0,
    charged: 0,
    mixed: totals.size > 1,
  };
  for (const row of rows) {
    if (!row.cost) continue;
    out.priced++;
    if (row.cost.kind === 'measured') out.charged++;
    if (
      row.cost.currency !== currency ||
      row.cost.inputAmount === null ||
      row.cost.outputAmount === null
    )
      continue;
    out.split++;
    out.input += row.cost.inputAmount;
    out.output += row.cost.outputAmount;
  }
  return out;
}
const spendText = (spend: Spend) => (spend.priced ? money(spend.amount, spend.currency) : '—');
const costParts = (spend: Spend) =>
  spend.split
    ? [money(spend.input, spend.currency), money(spend.output, spend.currency)]
    : ['—', '—'];
/** Where the cost figures come from: the provider's own charge, prices entered or fetched for the model, or both. */
function costBasis(spend: Spend): string {
  if (!spend.priced) return '';
  if (spend.charged === spend.priced) return 'Charged by the provider';
  if (!spend.charged) return 'Estimated from model prices';
  return (
    spend.charged + ' charged by the provider, ' + (spend.priced - spend.charged) + ' estimated'
  );
}
const NO_PRICES =
  'No prices yet. OpenRouter and local models are priced automatically; enter rates for other models in Models.';

type Group = {
  id: string;
  name: string;
  rows: UsageRequest[];
  tokens: Tokens;
  spend: Spend;
  failed: number;
  ai: number;
  typical: number | null;
  slow: number | null;
  last: number;
};
function groupBy(
  rows: readonly UsageRequest[],
  key: (row: UsageRequest) => string | null,
  name: (row: UsageRequest) => string,
): Group[] {
  const groups = new Map<string, UsageRequest[]>();
  for (const row of rows) {
    const id = key(row);
    if (id === null) continue;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return [...groups]
    .map(([id, entries]) => {
      const times = entries.flatMap((row) =>
        row.status === 'completed' && row.latencyMs !== null ? [row.latencyMs] : [],
      );
      return {
        id,
        name: name(entries[0]!),
        rows: entries,
        tokens: tokensOf(entries),
        spend: spendOf(entries),
        failed: entries.filter((row) => row.status === 'failed').length,
        ai: entries.filter(isAI).length,
        typical: percentile(times, 0.5),
        slow: percentile(times, 0.95),
        last: Math.max(...entries.map((row) => Date.parse(row.occurredAt))),
      };
    })
    .sort((a, b) => b.tokens.total - a.tokens.total || b.rows.length - a.rows.length);
}

function Tile({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: 'good' | 'warn' | 'todo';
}) {
  return (
    <div className="axn-stat" data-tone={tone}>
      <span className="axn-label">{label}</span>
      <strong>{value}</strong>
      {note && <span className="axn-note">{note}</span>}
    </div>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_WEEKS = 13;

/**
 * Requests per day as a month-style calendar: a row per week, a column per weekday, each day showing its date and filled
 * by how busy it was. Longer periods show their last 13 weeks. Pointing at or focusing a day reads out its figures.
 */
function DayCalendar({
  rows,
  anchor,
  days,
}: {
  rows: UsageRequest[];
  anchor: number;
  days: number;
}) {
  const shown = Math.min(Math.max(days, 1), MAX_WEEKS * 7);
  const cells = useMemo(() => {
    const today = new Date(anchor);
    today.setHours(0, 0, 0, 0);
    const perDay = new Map<number, { requests: number; tokens: number }>();
    for (const row of rows) {
      const day = new Date(row.occurredAt);
      day.setHours(0, 0, 0, 0);
      const entry = perDay.get(day.getTime()) ?? { requests: 0, tokens: 0 };
      entry.requests++;
      entry.tokens += requestTokens(row) ?? 0;
      perDay.set(day.getTime(), entry);
    }
    return Array.from({ length: shown }, (_, index) => {
      const date = new Date(today);
      date.setDate(today.getDate() - (shown - 1 - index));
      return {
        start: date.getTime(),
        ...(perDay.get(date.getTime()) ?? { requests: 0, tokens: 0 }),
      };
    });
  }, [rows, anchor, shown]);
  const lead = (new Date(cells[0]!.start).getDay() + 6) % 7;
  const grid: Array<(typeof cells)[number] | null> = [
    ...Array.from({ length: lead }, () => null),
    ...cells,
  ];
  while (grid.length % 7) grid.push(null);
  const most = Math.max(1, ...cells.map((cell) => cell.requests));
  const busiest = cells.reduce(
    (best, cell) => (cell.requests > best.requests ? cell : best),
    cells[0]!,
  );
  const active = cells.filter((cell) => cell.requests > 0).length;
  const total = cells.reduce((sum, cell) => sum + cell.requests, 0);
  const [focus, setFocus] = useState<number | null>(null);
  const pointed = focus === null ? null : grid[focus];
  const label = (start: number) =>
    new Date(start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const level = (value: number) => (value === 0 ? 0 : Math.max(1, Math.ceil((value / most) * 4)));
  return (
    <div className="axn-calendar">
      <div className="axn-cal">
        <div className="axn-cal-head" aria-hidden="true">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="axn-cal-grid" role="list" aria-label="Requests per day">
          {grid.map((cell, index) =>
            cell ? (
              <span
                key={cell.start}
                role="listitem"
                tabIndex={0}
                className="axn-day"
                data-level={level(cell.requests)}
                data-active={focus === index || undefined}
                aria-label={label(cell.start) + ': ' + cell.requests + ' requests'}
                onMouseEnter={() => setFocus(index)}
                onFocus={() => setFocus(index)}
                onMouseLeave={() => setFocus(null)}
                onBlur={() => setFocus(null)}
                data-month={new Date(cell.start).getDate() === 1 || undefined}
              >
                {new Date(cell.start).getDate() === 1
                  ? new Date(cell.start).toLocaleDateString([], { month: 'short' })
                  : new Date(cell.start).getDate()}
              </span>
            ) : (
              <span key={'pad' + index} className="axn-day-pad" aria-hidden="true" />
            ),
          )}
        </div>
        <div className="axn-cal-legend" aria-hidden="true">
          <span>Fewer</span>
          {[0, 1, 2, 3, 4].map((value) => (
            <i key={value} className="axn-swatch" data-level={value} />
          ))}
          <span>More</span>
        </div>
      </div>
      <dl className="axn-cal-facts">
        <div>
          <dt>Busiest day</dt>
          <dd>{busiest.requests ? label(busiest.start) + ' · ' + busiest.requests : '—'}</dd>
        </div>
        <div>
          <dt>Daily average</dt>
          <dd>{(total / cells.length).toFixed(1)} requests</dd>
        </div>
        <div>
          <dt>Active days</dt>
          <dd>
            {active} of {cells.length}
          </dd>
        </div>
      </dl>
      <p className="axn-hint" aria-live="polite">
        {pointed ? (
          <>
            <strong>{label(pointed.start)}</strong> · {pointed.requests} requests ·{' '}
            {pointed.tokens.toLocaleString()} tokens
          </>
        ) : days > shown ? (
          'Showing the last ' + MAX_WEEKS + ' weeks.'
        ) : (
          ' '
        )}
      </p>
    </div>
  );
}

function Overview({
  rows,
  anchor,
  span,
  range,
}: {
  rows: UsageRequest[];
  anchor: number;
  span: number;
  range: Range;
}) {
  const tokens = useMemo(() => tokensOf(rows), [rows]);
  const spend = useMemo(() => spendOf(rows), [rows]);
  if (!rows.length)
    return <p className="axn-empty">No requests match ({periodWords[range].toLowerCase()}).</p>;
  const ai = rows.filter(isAI).length;
  const failed = rows.filter((row) => row.status === 'failed').length;
  const times = rows.flatMap((row) =>
    row.status === 'completed' && row.latencyMs !== null ? [row.latencyMs] : [],
  );
  const coverage = tokens.measured + tokens.unmeasured;
  return (
    <div className="axn">
      <section className="axn-stats" aria-label="Summary">
        <Tile
          label="Tokens used"
          value={compact(tokens.total)}
          note={
            coverage ? `Measured on ${tokens.measured} of ${coverage} answers` : 'No AI answers yet'
          }
        />
        <Tile
          label="Requests"
          value={rows.length.toLocaleString()}
          note={`${ai.toLocaleString()} AI answers, ${(rows.length - ai).toLocaleString()} searches`}
        />
        <Tile
          label="Success rate"
          value={percent(rows.length - failed, rows.length)}
          note={failed ? failed + ' failed' : 'No failures'}
          tone={failed / rows.length > 0.1 ? 'warn' : 'good'}
        />
        <Tile
          label="Typical response"
          value={ms(percentile(times, 0.5))}
          note={times.length ? 'Slowest 5%: ' + ms(percentile(times, 0.95)) : 'No timed answers'}
        />
        {spend.priced ? (
          <Tile
            label="Cost"
            value={spendText(spend)}
            note={costBasis(spend) + (spend.mixed ? ', main currency only' : '')}
          />
        ) : (
          <Tile
            label="Cost"
            value="Not set up"
            note="Add prices to a model to see cost"
            tone="todo"
          />
        )}
      </section>
      <section className="axn-panel" aria-label="Cost">
        <header>
          <h2>Cost</h2>
          <span>
            {spend.priced
              ? `${spend.priced} of ${rows.length} requests priced · ${costBasis(spend)}`
              : ''}
          </span>
        </header>
        <div className="axn-stats axn-stats-tight">
          <Tile
            label="Input cost"
            value={costParts(spend)[0]!}
            note="Questions and source passages"
          />
          <Tile label="Output cost" value={costParts(spend)[1]!} note="Written answers" />
          <Tile
            label="Total cost"
            value={spendText(spend)}
            note={spend.mixed ? 'Main currency only' : 'Input and output together'}
          />
        </div>
        {!spend.priced ? (
          <p className="axn-note">{NO_PRICES}</p>
        ) : spend.split < spend.priced ? (
          <p className="axn-note">
            {spend.priced - spend.split} priced request{spend.priced - spend.split === 1 ? '' : 's'}{' '}
            had only a total from the provider, so{' '}
            {spend.priced - spend.split === 1 ? 'it is' : 'they are'} in the total but not in input
            or output.
          </p>
        ) : null}
      </section>
      <section className="axn-panel" aria-label="Token usage">
        <header>
          <h2>Token usage</h2>
          <span>
            {tokens.measured
              ? Math.round(tokens.total / tokens.measured).toLocaleString() +
                ' per answer on average'
              : ''}
          </span>
        </header>
        <div className="axn-stats axn-stats-tight">
          <Tile
            label="Input"
            value={compact(Math.max(0, tokens.input - tokens.cached))}
            note="Questions and source passages"
          />
          <Tile label="Cached input" value={compact(tokens.cached)} note="Reused by the provider" />
          <Tile label="Output" value={compact(tokens.output)} note="Written answers" />
        </div>
        {tokens.unmeasured > 0 && (
          <p className="axn-note">
            {tokens.unmeasured} answer{tokens.unmeasured === 1 ? '' : 's'} had no token report from
            the provider and
            {tokens.unmeasured === 1 ? ' is' : ' are'} not counted.
          </p>
        )}
      </section>
      <section className="axn-panel" aria-label="Activity by day">
        <header>
          <h2>Activity by day</h2>
          <span>{periodWords[range]}</span>
        </header>
        <DayCalendar rows={rows} anchor={anchor} days={Math.round(span / 86_400_000)} />
      </section>
    </div>
  );
}

/** A small "details" button at the end of a row; the dialog it opens holds every figure the compact row leaves out. */
function DetailsButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <Button
      iconOnly
      variant="ghost"
      className="axn-more"
      aria-label={'Details for ' + name}
      title="Details"
      onClick={onOpen}
    >
      <Info20Regular aria-hidden="true" />
    </Button>
  );
}

function Details({
  title,
  items,
  onClose,
}: {
  title: string;
  items: Array<[string, ReactNode]>;
  onClose: () => void;
}) {
  return (
    <Dialog open title={title} onClose={onClose} lightDismiss className="axn-details-dialog">
      <dl className="axn-details">
        {items.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}

function requestDetails(row: UsageRequest): Array<[string, ReactNode]> {
  return [
    ['Date', new Date(row.occurredAt).toLocaleString()],
    ['Type', kindOf(row)],
    ['Model', kindOf(row) === 'Search' ? '—' : modelName(row)],
    ['Person', row.userName ?? '—'],
    ['Result', resultOf(row)],
    ['Total tokens', count(requestTokens(row))],
    ['Input tokens', count(row.inputTokens)],
    ['Cached input', count(row.cachedInputTokens)],
    ['Output tokens', count(row.outputTokens)],
    ['Response time', ms(row.latencyMs)],
    [
      'Input cost',
      row.cost?.inputAmount != null ? money(row.cost.inputAmount, row.cost.currency) : '—',
    ],
    [
      'Output cost',
      row.cost?.outputAmount != null ? money(row.cost.outputAmount, row.cost.currency) : '—',
    ],
    ['Total cost', row.cost ? money(row.cost.amount, row.cost.currency) : 'Not priced'],
    [
      'Cost basis',
      !row.cost
        ? '—'
        : row.cost.kind === 'measured'
          ? 'Charged by the provider'
          : 'Estimated from model prices',
    ],
    ['Request ID', <code key="id">{row.requestId}</code>],
  ];
}

/** Every request as one compact row: when, model, tokens and time. The rest opens in a details dialog. */
function Requests({ rows }: { rows: UsageRequest[] }) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [open, setOpen] = useState<UsageRequest | null>(null);
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  if (!rows.length) return <p className="axn-empty">No requests match.</p>;
  return (
    <section className="axn-panel" aria-label="Request log">
      <header>
        <h2>Requests</h2>
        <Pager
          total={rows.length}
          page={current}
          size={size}
          onPage={setPage}
          onSize={setSize}
          newer="Newer requests"
          older="Older requests"
        />
      </header>
      <div className="table-scroll">
        <table className="axn-table axn-table-compact">
          <caption className="sr-only">Requests</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Model</th>
              <th scope="col" className="num">
                Tokens
              </th>
              <th scope="col" className="num">
                Response
              </th>
              <th scope="col" className="num">
                Cost
              </th>
              <th scope="col" className="axn-col-more">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * size, current * size + size).map((row) => (
              <tr key={row.requestId} data-status={row.status}>
                <td className="nowrap">
                  {when(row.occurredAt)}
                  {row.status !== 'completed' && <span className="axn-flag">{resultOf(row)}</span>}
                </td>
                <td>
                  <span className="axn-name">
                    {kindOf(row) === 'Search' ? 'Search' : modelName(row)}
                  </span>
                </td>
                <td className="num">{count(requestTokens(row))}</td>
                <td className="num">{ms(row.latencyMs)}</td>
                <td className="num">
                  {row.cost ? money(row.cost.amount, row.cost.currency) : '—'}
                </td>
                <td className="axn-col-more">
                  <DetailsButton
                    name={'the request at ' + when(row.occurredAt)}
                    onOpen={() => setOpen(row)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Presence>
        {open && (
          <Details
            key={open.requestId}
            title="Request details"
            items={requestDetails(open)}
            onClose={() => setOpen(null)}
          />
        )}
      </Presence>
    </section>
  );
}

function groupDetails(
  group: Group,
  unit: 'model' | 'person',
  all: number,
): Array<[string, ReactNode]> {
  return [
    [unit === 'model' ? 'Model' : 'Person', group.name],
    ['Share of tokens', all ? percent(group.tokens.total, all) : '—'],
    ['Tokens', count(group.tokens.total || null)],
    [
      'Input / output',
      group.tokens.input.toLocaleString() + ' / ' + group.tokens.output.toLocaleString(),
    ],
    ['Requests', group.rows.length.toLocaleString()],
    ['AI answers', group.ai.toLocaleString()],
    ['Success rate', percent(group.rows.length - group.failed, group.rows.length)],
    ['Typical response', ms(group.typical)],
    ['Slowest 5%', ms(group.slow)],
    [
      'Tokens per answer',
      group.tokens.measured
        ? Math.round(group.tokens.total / group.tokens.measured).toLocaleString()
        : '—',
    ],
    ['Input cost', costParts(group.spend)[0]!],
    ['Output cost', costParts(group.spend)[1]!],
    ['Total cost', group.spend.priced ? spendText(group.spend) : 'Not priced'],
    [
      'Last used',
      new Date(group.last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
    ],
  ];
}

/** Models or people as one compact table, most tokens first; the full figures open in a details dialog. */
function Groups({
  groups,
  unit,
  empty,
}: {
  groups: Group[];
  unit: 'model' | 'person';
  empty: string;
}) {
  const [open, setOpen] = useState<Group | null>(null);
  if (!groups.length) return <p className="axn-empty">{empty}</p>;
  const all = groups.reduce((sum, group) => sum + group.tokens.total, 0);
  return (
    <>
      <div className="table-scroll">
        <table className="axn-table axn-table-compact">
          <caption className="sr-only">{unit === 'model' ? 'Models' : 'People'}</caption>
          <thead>
            <tr>
              <th scope="col">{unit === 'model' ? 'Model' : 'Person'}</th>
              <th scope="col" className="num">
                Tokens
              </th>
              <th scope="col" className="num">
                Share
              </th>
              <th scope="col" className="num">
                Requests
              </th>
              <th scope="col" className="num">
                {unit === 'model' ? 'Success' : 'Typical'}
              </th>
              <th scope="col" className="num">
                Cost
              </th>
              <th scope="col" className="axn-col-more">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.id}>
                <th scope="row">
                  <span className="axn-name" title={group.name}>
                    {group.name}
                  </span>
                </th>
                <td className="num strong">{count(group.tokens.total || null)}</td>
                <td className="num">{all ? percent(group.tokens.total, all) : '—'}</td>
                <td className="num">{group.rows.length.toLocaleString()}</td>
                <td className="num">
                  {unit === 'model'
                    ? percent(group.rows.length - group.failed, group.rows.length)
                    : ms(group.typical)}
                </td>
                <td className="num">{spendText(group.spend)}</td>
                <td className="axn-col-more">
                  <DetailsButton name={group.name} onOpen={() => setOpen(group)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Presence>
        {open && (
          <Details
            key={open.id}
            title={open.name}
            items={groupDetails(open, unit, all)}
            onClose={() => setOpen(null)}
          />
        )}
      </Presence>
    </>
  );
}

type Sort = 'newest' | 'oldest' | 'tokens' | 'slowest' | 'fastest';
const sorters: Record<Sort, (a: UsageRequest, b: UsageRequest) => number> = {
  newest: (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
  oldest: (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt),
  tokens: (a, b) => (requestTokens(b) ?? 0) - (requestTokens(a) ?? 0),
  slowest: (a, b) => (b.latencyMs ?? -1) - (a.latencyMs ?? -1),
  fastest: (a, b) => (a.latencyMs ?? Infinity) - (b.latencyMs ?? Infinity),
};

/** Everything a request is shown with, so a search matches what is on screen or in its details. */
function searchable(row: UsageRequest) {
  const at = new Date(row.occurredAt);
  const total = requestTokens(row);
  return [
    when(row.occurredAt),
    at.toLocaleDateString(),
    at.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }),
    kindOf(row),
    modelName(row),
    row.modelId ?? '',
    row.userName ?? '',
    resultOf(row),
    row.status,
    total === null ? '' : total + ' ' + total.toLocaleString(),
    row.inputTokens === null ? '' : row.inputTokens.toLocaleString(),
    row.outputTokens === null ? '' : row.outputTokens.toLocaleString(),
    ms(row.latencyMs),
  ]
    .join(' ')
    .toLowerCase();
}

/** Round token sizes below the largest recorded request, at most four, for the minimum-tokens menu. */
const STOPS = [500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000];
function tokenStops(rows: readonly UsageRequest[]) {
  const largest = Math.max(0, ...rows.map((row) => requestTokens(row) ?? 0));
  const usable = STOPS.filter((stop) => stop < largest);
  return usable.length <= 4
    ? usable
    : usable
        .filter(
          (_, index) => index % Math.ceil(usable.length / 4) === 0 || index === usable.length - 1,
        )
        .slice(-4);
}
const CUSTOM = 'custom';

/** Overview, Requests, Models and People over one report, with one period bar and one set of filters. */
export function AnalyticsDashboard({ report, tab }: { report: UsageReport; tab: DashboardTab }) {
  const [range, setRange] = useState<Range>('7');
  const [query, setQuery] = useState('');
  const [model, setModel] = useState('');
  const [status, setStatus] = useState('');
  const [size, setSize] = useState('');
  const [custom, setCustom] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const customField = useRef<HTMLInputElement>(null);
  // The menu returns focus to itself when it closes, so the custom field takes it on the next frame.
  useEffect(() => {
    if (size !== CUSTOM) return undefined;
    const frame = requestAnimationFrame(() => customField.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [size]);
  const detail = report.requests !== undefined;
  const tokenFilter = tab === 'overview' || tab === 'activity';
  const minimum = !tokenFilter
    ? 0
    : size === CUSTOM
      ? Math.max(0, Math.floor(Number(custom) || 0))
      : Number(size) || 0;
  const period = useMemo(() => filterRecords(report, range, ''), [report, range]);
  const records = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return period
      .filter(
        (row) =>
          (!model || (row.modelId ?? 'none') === model) &&
          (!status || row.status === status) &&
          (!minimum || (requestTokens(row) ?? 0) >= minimum) &&
          words.every((word) => searchable(row).includes(word)),
      )
      .sort(sorters[sort]);
  }, [period, query, model, status, minimum, sort]);
  const anchor = report.generatedAt ? Date.parse(report.generatedAt) : Date.now();
  const first = records.reduce((least, row) => Math.min(least, Date.parse(row.occurredAt)), anchor);
  const span =
    range === 'all' ? Math.max(86_400_000 * 7, anchor - first) : Number(range) * 86_400_000;
  const models = useMemo(
    () =>
      groupBy(
        records,
        (row) => (isSearch(row) && !row.modelId ? null : (row.modelId ?? 'none')),
        modelName,
      ),
    [records],
  );
  const people = useMemo(
    () =>
      groupBy(
        records,
        (row) => row.userId ?? row.userName ?? null,
        (row) => row.userName ?? 'Unknown person',
      ),
    [records],
  );
  const modelOptions = useMemo(
    () =>
      groupBy(
        period,
        (row) => (isSearch(row) && !row.modelId ? null : (row.modelId ?? 'none')),
        modelName,
      ),
    [period],
  );
  const stops = useMemo(() => tokenStops(period), [period]);
  const tokens = useMemo(() => tokensOf(records), [records]);
  const filtered = Boolean(query.trim() || model || status || minimum);
  const clear = () => {
    setQuery('');
    setModel('');
    setStatus('');
    setSize('');
    setCustom('');
  };
  return (
    <div className="ax axn-root">
      <div className="axn-controls">
        <div className="ax-range" role="group" aria-label="Analytics period">
          {rangeOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={range === option.id}
              disabled={!detail}
              onClick={() => setRange(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <ExportMenu
          title={'Analytics ' + periodWords[range]}
          filename="analytics"
          text={() =>
            `Analytics\nPeriod: ${periodWords[range]}\nRequests: ${records.length}\nTokens (measured): ${tokens.total}\nAnswers without a token report: ${tokens.unmeasured}`
          }
          csv={() => (detail ? usageRequestsToCsv(records) : usageToCsv(report))}
          json={() => ({
            dataset: 'live',
            period: range,
            truncated: report.truncated ?? false,
            generatedAt: report.generatedAt,
            tokens,
            requests: records,
          })}
        />
      </div>
      {detail && (
        <div
          className="axn-filters"
          role="search"
          aria-label="Filter analytics"
          data-columns={tab === 'activity' ? 5 : tokenFilter ? 4 : 3}
        >
          <SearchField
            label="Search by date, model, person, tokens or time"
            value={query}
            onChange={setQuery}
          />
          <Select
            compact
            label="Model"
            value={model}
            options={[
              { value: '', label: 'All models' },
              ...modelOptions.map((group) => ({ value: group.id, label: group.name })),
            ]}
            onChange={setModel}
          />
          <Select
            compact
            label="Result"
            value={status}
            options={[
              { value: '', label: 'All results' },
              { value: 'completed', label: 'Completed' },
              { value: 'failed', label: 'Failed' },
              { value: 'cancelled', label: 'Stopped' },
            ]}
            onChange={setStatus}
          />
          {tokenFilter && (
            <Select
              compact
              label="Minimum tokens"
              value={size}
              onChange={setSize}
              options={[
                { value: '', label: 'Any token count' },
                ...stops.map((stop) => ({
                  value: String(stop),
                  label: stop.toLocaleString() + '+ tokens',
                })),
                { value: CUSTOM, label: 'Custom…' },
              ]}
            />
          )}
          {tab === 'activity' && (
            <Select
              compact
              label="Sort"
              value={sort}
              options={[
                { value: 'newest', label: 'Newest first' },
                { value: 'oldest', label: 'Oldest first' },
                { value: 'tokens', label: 'Most tokens' },
                { value: 'slowest', label: 'Slowest' },
                { value: 'fastest', label: 'Fastest' },
              ]}
              onChange={(value) => {
                if (value in sorters) setSort(value as Sort);
              }}
            />
          )}
        </div>
      )}
      {detail && (filtered || (tokenFilter && size === CUSTOM)) && (
        <div className="axn-filter-line">
          {tokenFilter && size === CUSTOM && (
            <label className="axn-custom">
              At least
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                value={custom}
                placeholder="0"
                ref={customField}
                aria-label="Minimum tokens per request"
                onChange={(event) => setCustom(event.target.value)}
              />
              tokens
            </label>
          )}
          <span className="axn-filter-count" role="status">
            {records.length.toLocaleString()} of {period.length.toLocaleString()} requests
          </span>
          {filtered && (
            <button type="button" className="axn-clear" onClick={clear}>
              Clear filters
            </button>
          )}
        </div>
      )}
      {report.truncated && (
        <p className="axn-note">Loaded snapshot only; older history is not included.</p>
      )}
      {!detail ? (
        <p className="axn-note">
          Detailed receipts are not connected. Service counts:{' '}
          {report.rows.map((row) => `${row.operation}: ${row.count}`).join(' · ') || 'none'}.
        </p>
      ) : tab === 'overview' ? (
        <Overview rows={records} anchor={anchor} span={span} range={range} />
      ) : tab === 'activity' ? (
        <Requests rows={records} />
      ) : tab === 'performance' ? (
        <section className="axn-panel" aria-label="Model ranking">
          <header>
            <h2>Models</h2>
            <span>Most tokens first</span>
          </header>
          <Groups groups={models} unit="model" empty="No model requests match." />
        </section>
      ) : (
        <section className="axn-panel" aria-label="People ranking">
          <header>
            <h2>People</h2>
            <span>Most tokens first</span>
          </header>
          <Groups groups={people} unit="person" empty="No requests from people match." />
        </section>
      )}
    </div>
  );
}
