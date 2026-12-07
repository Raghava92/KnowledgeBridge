import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy20Regular, Edit20Regular } from '../../components/ui/appIcons';
import { Button, Dialog } from '../../components/primitives';
import { Switch } from '../../components/ui/Switch';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import type { AccessService, SsoProvider, SsoUpdate } from '../../services/accessService';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
type DirectoryField = {
  label: string;
  placeholder: string;
  check: (value: string) => boolean;
  problem: string;
};
const directoryField: Partial<Record<SsoProvider['id'], DirectoryField>> = {
  microsoft: {
    label: 'Directory (tenant) ID',
    placeholder: '00000000-0000-0000-0000-000000000000',
    check: (value) => GUID.test(value),
    problem: 'Use the directory (tenant) ID from Microsoft Entra ID.',
  },
  okta: {
    label: 'Okta domain',
    placeholder: 'example.okta.com',
    check: (value) => HOST.test(value.replace(/^https:\/\//, '').replace(/\/+$/, '')),
    problem: 'Use your Okta domain, such as example.okta.com.',
  },
};

/** Where each provider's web application is registered. */
const consoleOf: Record<SsoProvider['id'], string> = {
  google: 'Google Cloud console › APIs and services › Credentials',
  microsoft: 'Microsoft Entra admin center › App registrations',
  okta: 'Okta admin console › Applications',
};
const statusOf = (provider: SsoProvider) =>
  provider.ready
    ? 'On'
    : provider.enabled
      ? 'On, incomplete'
      : provider.clientId || provider.secretSet
        ? 'Off'
        : 'Not set up';

/** Client ID, secret, directory and the redirect URI to register, in one dialog per provider. */
function ConfigureDialog({
  provider,
  service,
  onClose,
  onNotice,
  switchOn = false,
}: {
  provider: SsoProvider;
  service: AccessService;
  onClose: () => void;
  onNotice: (message: string) => void;
  /** Opened from the switch: saving also switches the provider on, so it shows on the sign-in page at once. */
  switchOn?: boolean;
}) {
  const client = useQueryClient();
  const [clientId, setClientId] = useState(provider.clientId);
  const [directory, setDirectory] = useState(provider.directory);
  const [secret, setSecret] = useState('');
  const [problem, setProblem] = useState('');
  const save = useMutation<SsoProvider[], ServiceError, SsoUpdate>({
    mutationFn: (update) => service.saveSso!(provider.id, update),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['access-sso'] });
      onNotice(
        switchOn
          ? provider.name + ' sign-in is on. It now shows on the sign-in page.'
          : provider.name + ' settings saved.',
      );
      onClose();
    },
  });
  const field = directoryField[provider.id];
  const id = 'sso-' + provider.id;
  function submit() {
    if (!clientId.trim()) {
      setProblem('Enter the client ID.');
      return;
    }
    if (!provider.secretSet && !secret.trim()) {
      setProblem('Enter the client secret.');
      return;
    }
    if (field && !field.check(directory.trim())) {
      setProblem(field.problem);
      return;
    }
    setProblem('');
    save.mutate({
      clientId: clientId.trim(),
      ...(field ? { directory: directory.trim() } : {}),
      ...(secret.trim() ? { clientSecret: secret.trim() } : {}),
      ...(switchOn ? { enabled: true } : {}),
    });
  }
  return (
    <Dialog
      open
      title={'Set up ' + provider.name}
      onClose={onClose}
      busy={save.isPending}
      description={'Register the redirect URI in ' + consoleOf[provider.id] + '.'}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="form-field">
          <span className="field-label" id={id + '-redirect-label'}>
            Redirect URI
          </span>
          <div className="sso-redirect">
            <code aria-labelledby={id + '-redirect-label'}>{provider.redirectUri}</code>
            <Button
              iconOnly
              variant="ghost"
              aria-label="Copy the redirect URI"
              title="Copy"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(provider.redirectUri)
                  .then(() => onNotice('Redirect URI copied.'));
              }}
            >
              <Copy20Regular aria-hidden="true" />
            </Button>
          </div>
        </div>
        <label className="form-field" htmlFor={id + '-client'}>
          Client ID
          <input
            id={id + '-client'}
            value={clientId}
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            autoFocus
            onChange={(event) => setClientId(event.target.value)}
          />
        </label>
        <div className="form-field">
          <label htmlFor={id + '-secret'}>Client secret</label>
          <PasswordInput
            id={id + '-secret'}
            value={secret}
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            placeholder={provider.secretSet ? 'Stored. Enter a new one to replace it.' : ''}
            onChange={(event) => setSecret(event.target.value)}
          />
        </div>
        {field && (
          <label className="form-field" htmlFor={id + '-directory'}>
            {field.label}
            <input
              id={id + '-directory'}
              value={directory}
              placeholder={field.placeholder}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setDirectory(event.target.value);
                setProblem('');
              }}
            />
          </label>
        )}
        {problem && (
          <p className="field-error" role="alert">
            {problem}
          </p>
        )}
        {save.error && <ServiceFailure error={save.error} />}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {switchOn ? 'Save and switch on' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Single sign-on, laid out like People: a summary line and one table row per provider with its status, whether it shows on
 * the sign-in page, a switch and a Set up action. The server's own second-factor rules still apply after single sign-on.
 */
export function SsoTab({
  service,
  onNotice,
}: {
  service: AccessService;
  onNotice: (message: string) => void;
}) {
  const client = useQueryClient();
  const providers = useQuery<SsoProvider[], ServiceError>({
    queryKey: ['access-sso'],
    enabled: Boolean(service.sso),
    queryFn: ({ signal }) => service.sso!(signal),
  });
  const [editing, setEditing] = useState<{ provider: SsoProvider; switchOn: boolean } | null>(null);
  const toggle = useMutation<
    SsoProvider[],
    ServiceError,
    { provider: SsoProvider; enabled: boolean }
  >({
    mutationFn: ({ provider, enabled }) => service.saveSso!(provider.id, { enabled }),
    onSuccess: async (_, { provider, enabled }) => {
      await client.invalidateQueries({ queryKey: ['access-sso'] });
      onNotice(
        provider.name +
          ' sign-in turned ' +
          (enabled ? 'on. It now shows on the sign-in page.' : 'off.'),
      );
    },
  });
  if (providers.isPending) return <LoadingState label="Loading single sign-on…" />;
  if (providers.error)
    return (
      <ServiceFailure
        error={providers.error}
        onRetry={() => {
          void providers.refetch();
        }}
      />
    );
  const on = providers.data.filter((provider) => provider.ready).length;
  return (
    <div className="page-stack">
      <p className="muted" role="status">
        {on ? `${on} of ${providers.data.length} providers on` : 'No provider on'}
      </p>
      <div className="table-scroll">
        <table className="knowledge-table">
          <caption className="sr-only">Single sign-on providers</caption>
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">Status</th>
              <th scope="col">Client ID</th>
              <th scope="col">Sign-in page</th>
              <th scope="col">On</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {providers.data.map((provider) => {
              const complete =
                Boolean(provider.clientId) &&
                provider.secretSet &&
                (!directoryField[provider.id] || Boolean(provider.directory));
              return (
                <tr key={provider.id}>
                  <td>{provider.name}</td>
                  <td>{statusOf(provider)}</td>
                  <td>
                    {provider.clientId ? (
                      <code className="sso-client">{provider.clientId}</code>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{provider.ready ? 'Shown' : <span className="muted">Hidden</span>}</td>
                  <td>
                    <Switch
                      label={'Sign in with ' + provider.name}
                      checked={provider.enabled}
                      disabled={toggle.isPending}
                      onChange={(enabled) => {
                        // Not set up yet: the switch opens the setup, which switches the provider on when saved.
                        if (enabled && !complete) {
                          onNotice('');
                          setEditing({ provider, switchOn: true });
                          return;
                        }
                        toggle.mutate({ provider, enabled });
                      }}
                    />
                  </td>
                  <td>
                    <div className="table-actions">
                      <OverflowMenu
                        variant="ghost"
                        label={'Actions for ' + provider.name}
                        items={[
                          {
                            label: complete ? 'Edit setup' : 'Set up',
                            icon: <Edit20Regular aria-hidden="true" />,
                            onSelect: () => {
                              onNotice('');
                              setEditing({ provider, switchOn: false });
                            },
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {toggle.error && <ServiceFailure error={toggle.error} />}
      {editing && (
        <ConfigureDialog
          provider={editing.provider}
          switchOn={editing.switchOn}
          service={service}
          onClose={() => setEditing(null)}
          onNotice={onNotice}
        />
      )}
    </div>
  );
}
