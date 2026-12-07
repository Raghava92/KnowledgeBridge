import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Add20Regular,
  Delete20Regular,
  Edit20Regular,
  Key20Regular,
  LockClosed20Regular,
  LockOpen20Regular,
  ShieldKeyhole20Regular,
  SignOut20Regular,
} from '../../components/ui/appIcons';
import { ServiceError } from '../../services/errors';
import type {
  AccessGroup,
  AccessService,
  AccessUser,
  NewUser,
  UserChange,
} from '../../services/accessService';
import { Button } from '../../components/primitives';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { SearchField } from '../../components/ui/SearchField';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Switch } from '../../components/ui/Switch';
import {
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordProblem,
} from '../../domain/passwordPolicy';
import { useAccessData, useRefreshAccess } from './useAccessData';
import { matchesSearch } from '../../domain/search';
import { PasswordInput } from '../../components/ui/PasswordInput';

type Editor =
  | { kind: 'create' }
  | { kind: 'edit'; user: AccessUser }
  | { kind: 'password'; user: AccessUser }
  | { kind: 'trash'; user: AccessUser };
const roleOptions = [
  { value: 'USER', label: 'User' },
  { value: 'ADMIN', label: 'Administrator' },
];
const statusOptions = [
  { value: 'all', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'locked', label: 'Locked' },
  { value: 'disabled', label: 'Disabled' },
  { value: 'frozen', label: 'Frozen' },
];
const roleFilterOptions = [
  { value: 'all', label: 'Any role' },
  { value: 'ADMIN', label: 'Administrators' },
  { value: 'USER', label: 'Users' },
];

