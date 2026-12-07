import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import type { MaintenanceStatus } from '../../services/maintenanceService';
import { useServices } from '../../services/ServicesProvider';

const jobNames: Record<string, string> = {
  reindex: 'Re-index',
  duplicates: 'Duplicate clean-up',
};

/** "Off" for "-", otherwise the operator's cron expression as written. */
function cronLabel(cron: string): string {
  return cron === '-' || !cron.trim() ? 'Off' : cron;
}

function lastRun(status: MaintenanceStatus | undefined, job: string): string {
  const run = status?.runs.find((item) => item.job === job);
  if (!run) return 'Never run';
  if (run.running) return 'Running now';
  const when = run.finishedAt ? new Date(run.finishedAt).toLocaleString() : '';
  return [when, run.result].filter(Boolean).join(': ');
}

/**
 * The scheduled upkeep the operator set on the server (KB_REINDEX_CRON, KB_DUPLICATES_CRON, KB_DUPLICATES_MODE) with each
 * job's last run, and, while the library is empty, a button that adds the bundled sample documents.
 */
export function SchedulePanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { maintenance } = useServices();
  const client = useQueryClient();
  const status = useQuery<MaintenanceStatus, ServiceError>({
    queryKey: ['maintenance-status'],
    enabled: Boolean(maintenance),
    queryFn: ({ signal }) => maintenance!.status(signal),
  });
  const offer = useQuery({
    queryKey: ['sample-offer'],
    enabled: Boolean(maintenance),
    queryFn: ({ signal }) => maintenance!.sampleOffer(signal),
  });
  const samples = useMutation<number, ServiceError, void>({
    mutationFn: () => maintenance!.loadSamples(),
    onSuccess: async (loaded) => {
      onNotice('Added ' + loaded + ' sample documents. They are being indexed now.');
      await client.invalidateQueries({ queryKey: ['sample-offer'] });
      await client.invalidateQueries({ queryKey: ['access-reindex'] });
    },
  });
  if (!maintenance) return null;
  const data = status.data;
  return (
    <section className="maint" aria-labelledby="maint-schedule">
      <header className="maint-head">
        <h2 id="maint-schedule">Schedule</h2>
        {offer.data?.libraryEmpty && offer.data.documents > 0 && (
          <Button busy={samples.isPending} onClick={() => samples.mutate()}>
            Add {offer.data.documents} sample documents
          </Button>
        )}
      </header>
      {status.error && <ServiceFailure error={status.error} />}
      {data && (
        <dl className="maint-schedule">
          <dt>{jobNames.reindex}</dt>
          <dd>
            {cronLabel(data.reindexCron)} · {lastRun(data, 'reindex')}
          </dd>
          <dt>{jobNames.duplicates}</dt>
          <dd>
            {cronLabel(data.duplicatesCron)} ·{' '}
            {data.duplicatesMode === 'trash-exact'
              ? 'keeps the oldest copy, moves the rest to Trash'
              : 'report only'}{' '}
            · {lastRun(data, 'duplicates')}
          </dd>
        </dl>
      )}
      <p className="muted">
        Set on the server with KB_REINDEX_CRON, KB_DUPLICATES_CRON and KB_DUPLICATES_MODE. With
        several servers, each job still runs once per schedule.
      </p>
      {samples.error && <ServiceFailure error={samples.error} />}
    </section>
  );
}
