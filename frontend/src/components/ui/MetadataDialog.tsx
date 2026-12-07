import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Dialog } from './Dialog';
import { useSession } from '../../features/auth/SessionProvider';
import { useServices } from '../../services/ServicesProvider';

type Target = { kind: 'item' | 'folder'; id: string };
const EVENT = 'kb:open-metadata';

const itemSchema = z.object({
  title: z.string(),
  type: z.string().nullish(),
  owner: z.string().nullish(),
  createdAt: z.string(),
  updatedAt: z.string(),
  fileSize: z.number().nullish(),
  mime: z.string().nullish(),
  status: z.string().nullish(),
  folder: z.string().nullish(),
  path: z.string().nullish(),
});
const folderSchema = z.object({
  name: z.string(),
  path: z.string(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  createdBy: z.string().nullish(),
  items: z.number(),
  subfolders: z.number(),
});
const recentSchema = z.object({
  items: z.record(z.string(), z.string()),
  folders: z.record(z.string(), z.string()),
});

/** Opens the Details dialog for a knowledge item or folder from anywhere (an action menu, for example). */
export function openMetadata(kind: Target['kind'], id: string): void {
  window.dispatchEvent(new CustomEvent<Target>(EVENT, { detail: { kind, id } }));
}

/** Longest wait for a details request before the dialog shows its error instead of spinning. */
const DETAILS_TIMEOUT_MS = 30_000;

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const limit = AbortSignal.timeout(DETAILS_TIMEOUT_MS);
  const response = await fetch(path, {
    credentials: 'include',
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (!response.ok) throw new Error('Details are unavailable.');
  return response.json() as Promise<unknown>;
}

/** Last activity (created or changed) per readable item and folder id, for "recent" lists such as the chat box @ menu. */
export function useRecentActivity(enabled: boolean) {
  const { user } = useSession();
  const { mode } = useServices();
  return useQuery({
    queryKey: ['metadata-recent', user?.id],
    enabled: enabled && Boolean(user) && mode === 'backend',
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      recentSchema.parse(await getJson('/api/metadata/recent', signal)),
  });
}

const when = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : '—');
const size = (bytes: number | null | undefined) =>
  bytes == null
    ? '—'
    : bytes < 1024
      ? bytes + ' B'
      : bytes < 1048576
        ? (bytes / 1024).toFixed(1) + ' KB'
        : (bytes / 1048576).toFixed(1) + ' MB';

/** The one Details dialog, mounted once in the app shell: created and changed times, owner, size and place. */
export function MetadataHost() {
  const { user } = useSession();
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(() => {
    const open = (event: Event) => setTarget((event as CustomEvent<Target>).detail);
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);
  const details = useQuery({
    queryKey: ['metadata', user?.id, target?.kind, target?.id],
    enabled: Boolean(target && user),
    retry: false,
    queryFn: async ({ signal }) => {
      const raw = await getJson(
        '/api/metadata/' +
          (target!.kind === 'item' ? 'items/' : 'folders/') +
          encodeURIComponent(target!.id),
        signal,
      );
      return target!.kind === 'item'
        ? { kind: 'item' as const, data: itemSchema.parse(raw) }
        : { kind: 'folder' as const, data: folderSchema.parse(raw) };
    },
  });
  const rows: Array<[string, string]> = !details.data
    ? []
    : details.data.kind === 'item'
      ? [
          ['Name', details.data.data.title],
          ['Type', details.data.data.type ?? '—'],
          ['Owner', details.data.data.owner ?? '—'],
          [
            'Path',
            details.data.data.path ??
              [details.data.data.folder, details.data.data.title].filter(Boolean).join(' › '),
          ],
          ['Size', size(details.data.data.fileSize)],
          ['Status', details.data.data.status ?? '—'],
          ['Created', when(details.data.data.createdAt)],
          ['Last changed', when(details.data.data.updatedAt)],
        ]
      : [
          ['Name', details.data.data.name],
          ['Path', details.data.data.path],
          ['Created by', details.data.data.createdBy ?? '—'],
          ['Items', String(details.data.data.items)],
          ['Subfolders', String(details.data.data.subfolders)],
          ['Created', when(details.data.data.createdAt)],
          ['Last changed', when(details.data.data.updatedAt)],
        ];
  return (
    <Dialog
      open={Boolean(target)}
      title="Details"
      onClose={() => setTarget(null)}
      className="metadata-dialog"
    >
      {details.isPending ? (
        <p className="muted">Loading…</p>
      ) : details.error ? (
        <p className="field-error">Details are unavailable.</p>
      ) : (
        <dl className="metadata-list">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Dialog>
  );
}
