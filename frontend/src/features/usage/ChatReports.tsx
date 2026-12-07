import { Link } from 'react-router-dom';
import { useContext, useState } from 'react';
import { EmbeddedPageContext } from '../../components/ui/PageHeader';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import type { ModelReport } from '../../services/modelReportService';
import type { AIModel } from '../../services/modelService';
import { ServiceError } from '../../services/errors';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Dialog } from '../../components/primitives';
import { SplitBar, Pages, pageSlice } from './AnalyticsVisuals';
import { matchesSearch } from '../../domain/search';

/** Chat reports people raised about answers, with their review status; {@code compact} shows only the status bar. */
export function ChatReports({ compact = false }: { compact?: boolean }) {
  // Inside Collections the tab already names this page, so its heading is kept for screen readers only.
  const embedded = useContext(EmbeddedPageContext);
  const { modelReports, models } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const catalog = useQuery<AIModel[], ServiceError>({
    queryKey: ['models', user?.id],
    queryFn: ({ signal }) => (models ? models.list(signal) : Promise.resolve([])),
    staleTime: 60000,
  });
  const [reporterSearch, setReporterSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const reports = useQuery<ModelReport[], ServiceError>({
    queryKey: ['model-reports', user?.id],
    queryFn: ({ signal }) => (modelReports ? modelReports.list(signal) : Promise.resolve([])),
    enabled: Boolean(modelReports),
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const review = useMutation<
    ModelReport,
    ServiceError,
    {
      id: string;
      status: 'investigating' | 'confirmed' | 'resolved' | 'dismissed';
      resolution: string;
    }
  >({
    mutationFn: (value) =>
      modelReports
        ? modelReports.review(value.id, value.status, value.resolution)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['model-reports'] });
    },
    retry: false,
  });
  const rows = reports.data ?? [];
  const reportParts = ['open', 'investigating', 'confirmed', 'resolved', 'dismissed'].map(
    (value) => ({
      label: value.charAt(0).toUpperCase() + value.slice(1),
      value: rows.filter((row) => row.status === value).length,
      color: `var(--report-${value})`,
    }),
  );
  const graphic = <SplitBar title="Chat review status" parts={reportParts} />;
  if (compact)
    return (
      <article className="usage-section">
        {graphic}
        <p className="usage-note">
          Open Chat reports to review the question, response and source context.
        </p>
        {reports.error && <ServiceFailure error={reports.error} />}
        {!modelReports && <p>Chat reporting adapter not connected.</p>}
      </article>
    );
  function update(
    row: ModelReport,
    next: 'investigating' | 'confirmed' | 'resolved' | 'dismissed',
  ) {
    const resolution = drafts[row.id]?.trim() ?? '';
    if (!resolution) return;
    review.mutate({ id: row.id, status: next, resolution });
  }
  const term = reporterSearch.trim();
  const visible = rows.filter(
    (row) =>
      (status === 'all' || row.status === status) &&
      (!term || matchesSearch((row.submittedByName ?? '') + ' ' + (row.submittedBy ?? ''), term)),
  );
  const active = rows.find((row) => row.id === selected);
  return (
    <section className="usage-section chat-reports">
      <header className="chat-reports-filters">
        <h2 className={embedded ? 'sr-only' : undefined}>Chat reports</h2>
        <SearchField
          label="Find reports by user"
          value={reporterSearch}
          onChange={(value) => {
            setReporterSearch(value);
            setPage(0);
          }}
        />
        <Select
          compact
          label="Chat report status"
          value={status}
          options={['all', 'open', 'investigating', 'confirmed', 'resolved', 'dismissed'].map(
            (value) => ({
              value,
              label:
                value === 'all' ? 'All statuses' : value.charAt(0).toUpperCase() + value.slice(1),
            }),
          )}
          onChange={(value) => {
            setStatus(value);
            setPage(0);
          }}
        />
        <Pages page={page} total={visible.length} onChange={setPage} />
      </header>
      {graphic}
      <p className="usage-note">
        Open a chat to review its evidence. <Link to="/reviews">Review supporting sources</Link>{' '}
        when the knowledge itself needs updating.
      </p>
      {!modelReports && <p>Reporting requires a backend adapter.</p>}
      {reports.error && <ServiceFailure error={reports.error} />}
      {reports.isFetching && <p role="status">Updating reports…</p>}
      <div className="table-scroll">
        <table className="knowledge-table usage-table">
          <thead>
            <tr>
              <th>Chat / concern</th>
              <th>Flagged by</th>
              <th>Time</th>
              <th>Status</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {pageSlice(visible, page).map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.question?.slice(0, 100) || row.category.replaceAll('-', ' ')}
                  <small>
                    {catalog.data?.find((model) => model.id === row.modelId)?.name ??
                      row.modelId ??
                      'Resolve from trace'}
                  </small>
                </th>
                <td>{row.submittedByName ?? row.submittedBy}</td>
                <td>{new Date(row.submittedAt).toLocaleString()}</td>
                <td>
                  <span className="report-status" data-status={row.status}>
                    {row.status}
                  </span>
                </td>
                <td>
                  <Button
                    variant="secondary"
                    className="chat-review-button"
                    onClick={() => {
                      review.reset();
                      setSelected(row.id);
                    }}
                  >
                    Review
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && rows.length > 0 && (
        <p className="muted">No chat reports match this status.</p>
      )}
      <Dialog
        open={Boolean(active)}
        busy={review.isPending}
        title="Review chat report"
        description="Check the chat against its sources."
        onClose={() => {
          if (!review.isPending) setSelected(null);
        }}
        className="chat-review-dialog"
      >
        {active && (
          <div className="chat-report-body">
            <span className="report-status" data-status={active.status}>
              {active.status}
            </span>
            <dl className="report-metadata">
              <div>
                <dt>Flagged at</dt>
                <dd>{new Date(active.submittedAt).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Flagged by</dt>
                <dd>{active.submittedByName ?? active.submittedBy}</dd>
              </div>
              <div>
                <dt>Model used</dt>
                <dd>
                  {catalog.data?.find((model) => model.id === active.modelId)?.name ??
                    active.modelId ??
                    'Resolve from request trace'}
                </dd>
              </div>
              <div>
                <dt>Request / turn</dt>
                <dd>
                  {active.requestId ?? 'Not supplied'} · {active.turnId}
                </dd>
              </div>
            </dl>
            <section className="chat-review-section">
              <h3>Question</h3>
              <p className="chat-report-text">
                {active.question ?? 'Backend transcript not supplied.'}
              </p>
            </section>
            <section className="chat-review-section">
              <h3>Response</h3>
              <p className="chat-report-text">
                {active.response ?? 'Backend transcript not supplied.'}
              </p>
            </section>
            <section className="chat-review-section concern">
              <h3>Reporter’s concern</h3>
              <p className="chat-report-text">{active.comment}</p>
            </section>
            {active.resolution && (
              <p>
                Review: {active.resolution} {active.reviewedBy && '· ' + active.reviewedBy}{' '}
                {active.reviewedAt && '· ' + new Date(active.reviewedAt).toLocaleString()}
              </p>
            )}
            <section className="chat-review-section">
              <label className="form-field">
                <span className="chat-review-label">Review notes</span>
                <textarea
                  maxLength={2000}
                  value={drafts[active.id] ?? ''}
                  onChange={(event) =>
                    setDrafts((previous) => ({ ...previous, [active.id]: event.target.value }))
                  }
                />
              </label>
            </section>
            {review.error && <ServiceFailure error={review.error} />}
            <div className="page-actions">
              {(['investigating', 'confirmed', 'resolved', 'dismissed'] as const).map((next) => (
                <Button
                  key={next}
                  variant="secondary"
                  disabled={!drafts[active.id]?.trim() || review.isPending}
                  onClick={() => update(active, next)}
                >
                  {
                    {
                      investigating: 'Investigate',
                      confirmed: 'Confirm concern',
                      resolved: 'Resolve',
                      dismissed: 'Dismiss',
                    }[next]
                  }
                </Button>
              ))}
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}
