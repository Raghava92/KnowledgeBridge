import { useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpload20Regular,
  ChevronDown16Regular,
  ChevronUp16Regular,
  FolderArrowUp20Regular,
  MicSparkle20Regular,
} from '../ui/appIcons';
import type { KnowledgeListItem } from '../../domain/knowledge';
import { mediaPhaseLabels } from '../../domain/media';
import type { MediaStatus } from '../../domain/media';
import { activityTasks, subscribeActivity } from '../../services/activity';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../../features/auth/SessionProvider';
import { ProgressBar } from '../ui/ProgressBar';
import { MediaSteps, isPaused } from './MediaSteps';

const RUNNING = new Set<MediaStatus['phase']>(['queued', 'extracting', 'transcribing']);
const mb = (bytes: number) =>
  (bytes / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 });

type Row = {
  id: string;
  icon: 'upload' | 'folder' | 'media';
  label: string;
  detail: string;
  value?: number;
  max?: number;
  media?: { id: string; status: MediaStatus; ahead: number };
};

/**
 * One place, at the top of every page, for long work in progress: file and folder uploads from this tab and recordings
 * being transcribed on the server. It is empty (and takes no space) when nothing is running; it can be collapsed.
 */
export function ActivityPanel() {
  const { connectors } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(true);
  const local = useSyncExternalStore(subscribeActivity, activityTasks, activityTasks);
  const admin = user?.role === 'ADMIN';
  const media = useQuery({
    queryKey: ['media-statuses'],
    enabled: Boolean(connectors) && admin,
    queryFn: ({ signal }) => connectors!.mediaStatuses(signal),
    // Quick while something transcribes; a slow check otherwise, so a new upload's transcription shows up.
    // A paused recording stays listed (with Resume) until it is resumed.
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((status) => RUNNING.has(status.phase))
        ? 4000
        : 30_000,
  });
  const known = client.getQueryData<KnowledgeListItem[]>(['knowledge', user?.id, 'list']) ?? [];
  const titles = new Map(known.map((item) => [item.id, item.title]));
  // A queued recording waits for the ones being prepared or transcribed: the server does one at a time.
  const working = Object.values(media.data ?? {}).filter(
    (status) => status.phase === 'extracting' || status.phase === 'transcribing',
  ).length;
  const rows: Row[] = [
    ...local.map<Row>((task) =>
      task.unit === 'bytes'
        ? {
            id: task.id,
            icon: 'upload',
            label: 'Uploading ' + task.label,
            detail: task.detail ?? `${mb(task.done)} of ${mb(task.total ?? 0)} MB`,
            // Before the first byte and while the server saves, the length is unknown: a moving bar.
            ...(task.total ? { value: task.done, max: task.total } : {}),
          }
        : {
            id: task.id,
            icon: 'folder',
            label: task.label,
            detail:
              `${task.done} of ${task.total ?? '?'} files` +
              (task.failed ? ` · ${task.failed} not added` : '') +
              (task.detail ? ' · ' + task.detail : ''),
            value: task.done,
            ...(task.total ? { max: task.total } : {}),
          },
    ),
    ...Object.entries(media.data ?? {})
      .filter(([, status]) => RUNNING.has(status.phase) || isPaused(status))
      .map<Row>(([id, status]) => ({
        id: 'media-' + id,
        icon: 'media',
        label:
          (isPaused(status)
            ? 'Paused · '
            : status.phase === 'transcribing'
              ? 'Transcribing '
              : status.phase === 'extracting' && status.kind === 'video'
                ? 'Extracting audio · '
                : mediaPhaseLabels[status.phase] + ' · ') + (titles.get(id) ?? 'recording'),
        detail:
          status.phase === 'transcribing' || isPaused(status)
            ? status.progress + '%'
            : status.phase === 'queued'
              ? 'Waiting its turn'
              : 'Getting the audio ready',
        ...(status.phase === 'transcribing' || isPaused(status)
          ? { value: status.progress, max: 100 }
          : {}),
        media: { id, status, ahead: working },
      })),
  ];
  if (!rows.length) return null;
  return (
    <section className="activity-panel" aria-label="Work in progress" data-open={open}>
      <button
        type="button"
        className="activity-panel-header"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="activity-panel-pulse" aria-hidden="true" />
        <span>{rows.length === 1 ? '1 task in progress' : rows.length + ' tasks in progress'}</span>
        {open ? (
          <ChevronUp16Regular aria-hidden="true" />
        ) : (
          <ChevronDown16Regular aria-hidden="true" />
        )}
      </button>
      {open && (
        <ul className="activity-panel-list">
          {rows.map((row) => (
            <li key={row.id}>
              <span className="activity-panel-icon" aria-hidden="true">
                {row.icon === 'upload' ? (
                  <ArrowUpload20Regular />
                ) : row.icon === 'folder' ? (
                  <FolderArrowUp20Regular />
                ) : (
                  <MicSparkle20Regular />
                )}
              </span>
              <div className="activity-panel-body">
                <div className="activity-panel-line">
                  <strong title={row.label}>{row.label}</strong>
                  <span className="muted">{row.detail}</span>
                </div>
                <ProgressBar
                  label={row.label}
                  value={row.value}
                  {...(row.max ? { max: row.max } : {})}
                />
                {row.media && admin && (
                  <MediaSteps
                    id={row.media.id}
                    status={row.media.status}
                    ahead={row.media.status.phase === 'queued' ? row.media.ahead : 0}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
