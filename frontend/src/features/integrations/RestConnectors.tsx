import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RestConnector, RestConnectorInput } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import {
  ActionConfirmDialog,
  Button,
  Dialog,
  OverflowMenu,
  Presence,
} from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import {
  Add20Regular,
  Braces20Regular,
  Delete20Regular,
  Edit20Regular,
} from '../../components/ui/appIcons';
import { Field, FormSection } from './PluginFields';
import { PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';

/** A new REST connector's starting values: the common field names, sent with an Authorization header. */
export const emptyRest: RestConnectorInput = {
  name: '',
  listUrl: '',
  itemsPointer: '',
  idField: 'id',
  titleField: 'title',
  textField: 'body',
  versionField: 'updated_at',
  nextPointer: '',
  authHeader: 'Authorization',
  secret: null,
};

/** The host and path a connector reads, for its row; the address as typed when it does not parse. */
export function shortAddress(address: string): string {
  try {
    const url = new URL(address);
    return url.host + (url.pathname === '/' ? '' : url.pathname);
  } catch {
    return address;
  }
}

/** Why the form cannot be saved yet, or an empty string. */
function restProblem(form: RestConnectorInput): string {
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(form.name.trim())) {
    return 'Enter a name of 2 to 40 lowercase letters, digits and dashes, such as helpdesk.';
  }
  if (!/^https:\/\/\S+$/i.test(form.listUrl.trim()))
    return 'Enter the list URL, starting with https://.';
  return '';
}

