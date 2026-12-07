import { Presence } from '../../motion/Presence';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUndo20Regular, Delete20Regular } from '../../components/ui/appIcons';
import type { ModelAdminService, TrashedModel } from '../../services/modelAdminService';
import { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { BulkBar, RowCheck, useSelection } from '../../components/ui/BulkBar';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

/** Removed model setups wait here: restore one (it comes back switched off) or delete it for good. */
export function ModelTrash({
  service,
  userId,
}: {
  service: ModelAdminService;
  userId: string | undefined;
}) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState<string | null>(null);
  const trash = useQuery<TrashedModel[], ServiceError>({
    queryKey: ['model-trash', userId],
    refetchOnMount: 'always',
    staleTime: 0,
    queryFn: ({ signal }) => (service.listTrash ? service.listTrash(signal) : Promise.resolve([])),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['model-trash'] }),
      client.invalidateQueries({ queryKey: ['model-admin'] }),
      client.invalidateQueries({ queryKey: ['models'] }),
    ]);
  };
  const restore = useMutation<void, ServiceError, string>({
    mutationFn: (id) =>
      service.restore ? service.restore(id) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: refresh,
  });
  const purge = useMutation<void, ServiceError, string>({
    mutationFn: (id) =>
      service.purge ? service.purge(id) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      setConfirming(null);
      await refresh();
    },
  });
  const busy = restore.isPending || purge.isPending;
  const selection = useSelection((trash.data ?? []).map((item) => item.id));
  if (trash.isPending) return <LoadingState label="Loading Trash…" />;
  if (trash.error)
    return (
      <ServiceFailure
        error={trash.error}
        onRetry={() => {
          void trash.refetch();
        }}
      />
    );
  const items = trash.data;
  return (
    <section className="model-trash" aria-label="Removed models">
      {restore.error && <ServiceFailure error={restore.error} />}
      {purge.error && <ServiceFailure error={purge.error} />}
      {items.length === 0 ? (
        <p className="muted maint-empty" role="status">
          Trash is empty. Removed models wait here.
        </p>
      ) : (
        <>
          <BulkBar
            noun="model"
            allIds={items.map((item) => item.id)}
            selection={selection}
            busy={busy}
            onRestore={async (ids) => {
              for (const id of ids) await restore.mutateAsync(id);
            }}
            onDelete={async (ids) => {
              for (const id of ids) await purge.mutateAsync(id);
            }}
          />
          <ul className="maint-entries" aria-label="Removed models">
            {items.map((item) => (
              <li key={item.id} data-selectable>
                <RowCheck selection={selection} id={item.id} label={item.name} />
                <div className="maint-entry-main">
                  <strong>{item.name}</strong>
                  <span className="maint-entry-meta">
                    <i>{item.providerModel}</i>
                    <span>{item.hosting === 'api' ? 'API' : 'Local'}</span>
                    <time dateTime={item.deletedAt}>
                      Removed{' '}
                      {new Date(item.deletedAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </time>
                  </span>
                </div>
                <div className="managed-model-actions">
                  <Button
                    iconOnly
                    variant="ghost"
                    title="Restore"
                    disabled={busy}
                    onClick={() => restore.mutate(item.id)}
                  >
                    <ArrowUndo20Regular aria-hidden="true" />
                  </Button>
                  <Button
                    iconOnly
                    variant="ghost"
                    className="destructive-action"
                    title="Delete permanently"
                    disabled={busy}
                    onClick={() => {
                      purge.reset();
                      setConfirming(item.id);
                    }}
                  >
                    <Delete20Regular aria-hidden="true" />
                  </Button>
                </div>
                <Presence>
                  {confirming === item.id && (
                    <ConfirmDialog
                      key="delete-model"
                      title="Delete model setup?"
                      description={item.name + ' will be deleted permanently.'}
                      requireWord="DELETE"
                      busy={purge.isPending}
                      onConfirm={() => purge.mutate(item.id)}
                      onClose={() => setConfirming(null)}
                    >
                      {purge.error && <ServiceFailure error={purge.error} />}
                    </ConfirmDialog>
                  )}
                </Presence>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
