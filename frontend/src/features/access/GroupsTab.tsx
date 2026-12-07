import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Add20Regular,
  ArrowClockwise20Regular,
  Delete20Regular,
  Edit20Regular,
  Money20Regular,
  People20Regular,
  Person20Regular,
} from '../../components/ui/appIcons';
import { matchesSearch } from '../../domain/search';
import { ServiceError } from '../../services/errors';
import type { AccessGroup, GroupMember } from '../../services/accessService';
import { Button } from '../../components/primitives';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useAccessData, useRefreshAccess } from './useAccessData';
import { useServices } from '../../services/ServicesProvider';
import { BudgetDialog, budgetLabel } from './BudgetDialog';

type Editor =
  | { kind: 'create' }
  | { kind: 'edit'; group: AccessGroup }
  | { kind: 'trash'; group: AccessGroup }
  | { kind: 'members'; group: AccessGroup }
  | { kind: 'budget'; group: AccessGroup };

export function GroupsTab({
  onNotice,
  onOpenTrash,
  actionHost,
}: {
  onNotice: (message: string) => void;
  onOpenTrash: () => void;
  actionHost?: HTMLElement | null;
}) {
  const { access, me, groups, users } = useAccessData();
  const [editor, setEditor] = useState<Editor | null>(null);
  const refresh = useRefreshAccess();
  const { budgets } = useServices();
  const limits = useQuery({
    queryKey: ['group-budgets'],
    enabled: Boolean(budgets),
    queryFn: ({ signal }) =>
      budgets ? budgets.list(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const capabilities = useQuery({
    queryKey: ['access-capabilities', me?.id],
    enabled: Boolean(access),
    queryFn: ({ signal }) =>
      access ? access.capabilities(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  if (groups.isPending) return <LoadingState label="Loading groups…" />;
  if (groups.error)
    return (
      <ServiceFailure
        error={groups.error}
        onRetry={() => {
          void groups.refetch();
        }}
      />
    );
  const canCreate = capabilities.data?.groupProvisioning === true;
  const done = async (message: string) => {
    setEditor(null);
    onNotice(message);
    await refresh();
  };
  // Saving a group unchanged prepares its search index again when it has none.
  const retry = async (group: AccessGroup) => {
    if (!access) return;
    onNotice('');
    try {
      await access.updateGroup(group.id, { name: group.name, description: group.description });
      onNotice('Retrying setup for ' + group.name + '.');
    } catch (failure) {
      onNotice(
        failure instanceof ServiceError && failure.message
          ? failure.message
          : 'Setup could not be retried.',
      );
    }
    await refresh();
  };
  const status = (group: AccessGroup) =>
    group.ready ? (
      'Ready'
    ) : group.preparing ? (
      <span className="muted" role="status">
        Preparing…
      </span>
    ) : (
      <span className="retrieval-lock-label">{canCreate ? 'Setup failed' : 'Unavailable'}</span>
    );
  const actions = (
    <div className="page-actions">
      <Button
        disabled={!canCreate}
        title={canCreate ? 'Create a group' : 'Group creation is not set up on this server'}
        onClick={() => {
          onNotice('');
          setEditor({ kind: 'create' });
        }}
      >
        <Add20Regular aria-hidden="true" />
        Add group
      </Button>
      <Button variant="secondary" onClick={onOpenTrash}>
        <Delete20Regular aria-hidden="true" />
        Trash
      </Button>
    </div>
  );

  return (
    <div className="page-stack">
      <div className="page-actions split">
        <p className="muted" role="status">
          {groups.data.length} {groups.data.length === 1 ? 'group' : 'groups'}
        </p>
        {actionHost ? createPortal(actions, actionHost) : actions}
      </div>
      {!canCreate && !capabilities.isPending && (
        <p className="muted" role="note">
          Group creation is not set up on this server. The Docker installation sets it up
          automatically; a manual installation sets <code>KB_GROUPS_SCRIPT</code> (see the Setup
          Guide).
        </p>
      )}
      <div className="table-scroll">
        <table className="knowledge-table">
          <caption className="sr-only">Knowledge groups</caption>
          <thead>
            <tr>
              <th scope="col">Group</th>
              <th scope="col">People</th>
              <th scope="col">Documents</th>
              <th scope="col">Status</th>
              {budgets && <th scope="col">AI spend this month</th>}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {groups.data.map((group) => (
              <tr key={group.id}>
                <td>
                  {group.name}
                  <p className="source-meta">
                    {group.id}
                    {group.system ? ' · shared by everyone' : ''}
                    {group.description ? ' · ' + group.description : ''}
                  </p>
                </td>
                <td>{group.system ? 'Everyone' : group.members}</td>
                <td>
                  {group.documents}
                  {group.trashed > 0 && <span className="muted"> (+{group.trashed} in Trash)</span>}
                </td>
                <td>{status(group)}</td>
                {budgets && (
                  <td>{budgetLabel(limits.data?.find((limit) => limit.groupId === group.id))}</td>
                )}
                <td>
                  <div className="table-actions">
                    <OverflowMenu
                      variant="ghost"
                      label={'Actions for ' + group.name}
                      items={[
                        ...(group.system
                          ? []
                          : [
                              {
                                label: 'Edit group',
                                icon: <Edit20Regular aria-hidden="true" />,
                                onSelect: () => {
                                  onNotice('');
                                  setEditor({ kind: 'edit', group });
                                },
                              },
                            ]),
                        ...(!group.system && !group.ready && !group.preparing && canCreate
                          ? [
                              {
                                label: 'Retry setup',
                                icon: <ArrowClockwise20Regular aria-hidden="true" />,
                                onSelect: () => {
                                  void retry(group);
                                },
                              },
                            ]
                          : []),
                        ...(budgets
                          ? [
                              {
                                label: 'Set spending limit',
                                icon: <Money20Regular aria-hidden="true" />,
                                onSelect: () => {
                                  onNotice('');
                                  setEditor({ kind: 'budget', group });
                                },
                              },
                            ]
                          : []),
                        {
                          label: group.system ? 'People in this group' : 'Add people',
                          icon: <People20Regular aria-hidden="true" />,
                          onSelect: () => {
                            onNotice('');
                            setEditor({ kind: 'members', group });
                          },
                        },
                        ...(group.system
                          ? []
                          : [
                              {
                                label: 'Move to Trash',
                                icon: <Delete20Regular aria-hidden="true" />,
                                danger: true,
                                onSelect: () => {
                                  onNotice('');
                                  setEditor({ kind: 'trash', group });
                                },
                              },
                            ]),
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <GroupDialog
        editor={editor && editor.kind !== 'members' && editor.kind !== 'budget' ? editor : null}
        taken={groups.data.map((group) => group.id)}
        onClose={() => setEditor(null)}
        onDone={done}
      />
      <BudgetDialog
        group={editor?.kind === 'budget' ? editor.group : null}
        budget={
          editor?.kind === 'budget'
            ? limits.data?.find((limit) => limit.groupId === editor.group.id)
            : undefined
        }
        onClose={() => setEditor(null)}
        onDone={(message) => {
          setEditor(null);
          onNotice(message);
          void limits.refetch();
        }}
      />
      <MembersDialog
        group={editor?.kind === 'members' ? editor.group : null}
        groups={groups.data}
        everyone={users.data ?? []}
        onClose={() => setEditor(null)}
      />
    </div>
  );
}

/**
 * The group's permanent identifier, made from its name: "HR Team" becomes hr-team, "2025 Plans" becomes g-2025-plans, and a
 * number is added when that identifier is already taken (hr-team-2). Lowercase letters, digits and hyphens, at most 31.
 */
export function groupIdFor(name: string, taken: readonly string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'group';
  const start = /^[a-z]/.test(base) ? base : 'g-' + base;
  const trimmed = start.slice(0, 31).replace(/-+$/, '');
  const id = trimmed.length >= 2 ? trimmed : trimmed + '-group';
  if (!taken.includes(id)) return id;
  for (let n = 2; ; n++) {
    const candidate = id.slice(0, 31 - String(n).length - 1).replace(/-+$/, '') + '-' + n;
    if (!taken.includes(candidate)) return candidate;
  }
}

function GroupDialog({
  editor,
  taken,
  onClose,
  onDone,
}: {
  editor: Exclude<Editor, { kind: 'members' | 'budget' }> | null;
  taken: readonly string[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const { access } = useAccessData();
  const [form, setForm] = useState({ id: '', name: '', description: '' });
  const [error, setError] = useState<ServiceError | null>(null);
  const [loaded, setLoaded] = useState<typeof editor>(null);
  if (editor !== loaded) {
    setLoaded(editor);
    setError(null);
    if (editor?.kind === 'edit')
      setForm({
        id: editor.group.id,
        name: editor.group.name,
        description: editor.group.description,
      });
    else setForm({ id: '', name: '', description: '' });
  }
  const mutation = useMutation<string, ServiceError, void>({
    mutationFn: async () => {
      if (!access || !editor) throw new ServiceError('unavailable');
      if (editor.kind === 'create') {
        await access.createGroup({
          id: groupIdFor(form.name, taken),
          name: form.name,
          description: form.description,
        });
        return 'Group ' + form.name + ' created. Search is ready in about a minute.';
      }
      if (editor.kind === 'edit') {
        await access.updateGroup(editor.group.id, {
          name: form.name,
          description: form.description,
        });
        return 'Group ' + form.name + ' saved.';
      }
      await access.trashGroup(editor.group.id);
      return 'Group ' + editor.group.name + ' moved to Trash.';
    },
    onSuccess: (message) => onDone(message),
    onError: (failure) => setError(failure),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    mutation.mutate();
  };
  const kind = editor?.kind;
  const title =
    kind === 'create' ? 'Add group' : kind === 'trash' ? 'Move group to Trash' : 'Edit group';
  const description = kind === 'trash' ? 'Members lose access until it is restored.' : undefined;
  return (
    <Dialog
      open={editor !== null}
      title={title}
      {...(description ? { description } : {})}
      onClose={onClose}
      busy={mutation.isPending}
      className={
        'access-editor-dialog group-editor-dialog' +
        (kind === 'trash' ? ' access-confirm-dialog' : '')
      }
      resizable={kind !== 'trash'}
      sizeKey="group-editor"
    >
      <form onSubmit={submit} className="access-editor-form" autoComplete="off">
        <div data-dialog-scroll>
          {(kind === 'create' || kind === 'edit') && (
            <>
              <label className="form-field">
                Name
                <input
                  required
                  autoFocus
                  maxLength={120}
                  placeholder="For example: HR Team"
                  value={form.name}
                  onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                />
              </label>
              <label className="form-field">
                Description (optional)
                <textarea
                  maxLength={500}
                  rows={3}
                  placeholder="What knowledge belongs here?"
                  value={form.description}
                  onChange={(event) =>
                    setForm((value) => ({ ...value, description: event.target.value }))
                  }
                />
              </label>
            </>
          )}
          {error && <ServiceFailure error={error} />}
        </div>
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={kind === 'trash' ? 'danger' : 'primary'}
            busy={mutation.isPending}
          >
            {kind === 'create' ? 'Create group' : kind === 'trash' ? 'Move to Trash' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** One person as a ticked row: icon, name and email. */
function PersonCheck({
  person,
  label,
  checked,
  onChange,
  note,
}: {
  person: { name: string; email: string };
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  note?: string;
}) {
  return (
    <label className="members-person">
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="sec-icon" aria-hidden="true">
        <Person20Regular />
      </span>
      <span className="members-text">
        <strong>{person.name}</strong>
        <small>
          {person.email}
          {note ?? ''}
        </small>
      </span>
    </label>
  );
}

/**
 * Add people to a group and manage who is in it. One search covers everyone; tick several people and add them at once.
 * The members are listed below, each with Remove, and ticked members can move to another group.
 */
function MembersDialog({
  group,
  groups,
  everyone,
  onClose,
}: {
  group: AccessGroup | null;
  groups: AccessGroup[];
  everyone: { id: string; name: string; email: string }[];
  onClose: () => void;
}) {
  const { access } = useAccessData();
  const refresh = useRefreshAccess();
  const [picked, setPicked] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [target, setTarget] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<ServiceError | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  if ((group?.id ?? null) !== loaded) {
    setLoaded(group?.id ?? null);
    setPicked([]);
    setSelected([]);
    setFilter('');
    setTarget('');
    setNotice('');
    setError(null);
  }
  const members = useQuery<GroupMember[], ServiceError>({
    queryKey: ['access-members', group?.id],
    enabled: Boolean(access && group),
    queryFn: ({ signal }) =>
      access && group
        ? access.groupMembers(group.id, signal)
        : Promise.reject(new ServiceError('unavailable')),
  });
  const change = useMutation<
    string,
    ServiceError,
    { add?: string[]; remove?: string[]; move?: string; message: string }
  >({
    mutationFn: async ({ add = [], remove = [], move, message }) => {
      if (!access || !group) throw new ServiceError('unavailable');
      if (move) await access.moveMembers(group.id, move, remove);
      else await access.changeMembers(group.id, add, remove);
      return message;
    },
    onSuccess: async (message) => {
      setNotice(message);
      setError(null);
      setSelected([]);
      setPicked([]);
      await refresh();
    },
    onError: (failure) => {
      setNotice('');
      setError(failure);
    },
  });
  const system = group?.system === true;
  const term = filter.trim();
  const matching = (person: { name: string; email: string }) =>
    matchesSearch(person.name + ' ' + person.email, term);
  const present = new Set((members.data ?? []).map((person) => person.id));
  const candidates = everyone.filter((person) => !present.has(person.id));
  const shownCandidates = candidates.filter(matching);
  const shownMembers = (members.data ?? []).filter(matching);
  const otherGroups = groups.filter((other) => !other.system && other.id !== group?.id);
  const tick = (set: typeof setPicked) => (id: string, on: boolean) =>
    set((value) => (on ? [...new Set([...value, id])] : value.filter((item) => item !== id)));
  const allPicked =
    shownCandidates.length > 0 && shownCandidates.every((person) => picked.includes(person.id));
  const people = (count: number) => count + (count === 1 ? ' person' : ' people');
  const name = group?.name ?? '';

  return (
    <Dialog
      open={group !== null}
      title={group ? (system ? 'People in ' : 'Add people to ') + name : 'Add people'}
      description={
        system
          ? 'Everyone is in the shared group.'
          : 'Search, tick the people to add, then select Add. Members are listed below.'
      }
      onClose={onClose}
      busy={change.isPending}
      className="document-viewer members-dialog"
    >
      <div className="page-stack">
        <SearchField
          label="Search people"
          placeholder="Search everyone by name or email"
          value={filter}
          onChange={setFilter}
          autoFocus
        />
        {notice && (
          <p role="status" className="usage-note">
            {notice}
          </p>
        )}
        {error && <ServiceFailure error={error} />}
        {!system && (
          <section className="members-section" aria-labelledby="members-add-heading">
            <div className="members-head">
              <h3 id="members-add-heading">Add people</h3>
              {shownCandidates.length > 1 && (
                <label className="members-all">
                  <input
                    type="checkbox"
                    checked={allPicked}
                    onChange={(event) =>
                      setPicked((value) =>
                        event.target.checked
                          ? [...new Set([...value, ...shownCandidates.map((person) => person.id)])]
                          : value.filter(
                              (id) => !shownCandidates.some((person) => person.id === id),
                            ),
                      )
                    }
                  />
                  Select all {shownCandidates.length}
                </label>
              )}
              <Button
                disabled={picked.length === 0}
                busy={change.isPending}
                onClick={() =>
                  change.mutate({
                    add: picked,
                    message: people(picked.length) + ' added to ' + name + '.',
                  })
                }
              >
                <Add20Regular aria-hidden="true" />
                {picked.length ? 'Add ' + people(picked.length) : 'Add'}
              </Button>
            </div>
            {candidates.length === 0 ? (
              <p className="muted">Everyone is already in this group.</p>
            ) : shownCandidates.length === 0 ? (
              <p className="muted">No one else matches.</p>
            ) : (
              <ul className="members-list" aria-label="People to add">
                {shownCandidates.map((person) => (
                  <li key={person.id}>
                    <PersonCheck
                      person={person}
                      label={'Add ' + person.name}
                      checked={picked.includes(person.id)}
                      onChange={(on) => tick(setPicked)(person.id, on)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="members-section" aria-labelledby="members-in-heading">
          <div className="members-head">
            <h3 id="members-in-heading">
              In this group{members.data ? ' (' + members.data.length + ')' : ''}
            </h3>
            {!system && otherGroups.length > 0 && (
              <div className="members-move">
                <Select
                  compact
                  label="Move selected people to"
                  value={target}
                  options={[
                    { value: '', label: 'Move to group…' },
                    ...otherGroups.map((other) => ({ value: other.id, label: other.name })),
                  ]}
                  onChange={setTarget}
                />
                <Button
                  variant="secondary"
                  disabled={!target || selected.length === 0}
                  busy={change.isPending}
                  onClick={() =>
                    change.mutate({
                      remove: selected,
                      move: target,
                      message:
                        people(selected.length) +
                        ' moved to ' +
                        (otherGroups.find((other) => other.id === target)?.name ?? target) +
                        '.',
                    })
                  }
                >
                  Move {selected.length || ''}
                </Button>
              </div>
            )}
          </div>
          {members.isPending ? (
            <LoadingState label="Loading people…" />
          ) : members.error ? (
            <ServiceFailure
              error={members.error}
              onRetry={() => {
                void members.refetch();
              }}
            />
          ) : members.data.length === 0 ? (
            <p className="muted">No one is in this group yet.</p>
          ) : shownMembers.length === 0 ? (
            <p className="muted">No member matches.</p>
          ) : (
            <ul className="members-list" aria-label="Members">
              {shownMembers.map((person) => (
                <li key={person.id}>
                  {system ? (
                    <span className="members-person">
                      <span className="sec-icon" aria-hidden="true">
                        <Person20Regular />
                      </span>
                      <span className="members-text">
                        <strong>{person.name}</strong>
                        <small>{person.email}</small>
                      </span>
                    </span>
                  ) : (
                    <PersonCheck
                      person={person}
                      label={'Select ' + person.name}
                      checked={selected.includes(person.id)}
                      onChange={(on) => tick(setSelected)(person.id, on)}
                      note={person.enabled ? '' : ' · disabled'}
                    />
                  )}
                  {!system && (
                    <Button
                      variant="ghost"
                      busy={change.isPending}
                      aria-label={'Remove ' + person.name}
                      onClick={() =>
                        change.mutate({
                          remove: [person.id],
                          message: person.name + ' was removed from ' + name + '.',
                        })
                      }
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