/** Add or edit one REST connector. The key is write-only: blank keeps the saved one. */
function RestDialog({
  start,
  editing,
  service,
  onClose,
}: {
  start: RestConnectorInput;
  editing: RestConnector | null;
  service: ConnectorService;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [form, setForm] = useState<RestConnectorInput>(start);
  const [problem, setProblem] = useState('');
  const save = useMutation<RestConnector, ServiceError, RestConnectorInput>({
    mutationFn: (input) => service.restSave(input),
    retry: false,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['rest-connectors'] });
      onClose();
    },
  });
  const set = (key: keyof RestConnectorInput) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong = restProblem(form);
    setProblem(wrong);
    if (!wrong && !save.isPending) {
      save.mutate({
        ...form,
        name: form.name.trim(),
        listUrl: form.listUrl.trim(),
        secret: form.secret || null,
      });
    }
  };
  return (
    <Dialog
      open
      title={editing ? 'Edit ' + editing.name : 'Add a REST connector'}
      busy={save.isPending}
      onClose={onClose}
      className="plugin-dialog"
      focusHeading
    >
      <form className="plugin-form" onSubmit={submit} noValidate>
        <div className="plugin-form-scroll" data-dialog-scroll>
          <fieldset className="plugin-form-body" disabled={save.isPending}>
            <FormSection title="Connection">
              <div className="plugin-form-grid">
                {editing ? (
                  <p className="muted plugin-field--wide">
                    Name: <code>{editing.name}</code>
                  </p>
                ) : (
                  <Field
                    label="Name"
                    value={form.name}
                    required
                    onChange={set('name')}
                    placeholder="helpdesk"
                    hint="Add this name as a source of the REST / JSON plugin to sync it."
                  />
                )}
                <Field
                  label="List URL"
                  type="url"
                  value={form.listUrl}
                  required
                  wide
                  onChange={set('listUrl')}
                  placeholder="https://api.example.com/articles"
                  hint="Returns a JSON list of items. Later pages must stay on this host."
                />
                <Field
                  label="Key header"
                  value={form.authHeader}
                  onChange={set('authHeader')}
                  placeholder="Authorization"
                />
                <Field
                  label="API key"
                  type="password"
                  value={form.secret ?? ''}
                  onChange={set('secret')}
                  hint={
                    editing?.hasSecret
                      ? 'Blank keeps the saved key.'
                      : 'Sent as typed, for example Bearer and the key.'
                  }
                />
              </div>
            </FormSection>
            <FormSection title="Fields in each item">
              <div className="plugin-form-grid">
                <Field
                  label="Items pointer"
                  value={form.itemsPointer}
                  onChange={set('itemsPointer')}
                  placeholder="/data"
                  hint="Where the list sits in the response. Blank when the response is the list."
                />
                <Field
                  label="Next page pointer"
                  value={form.nextPointer}
                  onChange={set('nextPointer')}
                  placeholder="/links/next"
                />
                <Field label="Id field" value={form.idField} onChange={set('idField')} />
                <Field label="Title field" value={form.titleField} onChange={set('titleField')} />
                <Field label="Text field" value={form.textField} onChange={set('textField')} />
                <Field
                  label="Version field"
                  value={form.versionField}
                  onChange={set('versionField')}
                  hint="Unchanged versions are skipped on the next sync."
                />
              </div>
            </FormSection>
          </fieldset>
        </div>
        {problem && (
          <p className="field-error" role="alert">
            {problem}
          </p>
        )}
        {save.error && <ServiceFailure error={save.error} />}
        <div className="dialog-actions">
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {editing ? 'Save' : 'Add connector'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Connectors › REST / JSON: readers for JSON list APIs. Plugins that read an API keep theirs here too. */
export function RestConnectorsSection({ service }: { service: ConnectorService }) {
  const client = useQueryClient();
  const rest = useQuery<RestConnector[], ServiceError>({
    queryKey: ['rest-connectors'],
    queryFn: ({ signal }) => service.restList(signal),
  });
  const [editing, setEditing] = useState<{
    start: RestConnectorInput;
    item: RestConnector | null;
  } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = useMutation<void, ServiceError, string>({
    mutationFn: (name) => service.restRemove(name),
    retry: false,
    onSuccess: async () => {
      setRemoving(null);
      await client.invalidateQueries({ queryKey: ['rest-connectors'] });
    },
  });
  return (
    <PluginSection
      id="rest-connectors"
      title="REST / JSON connectors"
      description="Read any JSON list API. Plugins added from a template keep their connector here; add one yourself for other APIs."
      action={
        <Button onClick={() => setEditing({ start: emptyRest, item: null })}>
          <Add20Regular aria-hidden="true" />
          Add connector
        </Button>
      }
    >
      {rest.isPending ? (
        <LoadingState label="Loading REST connectors…" />
      ) : rest.error ? (
        <ServiceFailure
          error={rest.error}
          onRetry={() => {
            void rest.refetch();
          }}
        />
      ) : rest.data.length === 0 ? (
        <p className="empty-state">No REST connectors yet.</p>
      ) : (
        <PluginRows label="REST connectors">
          {rest.data.map((item) => (
            <PluginRow
              key={item.name}
              icon={<Braces20Regular aria-hidden="true" />}
              title={item.name}
              hint={shortAddress(item.listUrl)}
              status={
                <StateChip tone={item.hasSecret ? 'good' : 'neutral'}>
                  {item.hasSecret ? 'Key saved' : 'No key'}
                </StateChip>
              }
            >
              <OverflowMenu
                label={'Actions for ' + item.name}
                variant="ghost"
                items={[
                  {
                    label: 'Edit',
                    icon: <Edit20Regular aria-hidden="true" />,
                    onSelect: () => setEditing({ start: { ...item, secret: null }, item }),
                  },
                  {
                    label: 'Remove',
                    icon: <Delete20Regular aria-hidden="true" />,
                    danger: true,
                    onSelect: () => {
                      remove.reset();
                      setRemoving(item.name);
                    },
                  },
                ]}
              />
            </PluginRow>
          ))}
        </PluginRows>
      )}
      <Presence>
        {editing && (
          <RestDialog
            key="rest-dialog"
            start={editing.start}
            editing={editing.item}
            service={service}
            onClose={() => setEditing(null)}
          />
        )}
      </Presence>
      <ActionConfirmDialog
        open={removing !== null}
        title="Remove REST connector?"
        subject={removing ?? ''}
        description="Items it brought in are removed at the next sync of the REST / JSON plugin."
        confirmLabel="Remove"
        busy={remove.isPending}
        error={remove.error && <ServiceFailure error={remove.error} />}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </PluginSection>
  );
}
