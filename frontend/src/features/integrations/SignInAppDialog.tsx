import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/ui/Dialog';
import { LoadingState } from '../../components/ui/Feedback';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import type { Integration, SignInApp, SignInAppInput } from '../../services/integrationService';
import { useServices } from '../../services/ServicesProvider';
import { CopyValue } from './pluginLayout';

/** Where an administrator registers each provider's app, and what the provider calls the two values. */
const registerAt: Record<string, { url: string; place: string }> = {
  microsoft: {
    url: 'https://entra.microsoft.com',
    place: 'Microsoft Entra admin center › App registrations',
  },
  google: {
    url: 'https://console.cloud.google.com/apis/credentials',
    place: 'Google Cloud console › Credentials',
  },
  github: {
    url: 'https://github.com/settings/developers',
    place: 'GitHub › Settings › Developer settings › OAuth Apps',
  },
  slack: { url: 'https://api.slack.com/apps', place: 'Slack API › Your Apps' },
  atlassian: {
    url: 'https://developer.atlassian.com/console/myapps/',
    place: 'Atlassian developer console',
  },
};

/** The plugin names a registration serves, as a phrase ("Teams, Outlook and OneDrive"). */
function pluginNames(app: SignInApp, items: ReadonlyArray<Integration>) {
  const names = app.plugins.map((id) => items.find((item) => item.provider === id)?.name ?? id);
  return names.length > 1
    ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
    : (names[0] ?? '');
}

/**
 * Set up sign-in for a built-in plugin: the administrator registers an app with the provider (the callback addresses to
 * enter there are shown with Copy buttons), then pastes its client ID and secret. The server stores the secret encrypted,
 * never returns it, and every plugin that shares the registration (Teams, Outlook and OneDrive, for example) becomes ready.
 */
export function SignInAppDialog({
  item,
  items,
  onClose,
  onSaved,
}: {
  item: Integration;
  items: ReadonlyArray<Integration>;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { integrations } = useServices();
  const client = useQueryClient();
  const apps = useQuery<SignInApp[], ServiceError>({
    queryKey: ['plugin-signin-apps'],
    enabled: Boolean(integrations?.signInApps),
    queryFn: ({ signal }) =>
      integrations?.signInApps ? integrations.signInApps(signal) : Promise.resolve([]),
  });
  const app = apps.data?.find((entry) => entry.plugins.includes(item.provider));
  const settle = async (list: SignInApp[], message: string) => {
    client.setQueryData(['plugin-signin-apps'], list);
    await client.invalidateQueries({ queryKey: ['integrations'] });
    onSaved(message);
  };
  const save = useMutation<SignInApp[], ServiceError, { id: string; value: SignInAppInput }>({
    mutationFn: ({ id, value }) =>
      integrations?.saveSignInApp
        ? integrations.saveSignInApp(id, value)
        : Promise.reject(new Error('unavailable')),
    onSuccess: (list) =>
      settle(
        list,
        (app?.name ?? 'The') + ' sign-in app is saved. People can now connect their accounts.',
      ),
  });
  const remove = useMutation<SignInApp[], ServiceError, string>({
    mutationFn: (id) =>
      integrations?.removeSignInApp
        ? integrations.removeSignInApp(id)
        : Promise.reject(new Error('unavailable')),
    onSuccess: (list) => settle(list, (app?.name ?? 'The') + ' sign-in app is removed.'),
  });
  const busy = save.isPending || remove.isPending;
  return (
    <Dialog
      open
      title={'Set up sign-in for ' + item.name}
      busy={busy}
      onClose={onClose}
      className="signin-app-dialog"
      description="People connect their own accounts through an app your organization registers with the provider."
    >
      {apps.isPending ? (
        <LoadingState label="Loading sign-in apps…" />
      ) : apps.error ? (
        <ServiceFailure
          error={apps.error}
          onRetry={() => {
            void apps.refetch();
          }}
        />
      ) : !app ? (
        <p className="muted">This plugin does not use a sign-in app.</p>
      ) : (
        <SignInAppForm
          key={app.id}
          app={app}
          serves={pluginNames(app, items)}
          busy={busy}
          error={save.error ?? remove.error}
          onSave={(value) => save.mutate({ id: app.id, value })}
          onRemove={() => remove.mutate(app.id)}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

/** The registration steps and the form; the secret field is empty and, once one is stored, optional. */
function SignInAppForm({
  app,
  serves,
  busy,
  error,
  onSave,
  onRemove,
  onClose,
}: {
  app: SignInApp;
  serves: string;
  busy: boolean;
  error: ServiceError | null;
  onSave: (value: SignInAppInput) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState(app.clientId);
  const [secret, setSecret] = useState('');
  const [directory, setDirectory] = useState(app.directory);
  const microsoft = app.id === 'microsoft';
  const where = registerAt[app.id];
  const stored = app.clientId !== '' && app.secretSet;
  return (
    <form
      className="signin-app-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          clientId: clientId.trim(),
          clientSecret: secret.trim(),
          ...(microsoft ? { directory: directory.trim() } : {}),
        });
      }}
    >
      <ol className="signin-app-steps">
        <li>
          Register an app in{' '}
          {where ? (
            <a className="text-link" href={where.url} target="_blank" rel="noopener noreferrer">
              {where.place}
            </a>
          ) : (
            app.name
          )}
          . One app serves {serves}.
        </li>
        <li>
          Add {app.redirectUris.length === 1 ? 'this redirect address' : 'these redirect addresses'}
          :
          <div className="signin-app-uris">
            {app.redirectUris.map((uri) => (
              <CopyValue key={uri} value={uri} label="redirect address" />
            ))}
          </div>
        </li>
        <li>Paste the app's client ID and secret below.</li>
      </ol>
      {app.serverSettings && !stored && (
        <p className="muted">
          The server settings already provide this app. A registration saved here replaces it.
        </p>
      )}
      <div className="form-field">
        <label htmlFor="signin-app-id">Client ID</label>
        <input
          id="signin-app-id"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          value={clientId}
          disabled={busy}
          onChange={(event) => setClientId(event.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="signin-app-secret">Client secret</label>
        <PasswordInput
          id="signin-app-secret"
          autoComplete="off"
          spellCheck={false}
          maxLength={500}
          value={secret}
          disabled={busy}
          placeholder={app.secretSet ? 'Saved. Leave blank to keep it.' : ''}
          onChange={(event) => setSecret(event.target.value)}
        />
        <small className="muted">Stored encrypted and never shown again.</small>
      </div>
      {microsoft && (
        <div className="form-field">
          <label htmlFor="signin-app-directory">Directory (tenant) ID or domain</label>
          <input
            id="signin-app-directory"
            autoComplete="off"
            spellCheck={false}
            maxLength={253}
            value={directory}
            disabled={busy}
            placeholder="organizations"
            onChange={(event) => setDirectory(event.target.value)}
          />
          <small className="muted">
            Required for an app registered for your organization only. Leave blank for a
            multi-tenant app.
          </small>
        </div>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error.message}
        </p>
      )}
      <div className="dialog-actions">
        {stored && (
          <Button variant="ghost" className="destructive-action" disabled={busy} onClick={onRemove}>
            Remove app
          </Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          busy={busy}
          disabled={!clientId.trim() || (!app.secretSet && !secret.trim())}
        >
          Save
        </Button>
      </div>
    </form>
  );
}
