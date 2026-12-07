import { useState } from 'react';
import {
  ArrowUndo20Regular,
  ChevronDown16Filled,
  Delete20Regular,
  Folder24Regular,
} from '../../components/ui/appIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { TrashState } from '../../domain/trash';
import { retentionDaysSchema, retentionOptions } from '../../domain/trash';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { PageHeader } from '../../components/ui/PageHeader';
import { Surface } from '../../components/ui/Surface';
import { Dialog } from '../../components/primitives';
import { BulkBar, RowCheck, useSelection } from '../../components/ui/BulkBar';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useRefreshKnowledge } from './queries';

type Destruction =
  | { kind: 'delete'; id: string; title: string }
  | { kind: 'folder'; id: string; title: string }
  | { kind: 'file'; id: string; fileId: string; title: string }
  | { kind: 'empty' };
type Operation =
  | Destruction
  | { kind: 'restore'; id: string; title: string }
  | { kind: 'restore-folder'; id: string; title: string }
  | { kind: 'retention'; days: number };

export function TrashPage() {
  const { trash } = useServices();
  const { user } = useSession();
  const refresh = useRefreshKnowledge();
  const cache = useQueryClient();
  const [target, setTarget] = useState<Destruction | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [notice, setNotice] = useState('');
  const query = useQuery<TrashState, ServiceError>({
    queryKey: ['trash', user?.id],
    enabled: Boolean(trash),
    refetchOnMount: 'always',
    staleTime: 0,
    queryFn: ({ signal }) => {
      if (!trash) throw new ServiceError('unavailable', 'Trash is not connected.');
      return trash.list(signal);
    },
    refetchInterval: 30_000,
  });
  const mutation = useMutation<TrashState | undefined, ServiceError, Operation>({
    mutationFn: async (operation) => {
      if (!trash) throw new ServiceError('unavailable', 'Trash is not connected.');
      if (operation.kind === 'restore') await trash.restore(operation.id);
      else if (operation.kind === 'restore-folder') await trash.restoreFolder?.(operation.id);
      else if (operation.kind === 'folder') await trash.deleteFolder?.(operation.id);
      else if (operation.kind === 'delete') await trash.delete(operation.id);
      else if (operation.kind === 'file') await trash.deleteFile(operation.id, operation.fileId);
      else if (operation.kind === 'retention') return await trash.setRetention(operation.days);
      else {
        if (confirmation !== 'DELETE') throw new ServiceError('validation');
        await trash.empty('DELETE');
      }
    },
    onSuccess: async (result, operation) => {
      setTarget(null);
      setConfirmation('');
      setNotice(
        operation.kind === 'restore-folder'
          ? 'Folder restored with everything that was deleted with it.'
          : operation.kind === 'restore'
            ? 'Knowledge restored. Retrieval locks remain in place.'
            : operation.kind === 'retention'
              ? 'Updated for future Trash entries. Existing deletion dates are unchanged.'
              : 'Permanently deleted.',
      );
      if (operation.kind === 'retention' && result) {
        await cache.cancelQueries({ queryKey: ['trash', user?.id], exact: true });
        cache.setQueryData(['trash', user?.id], result);
      } else
        await refresh(
          operation.kind === 'empty' ||
            operation.kind === 'retention' ||
            operation.kind === 'folder' ||
            operation.kind === 'restore-folder'
            ? 'mutation'
            : { sourceIds: [operation.id] },
        );
      if (
        operation.kind === 'folder' ||
        operation.kind === 'restore-folder' ||
        operation.kind === 'empty'
      ) {
        await Promise.all([cache.invalidateQueries({ queryKey: ['folders'] }), query.refetch()]);
      }
    },
    retry: false,
  });
  function choose(operation: Destruction) {
    mutation.reset();
    setNotice('');
    setConfirmation('');
    setTarget(operation);
  }
  function close() {
    if (!mutation.isPending) {
      setTarget(null);
      setConfirmation('');
      mutation.reset();
    }
  }
  const busy = mutation.isPending;
  const selection = useSelection((query.data?.entries ?? []).map((entry) => entry.id));
  async function restoreMany(ids: string[]) {
    if (!trash) return;
    for (const id of ids) await trash.restore(id);
    setNotice(
      ids.length === 1
        ? 'Knowledge restored. Retrieval locks remain in place.'
        : ids.length + ' items restored. Retrieval locks remain in place.',
    );
    await refresh({ sourceIds: ids });
    await query.refetch();
  }
  async function deleteMany(ids: string[]) {
    if (!trash) return;
    for (const id of ids) await trash.delete(id);
    setNotice('Permanently deleted.');
    await refresh({ sourceIds: ids });
    await query.refetch();
  }
  const currentDays = query.data?.retentionDays ?? 30;
  const choices = [...new Set<number>([...retentionOptions, currentDays])]
    .sort((a, b) => a - b)
    .map((days) => ({ value: String(days), label: days + ' days' }));
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin · workspace"
        title="Trash"
        description="Restore knowledge before its individual deletion date."
        action={
          <Link className="button button-secondary" to="/knowledge">
            Back to knowledge
          </Link>
        }
      />
      {!trash ? (
        <ServiceFailure error={new ServiceError('unavailable', 'Trash is not connected.')} />
      ) : query.isPending ? (
        <LoadingState label="Loading Trash…" />
      ) : query.error ? (
        <ServiceFailure
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        query.data && (
          <>
            <Surface className="management-panel trash-toolbar">
              <div className="trash-policy">
                <div>
                  <h2>Automatic deletion</h2>
                  <p id="trash-retention-help" className="muted">
                    From each item's Trash date. Changes apply to future entries.
                  </p>
                </div>
                <Select
                  label="Auto-delete after"
                  value={String(currentDays)}
                  options={choices}
                  disabled={busy}
                  describedBy="trash-retention-help"
                  onChange={(value) => {
                    const parsed = retentionDaysSchema.safeParse(Number(value));
                    if (!busy && parsed.success && parsed.data !== currentDays) {
                      mutation.reset();
                      setNotice('');
                      mutation.mutate({ kind: 'retention', days: parsed.data });
                    }
                  }}
                />
              </div>
              <Button
                variant="danger"
                disabled={busy || (!query.data.entries.length && !query.data.folders.length)}
                onClick={() => choose({ kind: 'empty' })}
              >
                Empty Trash
              </Button>
            </Surface>
            {notice && (
              <p role="status" className="success-notice">
                {notice}
              </p>
            )}
            {mutation.error && !target && <ServiceFailure error={mutation.error} />}
            {query.data.folders.length > 0 && (
              <section className="trash-folders" aria-labelledby="trash-folders-heading">
                <h2 id="trash-folders-heading">Deleted folders</h2>
                <div className="trash-list">
                  {query.data.folders.map((folder) => (
                    <Surface key={folder.id} className="trash-item trash-folder">
                      <span className="folder-tile-icon" aria-hidden="true">
                        <Folder24Regular />
                      </span>
                      <div>
                        <h2>{folder.path}</h2>
                        <p className="muted">
                          {folder.items} item{folder.items === 1 ? '' : 's'}
                          {folder.folders > 1
                            ? ' · ' +
                              (folder.folders - 1) +
                              ' subfolder' +
                              (folder.folders === 2 ? '' : 's')
                            : ''}{' '}
                          · Trashed {new Date(folder.trashedAt).toLocaleString()} · Deletes{' '}
                          {new Date(folder.purgeAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="page-actions">
                        <Button
                          iconOnly
                          variant="ghost"
                          title="Restore folder"
                          disabled={busy || !trash.restoreFolder}
                          aria-label={'Restore folder ' + folder.name}
                          onClick={() => {
                            mutation.reset();
                            mutation.mutate({
                              kind: 'restore-folder',
                              id: folder.id,
                              title: folder.name,
                            });
                          }}
                        >
                          <ArrowUndo20Regular aria-hidden="true" />
                        </Button>
                        <Button
                          iconOnly
                          variant="ghost"
                          className="destructive-action"
                          title="Delete permanently"
                          disabled={busy || !trash.deleteFolder}
                          aria-label={'Permanently delete folder ' + folder.name}
                          onClick={() =>
                            choose({
                              kind: 'folder',
                              id: folder.id,
                              title: folder.path + ' and ' + folder.items + ' item(s) inside',
                            })
                          }
                        >
                          <Delete20Regular aria-hidden="true" />
                        </Button>
                      </div>
                    </Surface>
                  ))}
                </div>
              </section>
            )}
            {query.data.entries.length > 0 && <h2 className="trash-items-heading">Items</h2>}
            {query.data.entries.length > 0 && (
              <BulkBar
                noun="item"
                clearAll={false}
                busy={busy}
                allIds={query.data.entries.map((entry) => entry.id)}
                selection={selection}
                onRestore={restoreMany}
                onDelete={deleteMany}
              />
            )}
            <div className="trash-list">
              {query.data.entries.length === 0 ? (
                query.data.folders.length ? null : (
                  <p className="empty-list">Trash is empty.</p>
                )
              ) : (
                query.data.entries.map((entry) => (
                  <Surface key={entry.id} className="trash-item" data-selectable>
                    <RowCheck selection={selection} id={entry.id} label={entry.title} />
                    <div>
                      <h2>{entry.title}</h2>
                      <p className="muted">
                        Trashed {new Date(entry.trashedAt).toLocaleString()} · Deletes{' '}
                        {new Date(entry.purgeAt).toLocaleString()}
                        {entry.hidden ? ' · Retrieval locked' : ''}
                      </p>
                    </div>
                    <div className="page-actions">
                      <Button
                        iconOnly
                        variant="ghost"
                        title="Restore"
                        disabled={busy}
                        aria-label={'Restore ' + entry.title}
                        onClick={() => {
                          mutation.reset();
                          mutation.mutate({ kind: 'restore', id: entry.id, title: entry.title });
                        }}
                      >
                        <ArrowUndo20Regular aria-hidden="true" />
                      </Button>
                      <Button
                        iconOnly
                        variant="ghost"
                        className="destructive-action"
                        title="Delete permanently"
                        disabled={busy}
                        aria-label={'Permanently delete ' + entry.title}
                        onClick={() => choose({ kind: 'delete', id: entry.id, title: entry.title })}
                      >
                        <Delete20Regular aria-hidden="true" />
                      </Button>
                    </div>
                    {entry.files.length > 0 && (
                      <details className="trash-files fluent-disclosure">
                        <summary>
                          <span>Files ({entry.files.length})</span>
                          <ChevronDown16Filled className="disclosure-chevron" aria-hidden="true" />
                        </summary>
                        {entry.files.map((file) => (
                          <div key={file.id} className="workspace-file-row">
                            <span>{file.name}</span>
                            <Button
                              variant="ghost"
                              className="destructive-action"
                              disabled={busy}
                              aria-label={'Permanently delete file ' + file.name}
                              onClick={() =>
                                choose({
                                  kind: 'file',
                                  id: entry.id,
                                  fileId: file.id,
                                  title: file.name,
                                })
                              }
                            >
                              Delete file
                            </Button>
                          </div>
                        ))}
                      </details>
                    )}
                  </Surface>
                ))
              )}
            </div>
          </>
        )
      )}
      <Dialog
        open={Boolean(target)}
        title={
          target?.kind === 'empty'
            ? 'Empty Trash?'
            : target?.kind === 'file'
              ? 'Permanently delete file?'
              : target?.kind === 'folder'
                ? 'Permanently delete folder?'
                : 'Permanently delete knowledge?'
        }
        description="This cannot be undone. Type DELETE to confirm."
        busy={busy}
        onClose={close}
      >
        <div className="dialog-body">
          {target && 'title' in target && <p>{target.title}</p>}
          <label className="form-field">
            Confirmation
            <input
              autoComplete="off"
              value={confirmation}
              disabled={busy}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          {target && mutation.error && <ServiceFailure error={mutation.error} />}
          <div className="dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              busy={busy}
              disabled={confirmation !== 'DELETE'}
              onClick={() => {
                if (target && confirmation === 'DELETE') mutation.mutate(target);
              }}
            >
              {target?.kind === 'empty' ? 'Empty Trash permanently' : 'Delete permanently'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
