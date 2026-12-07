import { Presence } from '../../motion/Presence';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft20Regular,
  ArrowUndo20Regular,
  Delete20Regular,
} from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { BulkBar, RowCheck, useSelection } from '../../components/ui/BulkBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pager } from '../../components/ui/Pager';
import { SearchField } from '../../components/ui/SearchField';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import type { PluginService, TrashedPlugin } from '../../services/pluginService';
import { matchesSearch } from '../../domain/search';
import { useSession } from '../auth/SessionProvider';

/**
 * Plugins in Trash, built in or added: Restore brings one back (switched off); Delete permanently asks once more, then
 * removes an added plugin with its connections, or clears a built-in one so it can be added back from Add plugin.
 */
export function PluginTrash({
  service,
  onClose,
  onNotice,
}: {
  service: PluginService;
  onClose: () => void;
  onNotice: (message: string) => void;
}) {
  const client = useQueryClient();
  const { user } = useSession();
  const [confirming, setConfirming] = useState<TrashedPlugin | null>(null);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const trash = useQuery<TrashedPlugin[], ServiceError>({
    queryKey: ['plugin-trash', user?.id],
    queryFn: ({ signal }) => service.trashed(signal),
  });
  const entries = trash.data ?? [];
  const visible = entries.filter((plugin) => matchesSearch(plugin.name + ' ' + plugin.key, filter));
  const selection = useSelection(visible.map((plugin) => plugin.key));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / size) - 1));
  const rows = visible.slice(currentPage * size, (currentPage + 1) * size);
  const refresh = () =>
    Promise.all(
      ['plugin-trash', 'integrations', 'custom-plugins', 'plugin-removed'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const act = useMutation<
    string,
    ServiceError,
    { plugin: TrashedPlugin; kind: 'restore' | 'delete' }
  >({
    mutationFn: async ({ plugin, kind }) => {
      if (kind === 'restore') {
        await service.restore(plugin.key);
        return plugin.name + ' restored. Switch it on when it is ready.';
      }
      await service.remove(plugin.key);
      return plugin.custom
        ? plugin.name + ' deleted permanently.'
        : plugin.name + ' deleted. Add it back from Add plugin at any time.';
    },
    onSuccess: async (message) => {
      setConfirming(null);
      setNotice(message);
      onNotice(message);
      await refresh();
    },
    retry: false,
  });
  const busy = act.isPending || batchBusy;
  async function batch(ids: string[], kind: 'restore' | 'delete') {
    setBatchBusy(true);
    setNotice('');
    try {
      for (const key of ids) {
        if (kind === 'restore') await service.restore(key);
        else await service.remove(key);
      }
      const message =
        ids.length +
        ' plugin' +
        (ids.length === 1 ? '' : 's') +
        (kind === 'restore' ? ' restored. Switch them on when ready.' : ' deleted from Trash.');
      setNotice(message);
      onNotice(message);
    } finally {
      await refresh();
      setBatchBusy(false);
    }
  }
  return (
    <div className="page-stack plugin-trash-page">
      <PageHeader
        title="Plugins in Trash"
        description="Restore plugins or delete them permanently. Restored plugins stay switched off."
        action={
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            <ArrowLeft20Regular aria-hidden="true" />
            Back to Plugins
          </Button>
        }
      />
      {notice && (
        <p role="status" className="success-notice">
          {notice}
        </p>
      )}
      {trash.isPending ? (
        <LoadingState label="Loading Trash…" />
      ) : trash.error ? (
        <ServiceFailure
          error={trash.error}
          onRetry={() => {
            void trash.refetch();
          }}
        />
      ) : (
        <>
          <SearchField
            label="Search plugins in Trash"
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setPage(0);
            }}
          />
          <BulkBar
            allIds={entries.map((plugin) => plugin.key)}
            visible={visible.length}
            selection={selection}
            noun="plugin"
            busy={busy}
            onRestore={(ids) => batch(ids, 'restore')}
            onDelete={(ids) => batch(ids, 'delete')}
          />
          <div className="list-pager list-pager-top">
            <Pager
              total={visible.length}
              page={currentPage}
              size={size}
              onPage={setPage}
              onSize={setSize}
              newer="Previous plugins"
              older="Next plugins"
            />
          </div>
          {rows.length === 0 ? (
            <p className="empty-state">
              {entries.length ? 'No plugins match.' : 'Trash is empty.'}
            </p>
          ) : (
            <fieldset className="plugin-trash-rows" disabled={busy}>
              <legend className="sr-only">Plugins in Trash</legend>
              <div className="table-scroll">
                <table className="knowledge-table">
                  <caption className="sr-only">Trashed plugins</caption>
                  <thead>
                    <tr>
                      <th scope="col">Select</th>
                      <th scope="col">Plugin</th>
                      <th scope="col">Type</th>
                      <th scope="col">Moved to Trash</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((plugin) => (
                      <tr key={plugin.key}>
                        <td>
                          <RowCheck selection={selection} id={plugin.key} label={plugin.name} />
                        </td>
                        <td>
                          <strong>{plugin.name}</strong>
                        </td>
                        <td>{plugin.custom ? 'Added plugin' : 'Built-in plugin'}</td>
                        <td>{new Date(plugin.trashedAt).toLocaleDateString()}</td>
                        <td>
                          <div className="table-actions">
                            <Button
                              iconOnly
                              variant="ghost"
                              title="Restore"
                              aria-label={'Restore ' + plugin.name}
                              onClick={() => act.mutate({ plugin, kind: 'restore' })}
                            >
                              <ArrowUndo20Regular aria-hidden="true" />
                            </Button>
                            <Button
                              iconOnly
                              variant="ghost"
                              className="destructive-action"
                              title="Delete permanently"
                              aria-label={'Delete ' + plugin.name + ' permanently'}
                              onClick={() => {
                                act.reset();
                                setConfirming(plugin);
                              }}
                            >
                              <Delete20Regular aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </fieldset>
          )}
        </>
      )}
      {!confirming && act.error && <ServiceFailure error={act.error} />}
      <Presence>
        {confirming && (
          <ConfirmDialog
            key="delete-plugin"
            title="Delete plugin?"
            description={confirming.name + ' and its connections will be removed from Trash.'}
            requireWord="DELETE"
            busy={act.isPending}
            onClose={() => {
              act.reset();
              setConfirming(null);
            }}
            onConfirm={() => act.mutate({ plugin: confirming, kind: 'delete' })}
          >
            {act.error && <ServiceFailure error={act.error} />}
          </ConfirmDialog>
        )}
      </Presence>
    </div>
  );
}
