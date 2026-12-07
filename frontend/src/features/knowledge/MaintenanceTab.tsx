import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ServiceError } from '../../services/errors';
import type { ReindexProgress } from '../../services/accessService';
import { Button, Dialog, Tabs } from '../../components/primitives';
import { ArrowSync20Regular, History20Regular } from '../../components/ui/appIcons';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { CacheCard } from '../access/CacheCard';
import { useAccessData } from '../access/useAccessData';
import { RetrievalPanel } from './RetrievalPanel';
import { SchedulePanel } from './SchedulePanel';

type Section = 'index' | 'answers';
const sections: ReadonlyArray<{ id: Section; label: string; icon: ReactNode }> = [
  { id: 'index', label: 'Search index', icon: <ArrowSync20Regular aria-hidden="true" /> },
  { id: 'answers', label: 'Saved answers', icon: <History20Regular aria-hidden="true" /> },
];

/**
 * Housekeeping for the knowledge base, in two sub-tabs: rebuilding the search index with its quality settings, and the
 * saved-answer cache, whose search and page arrows sit at the top of its list. System health only reports.
 */
export function MaintenanceTab({ onNotice }: { onNotice: (message: string) => void }) {
  const { access, me } = useAccessData();
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [section, setSection] = useState<Section>('index');
  const progress = useQuery<ReindexProgress, ServiceError>({
    queryKey: ['access-reindex', me?.id],
    enabled: Boolean(access),
    queryFn: ({ signal }) =>
      access ? access.reindexProgress(signal) : Promise.reject(new ServiceError('unavailable')),
    refetchInterval: (query) => (query.state.data?.running ? 3_000 : false),
  });
  const start = useMutation<number, ServiceError, void>({
    mutationFn: () =>
      access ? access.startReindex() : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (queued) => {
      setConfirming(false);
      onNotice(
        'Re-indexing ' + queued + ' document' + (queued === 1 ? '' : 's') + ' in the background.',
      );
      await client.invalidateQueries({ queryKey: ['access-reindex'] });
      await client.invalidateQueries({ queryKey: ['access-health'] });
    },
  });
  if (!access)
    return <p className="muted">Index tools need the full server. They are off in this demo.</p>;
  const run = progress.data;
  const status = run?.running
    ? `Re-indexing ${run.completed} of ${run.total}${run.failed ? `, ${run.failed} failed` : ''}…`
    : run
      ? `${run.completed} of ${run.total} documents indexed${run.failed ? `, ${run.failed} failed (retry them in Knowledge)` : ''}.`
      : '';
  return (
    <div className="maint-page">
      <Tabs
        label="Index and search sections"
        tabs={sections}
        value={section}
        onChange={setSection}
      />
      {section === 'index' ? (
        <>
          <section className="maint" aria-labelledby="health-index">
            <header className="maint-head">
              <h2 id="health-index">Rebuild the search index</h2>
              <Button disabled={run?.running === true} onClick={() => setConfirming(true)}>
                Re-index all documents
              </Button>
            </header>
            {status && (
              <p role="status" className="maint-status">
                {status}
              </p>
            )}
            {start.error && <ServiceFailure error={start.error} />}
          </section>
          <SchedulePanel onNotice={onNotice} />
          <RetrievalPanel onNotice={onNotice} />
        </>
      ) : (
        <CacheCard onNotice={onNotice} />
      )}
      <Dialog
        open={confirming}
        title="Re-index all documents?"
        description="Re-indexes every document. Takes a few minutes."
        onClose={() => setConfirming(false)}
        busy={start.isPending}
      >
        <div className="dialog-actions">
          <Button
            variant="secondary"
            onClick={() => setConfirming(false)}
            disabled={start.isPending}
          >
            Cancel
          </Button>
          <Button busy={start.isPending} onClick={() => start.mutate()}>
            Start re-index
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