function lastSeen(value: string | null | undefined) {
  if (!value) return 'Never';
  const date = new Date(value);
  return (
    date.toLocaleDateString() +
    ' ' +
    date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
}

export function PeopleTab({
  onNotice,
  onOpenTrash,
  actionHost,
}: {
  onNotice: (message: string) => void;
  onOpenTrash: () => void;
  actionHost?: HTMLElement | null;
}) {
  const { access, me, users, groups } = useAccessData();
  const refresh = useRefreshAccess();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [resetting, setResetting] = useState<AccessUser | null>(null);
  const [freezing, setFreezing] = useState<AccessUser | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const act = useMutation<
    string,
    ServiceError,
    { run: (service: AccessService) => Promise<unknown>; done: string }
  >({
    mutationFn: async ({ run, done }) => {
      if (!access) throw new ServiceError('unavailable');
      await run(access);
      return done;
    },
    onSuccess: async (message) => {
      onNotice(message);
      await refresh();
    },
  });

  const rows = useMemo(() => {
    const needle = search.trim();
    return (users.data ?? []).filter(
      (person) =>
        (!needle || matchesSearch(person.name + ' ' + person.email, needle)) &&
        (roleFilter === 'all' || person.role === roleFilter) &&
        (groupFilter === 'all' || person.groups.includes(groupFilter)) &&
        (status === 'all' ||
          (status === 'frozen'
            ? Boolean(person.frozen)
            : status === 'disabled'
              ? !person.enabled
              : status === 'locked'
                ? person.locked
                : person.enabled && !person.locked && !person.frozen)),
    );
  }, [users.data, search, status, roleFilter, groupFilter]);

  if (users.isPending) return <LoadingState label="Loading people…" />;
  if (users.error)
    return (
      <ServiceFailure
        error={users.error}
        onRetry={() => {
          void users.refetch();
        }}
      />
    );
  const all = users.data;
  const summary = `${all.length} ${all.length === 1 ? 'person' : 'people'} · ${all.filter((p) => p.role === 'ADMIN').length} administrators · ${all.filter((p) => p.locked).length} locked · ${all.filter((p) => !p.enabled).length} disabled${all.some((p) => p.frozen) ? ' · ' + all.filter((p) => p.frozen).length + ' frozen' : ''}`;
  const groupName = (id: string) => groups.data?.find((group) => group.id === id)?.name ?? id;
  const groupOptions = [
    { value: 'all', label: 'Any group' },
    ...(groups.data ?? [])
      .filter((group) => !group.system)
      .map((group) => ({ value: group.id, label: group.name })),
  ];
  const actions = (
    <div className="page-actions">
      <Button
        onClick={() => {
          onNotice('');
          setEditor({ kind: 'create' });
        }}
      >
        <Add20Regular aria-hidden="true" />
        Add person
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
          {summary}
        </p>
        {actionHost ? createPortal(actions, actionHost) : actions}
      </div>
      <div className="access-filters">
        <SearchField label="Search people by name or email" value={search} onChange={setSearch} />
        <Select label="Status" value={status} options={statusOptions} onChange={setStatus} />
        <Select
          label="Role"
          value={roleFilter}
          options={roleFilterOptions}
          onChange={setRoleFilter}
        />
        <Select
          label="Group"
          value={groupFilter}
          options={groupOptions}
          onChange={setGroupFilter}
        />
      </div>
      {rows.length === 0 ? (
        <p className="muted">No one matches these filters.</p>
      ) : (
        <div className="table-scroll">
          <table className="knowledge-table">
            <caption className="sr-only">People and their access</caption>
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">Groups</th>
                <th scope="col">Status</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((person) => (
                <tr key={person.id}>
                  <td>
                    {person.name}
                    {person.id === me?.id && <span className="muted"> (you)</span>}
                    <p className="source-meta">
                      {person.email}
                      {person.source === 'domain' && (
                        <span className="person-source"> · Joined by domain</span>
                      )}
                    </p>
                  </td>
                  <td>{person.role === 'ADMIN' ? 'Administrator' : 'User'}</td>
                  <td>
                    {person.groups.length ? (
                      person.groups.map(groupName).join(', ')
                    ) : (
                      <span className="muted">Shared only</span>
                    )}
                  </td>
                  <td>
                    {person.frozen ? (
                      <span className="retrieval-lock-label">Frozen</span>
                    ) : !person.enabled ? (
                      <span className="retrieval-lock-label">Disabled</span>
                    ) : person.locked ? (
                      <span className="retrieval-lock-label">Locked</span>
                    ) : (
                      'Active'
                    )}
                  </td>
                  <td>{lastSeen(person.lastLoginAt)}</td>
                  <td>
                    <div className="table-actions">
                      <OverflowMenu
                        variant="ghost"
                        disabled={act.isPending}
                        label={'Actions for ' + person.name}
                        items={[
                          {
                            label: 'Edit person',
                            icon: <Edit20Regular aria-hidden="true" />,
                            onSelect: () => {
                              onNotice('');
                              setEditor({ kind: 'edit', user: person });
                            },
                          },
                          {
                            label: 'Set a new password',
                            icon: <Key20Regular aria-hidden="true" />,
                            onSelect: () => {
                              onNotice('');
                              setEditor({ kind: 'password', user: person });
                            },
                          },
                          ...(person.locked
                            ? [
                                {
                                  label: 'Unlock account',
                                  icon: <LockOpen20Regular aria-hidden="true" />,
                                  onSelect: () =>
                                    act.mutate({
                                      run: (service) => service.unlock(person.id),
                                      done: person.name + ' can sign in again.',
                                    }),
                                },
                              ]
                            : []),
                          {
                            label: 'Reset sign-in methods',
                            icon: <ShieldKeyhole20Regular aria-hidden="true" />,
                            disabled: person.id === me?.id,
                            hint: 'Use Settings to change your own methods',
                            onSelect: () => {
                              onNotice('');
                              setResetting(person);
                            },
                          },
                          {
                            label: 'Sign out everywhere',
                            icon: <SignOut20Regular aria-hidden="true" />,
                            onSelect: () =>
                              act.mutate({
                                run: (service) => service.signOutEverywhere(person.id),
                                done: person.name + ' was signed out everywhere.',
                              }),
                          },
                          ...(access?.freeze
                            ? [
                                {
                                  label: person.frozen ? 'Unfreeze account' : 'Freeze account',
                                  icon: person.frozen ? (
                                    <LockOpen20Regular aria-hidden="true" />
                                  ) : (
                                    <LockClosed20Regular aria-hidden="true" />
                                  ),
                                  disabled: person.id === me?.id,
                                  hint: 'You cannot freeze your own account',
                                  onSelect: () => {
                                    onNotice('');
                                    if (person.frozen)
                                      act.mutate({
                                        run: (service) => service.freeze!(person.id, false),
                                        done: person.name + ' can sign in again.',
                                      });
                                    else setFreezing(person);
                                  },
                                },
                              ]
                            : []),
                          {
                            label: 'Move to Trash',
                            icon: <Delete20Regular aria-hidden="true" />,
                            danger: true,
                            disabled: person.id === me?.id,
                            hint: 'You cannot remove your own account',
                            onSelect: () => {
                              onNotice('');
                              setEditor({ kind: 'trash', user: person });
                            },
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {act.error && <ServiceFailure error={act.error} />}
      <Dialog
        open={resetting !== null}
        title="Reset sign-in methods?"
        onClose={() => setResetting(null)}
        busy={act.isPending}
        description={
          resetting
            ? 'This removes ' +
              resetting.name +
              '’s authenticator app, phone number, recovery email, passkeys and backup codes, turns password sign-in back on and signs them out everywhere. They sign in with their password and set up a second factor again. Use it when they have lost access to everything.'
            : ''
        }
      >
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setResetting(null)} disabled={act.isPending}>
            Cancel
          </Button>
          <Button
            className="destructive-action"
            busy={act.isPending}
            onClick={() => {
              const target = resetting;
              if (target)
                act.mutate(
                  {
                    run: (service) => service.resetSecurity(target.id),
                    done: target.name + '’s sign-in methods were reset.',
                  },
                  { onSuccess: () => setResetting(null) },
                );
            }}
          >
            Reset sign-in methods
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={freezing !== null}
        title="Freeze account?"
        onClose={() => setFreezing(null)}
        busy={act.isPending}
        description={
          freezing
            ? freezing.name +
              ' is signed out everywhere at once. Until you unfreeze the account, nothing lets them back in: not their password, ' +
              'email or text-message codes, passkeys, authenticator app, backup codes or recovery email.'
            : ''
        }
      >
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setFreezing(null)} disabled={act.isPending}>
            Cancel
          </Button>
          <Button
            className="destructive-action"
            busy={act.isPending}
            onClick={() => {
              const target = freezing;
              if (target)
                act.mutate(
                  {
                    run: (service) => service.freeze!(target.id, true),
                    done: target.name + '’s account is frozen.',
                  },
                  { onSuccess: () => setFreezing(null) },
                );
            }}
          >
            Freeze account
          </Button>
        </div>
      </Dialog>
      <PersonDialog
        editor={editor}
        groups={groups.data ?? []}
        selfId={me?.id ?? ''}
        onClose={() => setEditor(null)}
        onDone={async (message) => {
          setEditor(null);
          onNotice(message);
          await refresh();
        }}
      />
    </div>
  );
}

function PersonDialog({
  editor,
  groups,
  selfId,
  onClose,
  onDone,
}: {
  editor: Editor | null;
  groups: AccessGroup[];
  selfId: string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const { access } = useAccessData();
  const [error, setError] = useState<ServiceError | null>(null);
  const [form, setForm] = useState({
    email: '',
    name: '',
    role: 'USER' as 'USER' | 'ADMIN',
    enabled: true,
    groups: [] as string[],
    password: '',
  });
  const [loaded, setLoaded] = useState<Editor | null>(null);
  if (editor !== loaded) {
    // Reset the form whenever a different dialog opens.
    setLoaded(editor);
    setError(null);
    if (editor?.kind === 'edit')
      setForm({
        email: editor.user.email,
        name: editor.user.name,
        role: editor.user.role,
        enabled: editor.user.enabled,
        groups: editor.user.groups,
        password: '',
      });
    else if (editor?.kind === 'create')
      setForm({ email: '', name: '', role: 'USER', enabled: true, groups: [], password: '' });
    else if (editor)
      setForm({
        email: editor.user.email,
        name: editor.user.name,
        role: editor.user.role,
        enabled: editor.user.enabled,
        groups: editor.user.groups,
        password: '',
      });
  }
  const mutation = useMutation<string, ServiceError, void>({
    mutationFn: async () => {
      if (!access || !editor) throw new ServiceError('unavailable');
      if (editor.kind === 'create') {
        const input: NewUser = {
          email: form.email,
          name: form.name,
          role: form.role,
          groups: form.groups,
          password: form.password,
        };
        await access.createUser(input);
        return form.name + ' was added.';
      }
      if (editor.kind === 'edit') {
        const change: UserChange = {
          name: form.name,
          role: form.role,
          enabled: form.enabled,
          groups: form.groups,
        };
        await access.updateUser(editor.user.id, change);
        return form.name + ' was updated. Changes apply on their next request.';
      }
      if (editor.kind === 'trash') {
        await access.trashUser(editor.user.id);
        return editor.user.name + ' was moved to Trash. Restore them from the Trash tab.';
      }
      await access.resetPassword(editor.user.id, form.password);
      return 'Password for ' + editor.user.name + ' was changed. They were signed out everywhere.';
    },
    onSuccess: (message) => onDone(message),
    onError: (failure) => setError(failure),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    mutation.mutate();
  };
  const selectable = groups.filter((group) => !group.system);
  const kind = editor?.kind;
  const self = editor !== null && editor.kind !== 'create' && editor.user.id === selfId;
  const title =
    kind === 'create'
      ? 'Add person'
      : kind === 'password'
        ? 'Set a new password'
        : kind === 'trash'
          ? 'Move to Trash'
          : 'Edit person';
  const description =
    kind === 'password'
      ? 'They are signed out everywhere and must use the new password. Share it through a secure channel.'
      : kind === 'create'
        ? 'They sign in with this email and password and can change the password from Account.'
        : kind === 'trash'
          ? 'Their access ends now: every session is signed out and no sign-in method works. Their documents stay as they are. You can restore them from Trash until it is emptied; after permanent deletion they can return only if an administrator adds them again.'
          : 'Changes apply on their next request.';

  return (
    <Dialog
      open={editor !== null}
      title={title}
      description={description}
      onClose={onClose}
      busy={mutation.isPending}
      className={
        kind === 'create' || kind === 'edit'
          ? 'access-editor-dialog'
          : 'access-editor-dialog access-confirm-dialog'
      }
      resizable={kind === 'create' || kind === 'edit'}
      sizeKey="person-editor"
    >
      <form onSubmit={submit} className="access-editor-form" autoComplete="off">
        <div data-dialog-scroll>
          {(kind === 'create' || kind === 'edit') && (
            <label className="form-field">
              Name
              <input
                required
                maxLength={120}
                value={form.name}
                onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
              />
            </label>
          )}
          {kind === 'create' && (
            <label className="form-field">
              Email
              <input
                required
                type="email"
                maxLength={254}
                value={form.email}
                onChange={(event) => setForm((value) => ({ ...value, email: event.target.value }))}
              />
            </label>
          )}
          {(kind === 'create' || kind === 'edit') && (
            <label className="form-field">
              Role
              <Select
                label="Role"
                value={form.role}
                disabled={self}
                options={roleOptions}
                onChange={(value) => {
                  if (value === 'USER' || value === 'ADMIN')
                    setForm((current) => ({ ...current, role: value }));
                }}
              />
            </label>
          )}
          {kind === 'edit' && (
            <div className="setting-row">
              <span>Account enabled</span>
              <Switch
                label="Account enabled"
                checked={form.enabled}
                disabled={self}
                onChange={(enabledValue) =>
                  setForm((value) => ({ ...value, enabled: enabledValue }))
                }
              />
            </div>
          )}
          {kind === 'edit' && self && (
            <p className="muted">You cannot change your own role or disable your own account.</p>
          )}
          {(kind === 'create' || kind === 'edit') && (
            <PersonGroupChoices
              groups={selectable}
              value={form.groups}
              onChange={(groups) => setForm((value) => ({ ...value, groups }))}
            />
          )}
          {(kind === 'create' || kind === 'password') && (
            <label className="form-field">
              {kind === 'password' ? 'New password' : 'Initial password'}
              <PasswordInput
                required
                minLength={PASSWORD_MIN}
                maxLength={PASSWORD_MAX}
                autoComplete="new-password"
                value={form.password}
                onChange={(event) =>
                  setForm((value) => ({ ...value, password: event.target.value }))
                }
              />
              <small className="muted">{PASSWORD_HINT}</small>
              {form.password && passwordProblem(form.password) && (
                <small className="field-error" role="status">
                  {passwordProblem(form.password)}
                </small>
              )}
            </label>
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
            {kind === 'trash' ? 'Move to Trash' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PersonGroupChoices({
  groups,
  value,
  onChange,
}: {
  groups: AccessGroup[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const shown = groups.filter((group) =>
    matchesSearch(group.name + ' ' + group.description, search),
  );
  return (
    <fieldset className="access-group-choices">
      <legend>Knowledge groups</legend>
      <p className="muted">Shared knowledge is always included.</p>
      {groups.length > 0 && (
        <SearchField label="Search knowledge groups" value={search} onChange={setSearch} />
      )}
      <div className="access-choice-list">
        {shown.map((group) => (
          <label key={group.id}>
            <input
              type="checkbox"
              checked={value.includes(group.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, group.id]
                    : value.filter((id) => id !== group.id),
                )
              }
            />
            <span>
              <strong>{group.name}</strong>
              {group.description && <small>{group.description}</small>}
            </span>
          </label>
        ))}
      </div>
      {!shown.length && (
        <p className="muted">
          {groups.length
            ? 'No groups match.'
            : 'No other groups yet. This person can read shared knowledge.'}
        </p>
      )}
    </fieldset>
  );
}
