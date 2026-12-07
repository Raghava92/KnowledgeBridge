import { Presence } from '../../motion/Presence';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { alikeLabel } from '../../domain/duplicates';
import type {
  DuplicateCluster,
  DuplicateCompare,
  DuplicateItem,
  DuplicatePair,
  Duplicates,
} from '../../domain/duplicates';
import { diffLines } from '../../domain/textDiff';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import { TabGuide } from '../../components/ui/TabGuide';
import { Surface } from '../../components/ui/Surface';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useRefreshKnowledge } from './queries';
import { knowledgeGuides } from './knowledgeGuides';

type Operation =
  | { kind: 'keep'; hash: string; keepId: string }
  | { kind: 'ignore'; hash: string }
  | { kind: 'keepPair'; keepId: string; otherId: string }
  | { kind: 'ignorePair'; first: string; second: string };
type Asking =
  | { keepId: string; otherId: string; title: string }
  | { hash: string; keepId: string; title: string };

/**
 * The Duplicates tab of Company knowledge: documents whose text is the same or nearly the same. Nothing is removed on its
 * own: keep one (the rest go to Trash) or leave them alone.
 */
export function DuplicatesPanel() {
  const { duplicates } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const refresh = useRefreshKnowledge();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [comparing, setComparing] = useState<DuplicatePair | null>(null);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');
  const key = ['duplicates', user?.id];
  const query = useQuery<Duplicates, ServiceError>({
    queryKey: key,
    enabled: Boolean(duplicates),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      duplicates ? duplicates.list(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const change = useMutation<number, ServiceError, Operation>({
    mutationFn: async (operation) => {
      if (!duplicates) throw new ServiceError('unavailable');
      switch (operation.kind) {
        case 'ignore':
          await duplicates.ignore(operation.hash);
          return 0;
        case 'keep':
          return duplicates.keep(operation.hash, operation.keepId);
        case 'keepPair':
          await duplicates.keepPair(operation.keepId, operation.otherId);
          return 1;
        case 'ignorePair':
          await duplicates.ignorePair(operation.first, operation.second);
          return 0;
      }
    },
    onSuccess: async (moved, operation) => {
      setAsking(null);
      const ignored = operation.kind === 'ignore' || operation.kind === 'ignorePair';
      setNotice(
        ignored
          ? 'Marked as not duplicates.'
          : moved === 1
            ? '1 copy moved to Trash.'
            : `${moved} copies moved to Trash.`,
      );
      await client.invalidateQueries({ queryKey: key });
      if (!ignored) await refresh('mutation');
    },
  });
  const empty = query.data && query.data.clusters.length === 0 && query.data.similar.length === 0;
  // The search keeps a group or a pair when any of its documents matches by title, group, type or owner.
  const term = filter.trim();
  const matching = (item: DuplicateItem) =>
    matchesSearch([item.title, describe(item)].join(' '), term);
  const clusters = (query.data?.clusters ?? []).filter(
    (cluster) => !term || cluster.items.some(matching),
  );
  const similar = (query.data?.similar ?? []).filter(
    (pair) => !term || matching(pair.first) || matching(pair.second),
  );

  return (
    <div className="page-stack">
      <TabGuide guide={knowledgeGuides.duplicates} />
      {!duplicates ? (
        <ServiceFailure
          error={new ServiceError('unavailable', 'Duplicates needs a connected backend.')}
        />
      ) : query.isPending ? (
        <LoadingState label="Looking for duplicates…" />
      ) : query.error ? (
        <ServiceFailure
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          {!empty && (
            <div className="knowledge-filters page-search">
              <SearchField
                label="Search duplicates"
                placeholder="Search by title, group, type or owner"
                value={filter}
                onChange={setFilter}
              />
            </div>
          )}
          {notice && (
            <p role="status" className="sec-status">
              {notice}
            </p>
          )}
          {change.error && <ServiceFailure error={change.error} />}
          {empty && (
            <Surface className="management-panel">
              <p className="muted">No duplicates found.</p>
            </Surface>
          )}
          {term && !clusters.length && !similar.length && (
            <p className="muted">No duplicates match.</p>
          )}
          {clusters.map((cluster) => (
            <ClusterPanel
              key={cluster.hash}
              cluster={cluster}
              busy={change.isPending}
              asking={asking && 'hash' in asking && asking.hash === cluster.hash ? asking : null}
              onAsk={(keepId, title) => {
                setNotice('');
                setAsking({ hash: cluster.hash, keepId, title });
              }}
              onCancel={() => setAsking(null)}
              onKeep={() =>
                asking &&
                'hash' in asking &&
                change.mutate({ kind: 'keep', hash: asking.hash, keepId: asking.keepId })
              }
              onIgnore={() => {
                setNotice('');
                change.mutate({ kind: 'ignore', hash: cluster.hash });
              }}
            />
          ))}
          {similar.length > 0 && (
            <Surface className="management-panel" aria-labelledby="similar-heading">
              <h2 id="similar-heading">Near duplicates</h2>
              {similar.map((pair) => (
                <PairRow
                  key={pair.first.id + pair.second.id}
                  pair={pair}
                  busy={change.isPending}
                  asking={
                    asking &&
                    'otherId' in asking &&
                    [pair.first.id, pair.second.id].includes(asking.keepId) &&
                    [pair.first.id, pair.second.id].includes(asking.otherId)
                      ? asking
                      : null
                  }
                  onCompare={() => setComparing(pair)}
                  onAsk={(keep, other) => {
                    setNotice('');
                    setAsking({ keepId: keep.id, otherId: other.id, title: keep.title });
                  }}
                  onCancel={() => setAsking(null)}
                  onKeep={() =>
                    asking &&
                    'otherId' in asking &&
                    change.mutate({
                      kind: 'keepPair',
                      keepId: asking.keepId,
                      otherId: asking.otherId,
                    })
                  }
                  onIgnore={() => {
                    setNotice('');
                    change.mutate({
                      kind: 'ignorePair',
                      first: pair.first.id,
                      second: pair.second.id,
                    });
                  }}
                />
              ))}
            </Surface>
          )}
        </>
      )}
      <Presence>
        {comparing && (
          <CompareDialog key="compare" pair={comparing} onClose={() => setComparing(null)} />
        )}
      </Presence>
    </div>
  );
}

function describe(item: DuplicateItem): string {
  return [item.groupId, item.type, item.owner, new Date(item.createdAt).toLocaleDateString()]
    .filter(Boolean)
    .join(' · ');
}

function ClusterPanel({
  cluster,
  busy,
  asking,
  onAsk,
  onCancel,
  onKeep,
  onIgnore,
}: {
  cluster: DuplicateCluster;
  busy: boolean;
  asking: { keepId: string; title: string } | null;
  onAsk: (keepId: string, title: string) => void;
  onCancel: () => void;
  onKeep: () => void;
  onIgnore: () => void;
}) {
  const heading = `duplicate-${cluster.hash.slice(0, 8)}`;
  return (
    <Surface className="management-panel" aria-labelledby={heading}>
      <div className="sec-card-head">
        <h2 id={heading}>{cluster.items.length} documents with the same text</h2>
        <Button variant="ghost" disabled={busy} onClick={onIgnore}>
          Not duplicates
        </Button>
      </div>
      {cluster.items.map((item) => (
        <div className="sec-row" key={item.id}>
          <div className="sec-text">
            <strong>
              <Link to={`/sources/${item.id}`}>{item.title}</Link>
            </strong>
            <small>{describe(item)}</small>
          </div>
          <div className="sec-control">
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={`Keep ${item.title} and move the others to Trash`}
              onClick={() => onAsk(item.id, item.title)}
            >
              Keep this one
            </Button>
          </div>
        </div>
      ))}
      {asking && (
        <ConfirmRow
          message={`Keep "${asking.title}" and move the other ${cluster.items.length - 1} to Trash?`}
          confirmLabel="Move to Trash"
          busy={busy}
          onConfirm={onKeep}
          onCancel={onCancel}
        />
      )}
    </Surface>
  );
}

function PairRow({
  pair,
  busy,
  asking,
  onCompare,
  onAsk,
  onCancel,
  onKeep,
  onIgnore,
}: {
  pair: DuplicatePair;
  busy: boolean;
  asking: { keepId: string; otherId: string; title: string } | null;
  onCompare: () => void;
  onAsk: (keep: DuplicateItem, other: DuplicateItem) => void;
  onCancel: () => void;
  onKeep: () => void;
  onIgnore: () => void;
}) {
  return (
    <div className="dup-pair">
      <div className="sec-card-head">
        <strong>{alikeLabel(pair.similarity)}</strong>
        <div className="page-actions">
          <Button variant="secondary" disabled={busy} onClick={onCompare}>
            Compare
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onIgnore}>
            Not duplicates
          </Button>
        </div>
      </div>
      {[pair.first, pair.second].map((item, index) => (
        <div className="sec-row" key={item.id}>
          <div className="sec-text">
            <strong>
              <Link to={`/sources/${item.id}`}>{item.title}</Link>
            </strong>
            <small>{describe(item)}</small>
          </div>
          <div className="sec-control">
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={`Keep ${item.title} and move the other to Trash`}
              onClick={() => onAsk(item, index === 0 ? pair.second : pair.first)}
            >
              Keep this one
            </Button>
          </div>
        </div>
      ))}
      {asking && (
        <ConfirmRow
          message={`Keep "${asking.title}" and move the other to Trash?`}
          confirmLabel="Move to Trash"
          busy={busy}
          onConfirm={onKeep}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}

/** The two texts line by line: lines only in the first are marked removed, lines only in the second added. */
function CompareDialog({ pair, onClose }: { pair: DuplicatePair; onClose: () => void }) {
  const { duplicates } = useServices();
  const query = useQuery<DuplicateCompare, ServiceError>({
    queryKey: ['duplicate-compare', pair.first.id, pair.second.id],
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      duplicates
        ? duplicates.compare(pair.first.id, pair.second.id, signal)
        : Promise.reject(new ServiceError('unavailable')),
  });
  const diff = useMemo(
    () => (query.data ? diffLines(query.data.first.text, query.data.second.text) : null),
    [query.data],
  );
  return (
    <Dialog
      open
      title="Compare"
      description={`${pair.first.title} (removed lines) and ${pair.second.title} (added lines). ${alikeLabel(pair.similarity)}.`}
      onClose={onClose}
    >
      {query.isPending ? (
        <LoadingState label="Loading the texts…" />
      ) : query.error ? (
        <ServiceFailure error={query.error} />
      ) : (
        diff && (
          <>
            {diff.cut && <p className="muted">Only the first lines are compared.</p>}
            <div className="dup-diff" role="region" aria-label="Differences" tabIndex={0}>
              {diff.lines.map((line, index) => (
                <div key={index} className="dup-line" data-kind={line.kind}>
                  <span className="dup-mark" aria-hidden="true">
                    {line.kind === 'removed' ? '−' : line.kind === 'added' ? '+' : ' '}
                  </span>
                  <span className="sr-only">
                    {line.kind === 'removed' ? 'Removed: ' : line.kind === 'added' ? 'Added: ' : ''}
                  </span>
                  {line.text || ' '}
                </div>
              ))}
            </div>
          </>
        )
      )}
      <div className="page-actions">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
