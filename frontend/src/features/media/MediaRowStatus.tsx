import { useQuery } from '@tanstack/react-query';
import type { MediaStatus } from '../../domain/media';
import { formatDuration, mediaErrorMessages, mediaPhaseLabels } from '../../domain/media';
import { useServices } from '../../services/ServicesProvider';

const running = (statuses: Record<string, MediaStatus> | undefined) =>
  Object.values(statuses ?? {}).some((status) =>
    ['queued', 'extracting', 'transcribing'].includes(status.phase),
  );

/** Phase, progress and length of one recording in the Knowledge list. All rows share one request, polled while any is busy. */
export function MediaRowStatus({ id }: { id: string }) {
  const { connectors } = useServices();
  const statuses = useQuery({
    queryKey: ['media-statuses'],
    enabled: Boolean(connectors),
    queryFn: ({ signal }) => connectors!.mediaStatuses(signal),
    refetchInterval: (query) => (running(query.state.data) ? 5000 : false),
  });
  const status = statuses.data?.[id];
  if (!status) return null;
  const detail =
    status.phase === 'transcribing'
      ? `${status.progress}%`
      : status.errorCode
        ? (mediaErrorMessages[status.errorCode] ?? status.errorCode)
        : formatDuration(status.durationSeconds);
  return (
    <p className="source-meta" title={detail}>
      {mediaPhaseLabels[status.phase]}
      {detail ? ' · ' + detail : ''}
    </p>
  );
}
