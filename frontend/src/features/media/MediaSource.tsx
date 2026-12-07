import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KnowledgeItem } from '../../domain/knowledge';
import type { MediaStatus } from '../../domain/media';
import {
  citedSecond,
  formatDuration,
  mediaErrorMessages,
  mediaPhaseLabels,
  transcriptLines,
} from '../../domain/media';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { Surface } from '../../components/ui/Surface';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';

const running = (status?: MediaStatus) =>
  Boolean(status && ['queued', 'extracting', 'transcribing'].includes(status.phase));

/**
 * A recording: its transcription status, the player (loaded lazily: metadata only until played) and the transcript, where
 * every timestamp seeks the player. Opened from an answer's citation, it starts at the second the cited passage begins.
 */
export function MediaSource({ item, cited }: { item: KnowledgeItem; cited: string[] }) {
  const { connectors } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const player = useRef<HTMLMediaElement | null>(null);
  const status = useQuery<MediaStatus, ServiceError>({
    queryKey: ['media-status', item.id],
    enabled: Boolean(connectors),
    queryFn: ({ signal }) => connectors!.mediaStatus(item.id, signal),
    refetchInterval: (query) => (running(query.state.data) ? 3000 : false),
  });
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && status.data && !running(status.data))
      void client.invalidateQueries({ queryKey: ['knowledge'] });
    wasRunning.current = running(status.data);
  }, [status.data, client]);
  const action = useMutation<MediaStatus, ServiceError, 'cancel' | 'retry'>({
    mutationFn: (kind) =>
      kind === 'cancel' ? connectors!.cancelMedia(item.id) : connectors!.retryMedia(item.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['media-status', item.id] });
    },
    retry: false,
  });
  const lines = useMemo(() => transcriptLines(item.content ?? ''), [item.content]);
  const start = useMemo(() => {
    const param = Number(new URLSearchParams(window.location.search).get('t'));
    if (Number.isFinite(param) && param > 0) return param;
    return citedSecond(item.content ?? '', cited);
  }, [item.content, cited]);
  function seek(seconds: number) {
    const media = player.current;
    if (!media) return;
    media.currentTime = seconds;
    void media.play().catch(() => undefined);
    media.focus();
  }
  useEffect(() => {
    const media = player.current;
    if (!media || start === null) return;
    const apply = () => {
      media.currentTime = start;
    };
    if (media.readyState >= 1) apply();
    else media.addEventListener('loadedmetadata', apply, { once: true });
    return () => media.removeEventListener('loadedmetadata', apply);
  }, [start, status.data?.playable]);
  if (!connectors) return <p className="muted">Recording playback needs the backend.</p>;
  const data = status.data;
  const admin = user?.role === 'ADMIN';
  return (
    <section className="media-source" aria-label="Recording">
      {status.error && (
        <ServiceFailure
          error={status.error}
          onRetry={() => {
            void status.refetch();
          }}
        />
      )}
      {data && (
        <div className="media-state" role="status" aria-live="polite">
          <strong>{mediaPhaseLabels[data.phase]}</strong>
          {data.phase === 'transcribing' && (
            <progress max={100} value={data.progress} aria-label="Transcription progress">
              {data.progress}%
            </progress>
          )}
          {data.durationSeconds !== null && (
            <span className="muted">{formatDuration(data.durationSeconds)}</span>
          )}
          {data.language && <span className="muted">Language: {data.language}</span>}
          {data.errorCode && (
            <span className="field-error">
              {mediaErrorMessages[data.errorCode] ?? 'Transcription failed.'}
            </span>
          )}
          {admin && running(data) && (
            <Button
              variant="secondary"
              busy={action.isPending}
              onClick={() => action.mutate('cancel')}
            >
              Cancel
            </Button>
          )}
          {admin && (data.phase === 'failed' || data.phase === 'cancelled') && data.playable && (
            <Button busy={action.isPending} onClick={() => action.mutate('retry')}>
              Transcribe again
            </Button>
          )}
        </div>
      )}
      {action.error && <ServiceFailure error={action.error} />}
      {data?.playable ? (
        data.kind === 'video' ? (
          <video
            ref={(node) => {
              player.current = node;
            }}
            className="media-player"
            controls
            preload="metadata"
            playsInline
            src={connectors.mediaUrl(item.id)}
            aria-label={'Play ' + item.title}
          />
        ) : (
          <audio
            ref={(node) => {
              player.current = node;
            }}
            className="media-player"
            controls
            preload="metadata"
            src={connectors.mediaUrl(item.id)}
            aria-label={'Play ' + item.title}
          />
        )
      ) : (
        data && (
          <p className="muted">
            The original recording is not kept on the server; the transcript remains searchable.
          </p>
        )
      )}
      {lines.length > 0 && (
        <Surface className="document-surface transcript">
          <h2>Transcript</h2>
          <ol className="transcript-lines">
            {lines.map((line, index) => (
              <li
                key={index}
                className={
                  start !== null &&
                  line.seconds !== null &&
                  line.seconds <= start &&
                  (lines[index + 1]?.seconds ?? Infinity) > start
                    ? 'transcript-cited'
                    : undefined
                }
              >
                {line.seconds !== null && (
                  <button
                    type="button"
                    className="transcript-stamp"
                    disabled={!data?.playable}
                    onClick={() => seek(line.seconds!)}
                    aria-label={'Play from ' + formatDuration(line.seconds)}
                  >
                    {formatDuration(line.seconds)}
                  </button>
                )}
                <span>{line.text.replace(/\*\*/g, '')}</span>
              </li>
            ))}
          </ol>
        </Surface>
      )}
    </section>
  );
}
