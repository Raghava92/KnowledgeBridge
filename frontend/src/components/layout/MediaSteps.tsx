import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MediaStatus } from '../../domain/media';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { Button } from '../primitives';
import { Pause20Regular, Play20Regular, Timer20Regular } from '../ui/appIcons';

/** The four steps of a recording; a video's second step takes the audio track out of the video. */
function stepNames(kind: MediaStatus['kind']): string[] {
  return [
    'Queued',
    kind === 'video' ? 'Extracting audio' : 'Preparing audio',
    'Transcribing',
    'Searchable',
  ];
}

/** Which step a recording is on; a paused recording stays on Transcribing. */
function stepOf(phase: MediaStatus['phase']): number {
  if (phase === 'queued') return 0;
  if (phase === 'extracting') return 1;
  if (phase === 'transcribed') return 3;
  return 2;
}

/** True for a recording that an administrator paused (stored as cancelled); it resumes from its saved segments. */
export function isPaused(status: MediaStatus): boolean {
  return status.phase === 'cancelled' && status.errorCode === 'cancelled';
}

/** Seconds as m:ss, or h:mm:ss from one hour. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * How long the current run has been working, as counted by the server, advanced once a second between polls. Null while
 * queued, paused or finished; the timer runs only while there is something to count.
 */
function useElapsed(elapsed: number | null | undefined): number | null {
  const base = elapsed ?? null;
  const [ticks, setTicks] = useState(0);
  const [anchor, setAnchor] = useState({ base, at: 0 });
  if (anchor.base !== base) setAnchor({ base, at: ticks });
  const running = base !== null;
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setTicks((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return base === null ? null : base + Math.max(0, ticks - anchor.at);
}

/** What is happening right now, in one line. */
function noteFor(status: MediaStatus, ahead: number): string {
  if (isPaused(status)) return `Paused at ${status.progress}%. Resume continues from there.`;
  if (status.phase === 'queued')
    return ahead > 0
      ? `Waiting: ${ahead} recording${ahead === 1 ? '' : 's'} ahead (one is transcribed at a time).`
      : 'Starting soon.';
  if (status.phase === 'extracting')
    return status.kind === 'video'
      ? 'Taking the audio track out of the video.'
      : 'Converting the audio for the speech model.';
  if (status.progress === 0) return 'Loading the speech model and listening to the first part.';
  const total = status.durationSeconds;
  return total
    ? `${clock((total * status.progress) / 100)} of ${clock(total)} transcribed · ${status.progress}%`
    : `${status.progress}% transcribed`;
}

/**
 * The steps of one recording in the work-in-progress panel: a connected stepper whose line fills as the work advances,
 * what is happening now, how long it has been running, and Pause or Resume for administrators (Resume continues after
 * the last saved segment).
 */
export function MediaSteps({
  id,
  status,
  ahead,
}: {
  id: string;
  status: MediaStatus;
  ahead: number;
}) {
  const { connectors } = useServices();
  const client = useQueryClient();
  const elapsed = useElapsed(status.elapsedSeconds);
  const paused = isPaused(status);
  const act = useMutation<unknown, ServiceError, 'pause' | 'resume'>({
    mutationFn: (action) =>
      action === 'pause' ? connectors!.cancelMedia(id) : connectors!.retryMedia(id),
    onSettled: () => client.invalidateQueries({ queryKey: ['media-statuses'] }),
  });
  const current = stepOf(status.phase);
  const fill = status.phase === 'transcribing' || paused ? status.progress : 0;
  return (
    <div className="media-steps">
      <ol aria-label="Steps">
        {stepNames(status.kind).map((step, index) => {
          const state =
            index < current ? 'done' : index === current ? (paused ? 'paused' : 'current') : 'next';
          return (
            <li
              key={step}
              data-state={state}
              data-working={
                state === 'current' && status.phase === 'extracting' ? 'true' : undefined
              }
              style={index === current ? ({ '--fill': fill + '%' } as CSSProperties) : undefined}
              aria-current={index === current ? 'step' : undefined}
            >
              <span className="media-step-node" aria-hidden="true" />
              <span className="media-step-name">{step}</span>
            </li>
          );
        })}
      </ol>
      <div className="media-steps-foot">
        <span className="muted" role="status">
          {act.error ? act.error.message : noteFor(status, ahead)}
        </span>
        {elapsed !== null && (
          <span className="media-steps-timer" title="Time this run has been working">
            <Timer20Regular aria-hidden="true" />
            <span>{clock(elapsed)}</span>
          </span>
        )}
        {connectors && (
          <Button
            variant="secondary"
            iconOnly
            busy={act.isPending}
            title={
              paused
                ? 'Resume transcription (continues where it stopped)'
                : 'Pause transcription (the part done so far is kept)'
            }
            onClick={() => act.mutate(paused ? 'resume' : 'pause')}
          >
            {paused ? <Play20Regular aria-hidden="true" /> : <Pause20Regular aria-hidden="true" />}
          </Button>
        )}
      </div>
    </div>
  );
}
