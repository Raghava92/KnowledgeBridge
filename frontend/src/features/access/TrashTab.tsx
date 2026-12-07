import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUndo20Regular, Delete20Regular } from '../../components/ui/appIcons';
import { ServiceError } from '../../services/errors';
import type { AccessTrash, TrashedGroup, TrashedPerson } from '../../services/accessService';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { BulkBar, RowCheck, useSelection } from '../../components/ui/BulkBar';
import { Select } from '../../components/ui/Select';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Surface } from '../../components/ui/Surface';
import { useAccessData, useRefreshAccess } from './useAccessData';

type Target = { kind: 'person'; person: TrashedPerson } | { kind: 'group'; group: TrashedGroup };
const day = (value: string) => new Date(value).toLocaleDateString();

/** People and groups in Trash: restore them, or delete them for good (the typed confirmation matches Knowledge Trash). */
export function TrashTab({ onNotice }: { onNotice: (message: string) => void }) {
  const { access, me } = useAccessData();
  const refresh = useRefreshAccess();
  const [target, setTarget] = useState<Target | null>(null);

  const query = useQuery<AccessTrash, ServiceError>({
    queryKey: ['access-trash', me?.id],
    enabled: Boolean(access),
    refetchOnMount: 'always',
    staleTime: 0,
    queryFn: ({ signal }) =>
      access ? access.trash(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const act = useMutation<string, ServiceError, { run: () => Promise<unknown>; done: string }>({
    mutationFn: async ({ run, done }) => {
      await run();
      return done;
    },
    onSuccess: async (message) => {
      setTarget(null);
      onNotice(message);
      await Promise.all([refresh(), query.refetch()]);
    },
  });
  const period = useMutation<AccessTrash, ServiceError, number>({
    mutationFn: (days) =>
      access ? access.setTrashRetention(days) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (data) => {
      onNotice(
        'People and groups are now deleted ' +
          data.retentionDays +
          ' days after they were moved to Trash.',
      );
      await query.refetch();
    },
  });
  const destroy = useMutation<void, ServiceError, Target>({
    mutationFn: async (chosen) => {
      if (!access) throw new ServiceError('unavailable');
      // The server still checks the e-mail or group id; the second click here is the confirmation.
      if (chosen.kind === 'person') await access.deleteUser(chosen.person.id, chosen.person.email);
      else await access.deleteGroup(chosen.group.id, chosen.group.id);
    },
    onSuccess: async (_, chosen) => {
      setTarget(null);
      onNotice(
        (chosen.kind === 'person' ? chosen.person.name : chosen.group.name) +
          ' was deleted permanently.',
      );
      await Promise.all([refresh(), query.refetch()]);
    },
  });

  const trashedPeople = query.data?.people ?? [];
  const trashedGroups = query.data?.groups ?? [];
  const rowIds = [
    ...trashedPeople.map((person) => 'person:' + person.id),
    ...trashedGroups.map((group) => 'group:' + group.id),
  ];
  const selection = useSelection(rowIds);
  async function restoreMany(ids: string[]) {
    if (!access) return;
    for (const id of ids) {
      if (id.startsWith('person:')) await access.restoreUser(id.slice(7));
      else await access.restoreGroup(id.slice(6));
    }
    onNotice(ids.length === 1 ? 'Restored.' : ids.length + ' items restored.');
    await Promise.all([refresh(), query.refetch()]);
  }
  async function deleteMany(ids: string[]) {
    if (!access) return;
    let kept = 0;
    for (const id of ids) {
      if (id.startsWith('person:')) {
        const person = trashedPeople.find((entry) => entry.id === id.slice(7));
        if (person) await access.deleteUser(person.id, person.email);
      } else {
        const group = trashedGroups.find((entry) => entry.id === id.slice(6));
        if (group && group.purgeable) await access.deleteGroup(group.id, group.id);
        else kept++;
      }
    }
    onNotice(
      'Deleted permanently.' +
        (kept
          ? ' ' +
            kept +
            (kept === 1 ? ' group was' : ' groups were') +
            ' kept because ' +
            (kept === 1 ? 'it still holds' : 'they still hold') +
            ' knowledge.'
          : ''),
    );
    await Promise.all([refresh(), query.refetch()]);
  }

  if (!access) return null;
  if (query.isPending) return <LoadingState label="Loading Trash…" />;
  if (query.error)
    return (
      <ServiceFailure
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  const { retentionDays, people, groups } = query.data;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (target) destroy.mutate(target);
  };
  const close = () => {
    if (!destroy.isPending) {
      setTarget(null);
      destroy.reset();
    }
  };

  return (
    <div className="page-stack">
      <Surface className="management-panel trash-toolbar">
        <div className="trash-policy">
          <div>
            <h2>Automatic deletion</h2>
            <p className="muted">
              People and empty groups are deleted {retentionDays} days after they were moved to
              Trash. A group that still holds knowledge is never deleted automatically. This period
              belongs to People and access only; Knowledge Trash has its own.
            </p>
          </div>
          <Select
            label="Delete after"
            value={String(retentionDays)}
            disabled={period.isPending}
            options={[...new Set([7, 14, 30, 60, 90, 180, 365, retentionDays])]
              .sort((a, b) => a - b)
              .map((days) => ({ value: String(days), label: days + ' days' }))}
            onChange={(value) => period.mutate(Number(value))}
          />
        </div>
        {period.error && <ServiceFailure error={period.error} />}
      </Surface>
      {rowIds.length > 0 && (
        <BulkBar
          noun="item"
          allIds={rowIds}
          selection={selection}
          busy={act.isPending || destroy.isPending}
          onRestore={restoreMany}
          onDelete={deleteMany}
        />
      )}
      <section className="access-trash-section" aria-labelledby="trash-people-heading">
        <h2 id="trash-people-heading">
          People <span className="muted">{people.length}</span>
        </h2>
        {people.length === 0 ? (
          <p className="muted">No one is in Trash.</p>
        ) : (
          <div className="table-scroll">
            <table className="knowledge-table">
              <caption className="sr-only">People in Trash</caption>
              <thead>
                <tr>
                  <th scope="col" className="check-col">
                    <span className="sr-only">Select</span>
                  </th>
                  <th scope="col">Person</th>
                  <th scope="col">Role</th>
                  <th scope="col">Moved to Trash</th>
                  <th scope="col">Deleted on</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => (
                  <tr key={person.id}>
                    <td className="check-col">
                      <RowCheck
                        selection={selection}
                        id={'person:' + person.id}
                        label={person.name}
                      />
                    </td>
                    <td>
                      {person.name}
                      <p className="source-meta">
                        {person.email}
                        {person.documents > 0
                          ? ` · ${person.documents} ${person.documents === 1 ? 'document' : 'documents'}`
                          : ''}
                      </p>
                    </td>
                    <td>{person.role === 'ADMIN' ? 'Administrator' : 'User'}</td>
                    <td>{day(person.trashedAt)}</td>
                    <td>{day(person.purgeAt)}</td>
                    <td>
                      <div className="table-actions">
                        <Button
                          iconOnly
                          variant="ghost"
                          busy={act.isPending}
                          title="Restore this person"
                          aria-label={`Restore ${person.name}`}
                          onClick={() =>
                            act.mutate({
                              run: () => access.restoreUser(person.id),
                              done: person.name + ' was restored and can sign in again.',
                            })
                          }
                        >
                          <ArrowUndo20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                        <Button
                          iconOnly
                          variant="ghost"
                          className="destructive-action"
                          title="Delete permanently"
                          aria-label={`Delete ${person.name} permanently`}
                          onClick={() => {
                            onNotice('');
                            setTarget({ kind: 'person', person });
                          }}
                        >
                          <Delete20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="access-trash-section" aria-labelledby="trash-groups-heading">
        <h2 id="trash-groups-heading">
          Groups <span className="muted">{groups.length}</span>
        </h2>
        {groups.length === 0 ? (
          <p className="muted">No group is in Trash.</p>
        ) : (
          <div className="table-scroll">
            <table className="knowledge-table">
              <caption className="sr-only">Groups in Trash</caption>
              <thead>
                <tr>
                  <th scope="col" className="check-col">
                    <span className="sr-only">Select</span>
                  </th>
                  <th scope="col">Group</th>
                  <th scope="col">People</th>
                  <th scope="col">Knowledge</th>
                  <th scope="col">Moved to Trash</th>
                  <th scope="col">Deleted on</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.id}>
                    <td className="check-col">
                      <RowCheck selection={selection} id={'group:' + group.id} label={group.name} />
                    </td>
                    <td>
                      {group.name}
                      <p className="source-meta">
                        {group.id}
                        {group.description ? ' · ' + group.description : ''}
                      </p>
                    </td>
                    <td>{group.members}</td>
                    <td>
                      {group.documents + group.trashed === 0
                        ? 'None'
                        : `${group.documents} ${group.documents === 1 ? 'document' : 'documents'}${group.trashed > 0 ? ` (+${group.trashed} in Knowledge Trash)` : ''}`}
                    </td>
                    <td>{day(group.trashedAt)}</td>
                    <td>
                      {group.purgeable ? (
                        day(group.purgeAt)
                      ) : (
                        <span className="muted">Not while it holds knowledge</span>
                      )}
                    </td>
                    <td>
                      <div className="table-actions">
                        <Button
                          iconOnly
                          variant="ghost"
                          busy={act.isPending}
                          title="Restore this group"
                          aria-label={`Restore ${group.name}`}
                          onClick={() =>
                            act.mutate({
                              run: () => access.restoreGroup(group.id),
                              done:
                                'Group ' +
                                group.name +
                                ' was restored with its people and knowledge.',
                            })
                          }
                        >
                          <ArrowUndo20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                        <Button
                          iconOnly
                          variant="ghost"
                          className="destructive-action"
                          disabled={!group.purgeable}
                          title={
                            group.purgeable
                              ? 'Delete permanently'
                              : 'Restore it and move or delete its knowledge first'
                          }
                          aria-label={`Delete ${group.name} permanently`}
                          onClick={() => {
                            onNotice('');
                            setTarget({ kind: 'group', group });
                          }}
                        >
                          <Delete20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {act.error && <ServiceFailure error={act.error} />}
      <Dialog
        open={target !== null}
        title={target?.kind === 'group' ? 'Delete group permanently' : 'Delete person permanently'}
        onClose={close}
        busy={destroy.isPending}
        description={
          target?.kind === 'group'
            ? 'This cannot be undone. The group’s search index is removed and its people lose the group.'
            : 'This cannot be undone. Their documents, review assignments and requests move to you.'
        }
      >
        <form onSubmit={submit} className="page-stack" autoComplete="off">
          {destroy.error && <ServiceFailure error={destroy.error} />}
          <div className="page-actions">
            <Button type="button" variant="secondary" onClick={close} disabled={destroy.isPending}>
              Cancel
            </Button>
            <Button type="submit" className="destructive-action" busy={destroy.isPending}>
              Delete permanently
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
