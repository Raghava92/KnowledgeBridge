import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Add20Regular,
  Checkmark20Regular,
  Delete20Regular,
  Dismiss16Regular,
  Edit20Regular,
  People20Regular,
} from '../../components/ui/appIcons';
import { Button, Dialog } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { matchesSearch } from '../../domain/search';
import { Switch } from '../../components/ui/Switch';
import type { ServiceError } from '../../services/errors';
import type {
  AccessDomain,
  AccessGroup,
  AccessService,
  AccessUser,
} from '../../services/accessService';

const DOMAIN = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * The groups a domain's people join: a search box, the chosen groups as removable chips, and a list where any number of
 * groups can be ticked. The shared group is listed as always included.
 */
function GroupPicker({
  groups,
  value,
  onChange,
}: {
  groups: AccessGroup[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const [filter, setFilter] = useState('');
  const matches = (group: AccessGroup) =>
    matchesSearch(group.name + ' ' + group.id + ' ' + group.description, filter);
  const shared = groups.filter((group) => group.system && matches(group));
  const choices = groups.filter((group) => !group.system);
  const shown = choices.filter(matches);
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((other) => other !== id) : [...value, id]);
  return (
    <div className="group-picker">
      {value.length > 0 && (
        <ul className="link-picker-chips" aria-label="Chosen groups">
          {value.map((id) => {
            const group = choices.find((item) => item.id === id);
            return (
              <li key={id} className="link-picker-chip">
                <span className="link-picker-chip-title">{group?.name ?? id}</span>
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label={'Remove ' + (group?.name ?? id)}
                  title="Remove"
                  onClick={() => toggle(id)}
                >
                  <Dismiss16Regular aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <SearchField
        label="Search groups"
        placeholder="Search groups"
        value={filter}
        onChange={setFilter}
        autoFocus
      />
      <ul
        className="picker-list group-picker-list"
        role="listbox"
        aria-label="Groups"
        aria-multiselectable="true"
      >
        {shared.map((group) => (
          <li key={group.id}>
            <button type="button" role="option" aria-selected="true" aria-disabled="true" disabled>
              <span className="link-picker-icon" aria-hidden="true">
                <People20Regular />
              </span>
              <span className="link-picker-text">
                <span>{group.name}</span>
                <span className="muted">Always included</span>
              </span>
              <Checkmark20Regular className="group-picker-check" aria-hidden="true" />
            </button>
          </li>
        ))}
        {shown.map((group) => (
          <li key={group.id}>
            <button
              type="button"
              role="option"
              aria-selected={value.includes(group.id)}
              onClick={() => toggle(group.id)}
            >
              <span className="link-picker-icon" aria-hidden="true">
                <People20Regular />
              </span>
              <span className="link-picker-text">
                <span>{group.name}</span>
                <span className="muted">
                  {group.members} {group.members === 1 ? 'person' : 'people'}
                  {group.description ? ' · ' + group.description : ''}
                </span>
              </span>
              {value.includes(group.id) && (
                <Checkmark20Regular className="group-picker-check" aria-hidden="true" />
              )}
            </button>
          </li>
        ))}
      </ul>
      {!choices.length ? (
        <p className="muted picker-empty">No other groups. Create one in the Groups tab.</p>
      ) : (
        !shown.length && <p className="muted picker-empty">No group matches.</p>
      )}
    </div>
  );
}

/**
 * Allowed email domains, laid out like People: a summary line, the Add domain button in the page header, and one table row
 * per domain with the groups its people join and how many joined. Groups are chosen in a searchable dialog.
 */
export function DomainsTab({
  service,
  groups,
  people,
  actionHost,
  onNotice,
}: {
  service: AccessService;
  groups: AccessGroup[];
  people: AccessUser[];
  actionHost: HTMLElement | null;
  onNotice: (message: string) => void;
}) {
  const client = useQueryClient();
  const saved = useQuery<AccessDomain[], ServiceError>({
    queryKey: ['access-domains'],
    enabled: Boolean(service.domains),
    queryFn: ({ signal }) => service.domains!(signal),
  });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  // The domain whose groups are being changed in the dialog, with the groups ticked so far.
  const [editing, setEditing] = useState<{ domain: string; groups: string[] } | null>(null);
  const [problem, setProblem] = useState('');
  const save = useMutation<AccessDomain[], ServiceError, { rules: AccessDomain[]; done: string }>({
    mutationFn: ({ rules }) => service.saveDomains!(rules),
    onSuccess: async (_, { done }) => {
      await client.invalidateQueries({ queryKey: ['access-domains'] });
      onNotice(done);
    },
  });
  const signUp = useQuery<boolean, ServiceError>({
    queryKey: ['access-sign-up'],
    enabled: Boolean(service.signUp),
    queryFn: ({ signal }) => service.signUp!(signal),
  });
  const setSignUp = useMutation<boolean, ServiceError, boolean>({
    mutationFn: (open) => service.setSignUp!(open),
    onSuccess: (open) => {
      client.setQueryData(['access-sign-up'], open);
      onNotice(open ? 'Open sign-up is on.' : 'Open sign-up is off.');
    },
  });
  const groupName = (id: string) => groups.find((item) => item.id === id)?.name ?? id;
  const groupNames = (ids: readonly string[]) =>
    ids.length ? ids.map(groupName).join(', ') : 'No extra group';
  const joined = (domain: string) =>
    people.filter(
      (person) => person.source === 'domain' && person.email.toLowerCase().endsWith('@' + domain),
    ).length;
  const actions = (
    <div className="page-actions">
      <Button
        onClick={() => {
          onNotice('');
          save.reset();
          setDraft('');
          setPicked([]);
          setProblem('');
          setAdding(true);
        }}
      >
        <Add20Regular aria-hidden="true" />
        Add domain
      </Button>
    </div>
  );
  if (saved.isPending) return <LoadingState label="Loading domains…" />;
  if (saved.error)
    return (
      <ServiceFailure
        error={saved.error}
        onRetry={() => {
          void saved.refetch();
        }}
      />
    );
  const rules = saved.data;
  function add() {
    const domain = draft.trim().toLowerCase().replace(/^@/, '');
    if (!DOMAIN.test(domain)) {
      setProblem('Enter a domain such as example.com.');
      return;
    }
    if (rules.some((rule) => rule.domain === domain)) {
      setProblem(domain + ' is already listed.');
      return;
    }
    save.mutate(
      { rules: [...rules, { domain, groups: picked }], done: '@' + domain + ' added.' },
      { onSuccess: () => setAdding(false) },
    );
  }
  return (
    <div className="page-stack">
      <div className="page-actions split">
        <p className="muted" role="status">
          {rules.length
            ? `${rules.length} ${rules.length === 1 ? 'domain' : 'domains'}`
            : 'No domains'}
        </p>
        {actionHost ? createPortal(actions, actionHost) : actions}
      </div>
      {rules.length > 0 && (
        <div className="table-scroll table-scroll-open">
          <table className="knowledge-table">
            <caption className="sr-only">Allowed email domains</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Groups on joining</th>
                <th scope="col">Joined</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule, index) => (
                <tr key={rule.domain}>
                  <td>@{rule.domain}</td>
                  <td>
                    <button
                      type="button"
                      className="domain-groups"
                      disabled={save.isPending}
                      aria-label={'Groups for ' + rule.domain + ': ' + groupNames(rule.groups)}
                      onClick={() => {
                        onNotice('');
                        save.reset();
                        setEditing({ domain: rule.domain, groups: [...rule.groups] });
                      }}
                    >
                      {rule.groups.length ? (
                        <span className="domain-group-chips">
                          {rule.groups.map((id) => (
                            <span key={id} className="domain-group-chip">
                              {groupName(id)}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="muted">No extra group</span>
                      )}
                      <Edit20Regular aria-hidden="true" />
                    </button>
                  </td>
                  <td>{joined(rule.domain)}</td>
                  <td>
                    <div className="table-actions">
                      <OverflowMenu
                        variant="ghost"
                        disabled={save.isPending}
                        label={'Actions for ' + rule.domain}
                        items={[
                          {
                            label: 'Change groups',
                            icon: <Edit20Regular aria-hidden="true" />,
                            onSelect: () => {
                              onNotice('');
                              save.reset();
                              setEditing({ domain: rule.domain, groups: [...rule.groups] });
                            },
                          },
                          {
                            label: 'Remove domain',
                            icon: <Delete20Regular aria-hidden="true" />,
                            danger: true,
                            onSelect: () =>
                              save.mutate({
                                rules: rules.filter((_, at) => at !== index),
                                done: '@' + rule.domain + ' removed.',
                              }),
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
      {service.signUp && (
        <div className="setting-row access-sign-up">
          <span>
            <strong>Anyone can create an account</strong>
          </span>
          <Switch
            label="Anyone can create an account"
            checked={signUp.data ?? false}
            disabled={signUp.isPending || setSignUp.isPending}
            onChange={(open) => setSignUp.mutate(open)}
          />
        </div>
      )}
      {setSignUp.error && <ServiceFailure error={setSignUp.error} />}
      {save.error && !adding && !editing && <ServiceFailure error={save.error} />}
      <Dialog
        open={adding}
        title="Add domain"
        onClose={() => setAdding(false)}
        busy={save.isPending}
      >
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <label className="form-field">
            Domain
            <input
              value={draft}
              placeholder="example.com"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              aria-invalid={Boolean(problem) || undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setProblem('');
              }}
            />
          </label>
          <div className="form-field">
            <span className="field-label">Groups on joining</span>
            <GroupPicker groups={groups} value={picked} onChange={setPicked} />
          </div>
          {problem && (
            <p className="field-error" role="alert">
              {problem}
            </p>
          )}
          {save.error && <ServiceFailure error={save.error} />}
          <div className="dialog-actions">
            <Button variant="secondary" onClick={() => setAdding(false)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" busy={save.isPending}>
              Add domain
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog
        open={editing !== null}
        title={editing ? 'Groups for @' + editing.domain : 'Groups'}
        onClose={() => setEditing(null)}
        busy={save.isPending}
      >
        {editing && (
          <form
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate(
                {
                  rules: rules.map((item) =>
                    item.domain === editing.domain ? { ...item, groups: editing.groups } : item,
                  ),
                  done: 'Groups for @' + editing.domain + ' saved.',
                },
                { onSuccess: () => setEditing(null) },
              );
            }}
          >
            <GroupPicker
              groups={groups}
              value={editing.groups}
              onChange={(value) => setEditing({ ...editing, groups: value })}
            />
            {save.error && <ServiceFailure error={save.error} />}
            <div className="dialog-actions">
              <Button
                variant="secondary"
                onClick={() => setEditing(null)}
                disabled={save.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" busy={save.isPending}>
                Save
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
