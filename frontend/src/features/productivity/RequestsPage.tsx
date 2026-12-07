import { Add20Regular, Delete20Regular } from '../../components/ui/appIcons';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { KnowledgeRequest, RequestUpdate, WorkspacePerson } from '../../domain/productivity';
import { useProductivity } from './hooks';
import { SourceReference } from './SourceReference';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import { ActionConfirmDialog } from '../../components/ui/ActionConfirmDialog';
function RequestCard({
  request,
  people,
  editable,
  busy,
  update,
  onDelete,
}: {
  request: KnowledgeRequest;
  people: WorkspacePerson[];
  editable: boolean;
  busy: boolean;
  update: (input: RequestUpdate) => void;
  onDelete?: (() => void) | undefined;
}) {
  const [status, setStatus] = useState(request.status);
  const [sourceId, setSourceId] = useState(request.resolutionSourceId ?? '');
  useEffect(() => {
    setStatus(request.status);
    setSourceId(request.resolutionSourceId ?? '');
  }, [request.status, request.resolutionSourceId]);
  return (
    <article className="productivity-card page-stack">
      <div className="request-card-head">
        <h2>{request.question}</h2>
        {onDelete && (
          <Button
            iconOnly
            variant="ghost"
            className="destructive-action"
            title="Delete request"
            aria-label={'Delete request: ' + request.question}
            disabled={busy}
            onClick={onDelete}
          >
            <Delete20Regular aria-hidden="true" />
          </Button>
        )}
      </div>
      {request.context && <p>{request.context}</p>}
      <p className="source-meta">
        Assigned to{' '}
        {people.find((person) => person.id === request.assigneeId)?.name ?? request.assigneeId} ·
        Requested by{' '}
        {people.find((person) => person.id === request.createdBy)?.name ?? request.createdBy} ·{' '}
        {new Date(request.createdAt).toLocaleDateString()}
      </p>
      <strong>
        {request.status === 'in-progress'
          ? 'In progress'
          : request.status === 'resolved'
            ? 'Resolved'
            : 'Open'}
      </strong>
      {request.resolutionSourceId && <SourceReference id={request.resolutionSourceId} />}
      {editable && (
        <form
          className="request-update"
          onSubmit={(event) => {
            event.preventDefault();
            update({ id: request.id, status, resolutionSourceId: sourceId.trim() || null });
          }}
        >
          <Select
            label="Request status"
            value={status}
            onChange={(value) => {
              if (value === 'open' || value === 'in-progress' || value === 'resolved')
                setStatus(value);
            }}
            disabled={busy}
            options={[
              { value: 'open', label: 'Open' },
              { value: 'in-progress', label: 'In progress' },
              { value: 'resolved', label: 'Resolved' },
            ]}
          />
          <label className="form-field">
            Resolution source identifier{status === 'resolved' ? ' (required)' : ' (optional)'}
            <input
              required={status === 'resolved'}
              value={sourceId}
              onChange={(event) => setSourceId(event.target.value)}
              disabled={busy}
            />
          </label>
          <Button type="submit" disabled={busy}>
            Update request
          </Button>
        </form>
      )}
    </article>
  );
}
export function RequestsPage() {
  const data = useProductivity(['requests']);
  const location = useLocation();
  const state: unknown = location.state;
  const incoming =
    state && typeof state === 'object' && 'question' in state && typeof state.question === 'string'
      ? state.question.slice(0, 2000)
      : '';
  const [editing, setEditing] = useState(Boolean(incoming));
  const [question, setQuestion] = useState(incoming);
  const [context, setContext] = useState('');
  const [assignee, setAssignee] = useState('');
  const [deleting, setDeleting] = useState<KnowledgeRequest | null>(null);
  const [filter, setFilter] = useState('active');
  const [limit, setLimit] = useState(20);
  const [search, setSearch] = useState('');
  if (!data.service)
    return <p className="empty-state">Knowledge request services are not configured.</p>;
  const service = data.service;
  const visible = data.requests.data?.filter(
    (entry) =>
      matchesSearch(entry.question + ' ' + (entry.context ?? ''), search) &&
      (filter === 'all' || filter === 'mine'
        ? filter === 'all' || entry.assigneeId === data.user?.id
        : entry.status !== 'resolved'),
  );
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Knowledge coverage"
        title="Knowledge requests"
        description="Ask a teammate for missing knowledge, then close the request with a source."
        action={
          <Button
            onClick={() => {
              data.change.reset();
              setQuestion('');
              setContext('');
              setAssignee('');
              setEditing(true);
            }}
          >
            <Add20Regular aria-hidden="true" />
            New request
          </Button>
        }
      />
      <div className="inline-form request-filters">
        <SearchField
          label="Find a request"
          value={search}
          onChange={(value) => {
            setSearch(value);
            setLimit(20);
          }}
        />
        <Select
          label="Request filter"
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setLimit(20);
          }}
          options={[
            { value: 'active', label: 'Open / in progress' },
            { value: 'mine', label: 'Assigned to me' },
            { value: 'all', label: 'All visible requests' },
          ]}
        />
      </div>
      {data.change.error && <ServiceFailure error={data.change.error} />}
      {data.requests.isPending ? (
        <LoadingState label="Loading knowledge requests…" />
      ) : data.requests.error ? (
        <ServiceFailure
          error={data.requests.error}
          onRetry={() => {
            void data.requests.refetch();
          }}
        />
      ) : (
        <div className="productivity-cards">
          {visible?.slice(0, limit).map((entry) => (
            <RequestCard
              key={entry.id}
              request={entry}
              people={data.people.data ?? []}
              editable={data.user?.role === 'ADMIN' || entry.assigneeId === data.user?.id}
              busy={data.change.isPending}
              update={(input) => data.change.mutate(() => service.updateRequest(input))}
              onDelete={
                data.user?.role === 'ADMIN' && service.deleteRequest
                  ? () => {
                      data.change.reset();
                      setDeleting(entry);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {visible && visible.length > limit && (
        <Button variant="secondary" onClick={() => setLimit((value) => value + 20)}>
          Show more requests
        </Button>
      )}
      {!data.requests.isPending &&
        !data.requests.error &&
        !visible?.length &&
        (data.requests.data?.length ?? 0) > 0 && (
          <p className="muted">No requests match this view.</p>
        )}
      <Dialog
        className="request-dialog"
        open={editing}
        title="Request missing knowledge"
        description="Choose a teammate to find the missing information."
        busy={data.change.isPending}
        onClose={() => {
          if (!data.change.isPending) setEditing(false);
        }}
      >
        <form
          className="request-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (data.change.isPending) return;
            data.change.mutate(async () => {
              await service.createRequest({ question, context, assigneeId: assignee });
              setEditing(false);
            });
          }}
        >
          <label className="form-field">
            Question
            <textarea
              rows={3}
              disabled={data.change.isPending}
              required
              maxLength={2000}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
          </label>
          <label className="form-field">
            Context (optional)
            <textarea
              rows={2}
              disabled={data.change.isPending}
              maxLength={1000}
              value={context}
              onChange={(event) => setContext(event.target.value)}
            />
          </label>
          <div className="form-field">
            <span>Owner</span>
            <Select
              label="Assign to"
              value={assignee}
              onChange={setAssignee}
              disabled={data.people.isPending || data.change.isPending}
              options={[
                { value: '', label: 'Choose an owner' },
                ...(data.people.data ?? []).map((person) => ({
                  value: person.id,
                  label: person.name,
                })),
              ]}
            />
          </div>
          {data.people.error && (
            <ServiceFailure
              error={data.people.error}
              onRetry={() => {
                void data.people.refetch();
              }}
            />
          )}
          {data.change.error && <ServiceFailure error={data.change.error} />}
          <div className="dialog-actions">
            <Button
              variant="secondary"
              disabled={data.change.isPending}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            <Button type="submit" busy={data.change.isPending} disabled={!assignee}>
              Create request
            </Button>
          </div>
        </form>
      </Dialog>
      <ActionConfirmDialog
        open={deleting !== null}
        title="Delete request?"
        description="It is removed for everyone and cannot be restored."
        subject={deleting?.question ?? ''}
        confirmLabel="Delete request"
        busy={data.change.isPending}
        error={data.change.error && <ServiceFailure error={data.change.error} />}
        onClose={() => {
          if (!data.change.isPending) setDeleting(null);
        }}
        onConfirm={() => {
          const id = deleting?.id;
          if (id)
            data.change.mutate(async () => {
              await service.deleteRequest?.(id);
              setDeleting(null);
            });
        }}
      />
    </div>
  );
}
