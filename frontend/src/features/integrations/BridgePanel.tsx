import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Bridge } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { Switch } from '../../components/ui/Switch';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Chat20Regular, Link20Regular, PeopleTeam20Regular } from '../../components/ui/appIcons';
import { PluginNotice, PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';

type ChatApp = 'slack' | 'teams';
const apps: readonly ChatApp[] = ['slack', 'teams'];
const names: Record<ChatApp, string> = { slack: 'Slack', teams: 'Microsoft Teams' };
const howTo: Record<ChatApp, string> = {
  slack: 'Type /kb and a question in any channel.',
  teams: 'Mention @KnowledgeBridge with a question.',
};
const icons: Record<ChatApp, ReactNode> = {
  slack: <Chat20Regular aria-hidden="true" />,
  teams: <PeopleTeam20Regular aria-hidden="true" />,
};

/** The person's chat-app links and notification settings, with the calls that change them. */
function useBridge(service: ConnectorService) {
  const client = useQueryClient();
  const bridge = useQuery<Bridge, ServiceError>({
    queryKey: ['bridge'],
    queryFn: ({ signal }) => service.bridge(signal),
  });
  const update = (value: Bridge) => client.setQueryData(['bridge'], value);
  const link = useMutation<Bridge, ServiceError, string>({
    mutationFn: (code) => service.bridgeLink(code),
    onSuccess: update,
    retry: false,
  });
  const unlink = useMutation<Bridge, ServiceError, ChatApp>({
    mutationFn: (app) => service.bridgeUnlink(app),
    onSuccess: update,
    retry: false,
  });
  const settings = useMutation<Bridge, ServiceError, { mirrorSlack: boolean; url: string | null }>({
    mutationFn: (value) => service.bridgeSettings(value.mirrorSlack, value.url),
    onSuccess: update,
    retry: false,
  });
  return { bridge, link, unlink, settings };
}

const linkOf = (data: Bridge, app: ChatApp) => data.links.find((item) => item.provider === app);
const enabledOn = (data: Bridge, app: ChatApp) =>
  app === 'slack' ? data.slackEnabled : data.teamsEnabled;

/**
 * Channels › Chat apps: ask KnowledgeBridge from Slack or Teams with your own access. Linking uses a one-time code the chat
 * app shows, so nobody can act as you from chat.
 */
export function ChatAppsSection({ service, admin }: { service: ConnectorService; admin: boolean }) {
  const { bridge, link, unlink } = useBridge(service);
  const [code, setCode] = useState('');
  if (bridge.isPending) return <LoadingState label="Loading chat apps…" />;
  if (bridge.error)
    return (
      <ServiceFailure
        error={bridge.error}
        onRetry={() => {
          void bridge.refetch();
        }}
      />
    );
  const data = bridge.data;
  const anyOn = data.slackEnabled || data.teamsEnabled;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim() && !link.isPending) link.mutate(code.trim(), { onSuccess: () => setCode('') });
  };
  return (
    <PluginSection
      id="chat-apps"
      title="Chat apps"
      description="Ask from Slack or Microsoft Teams. Answers use your own access."
    >
      {!anyOn && (
        <PluginNotice title="Slack and Teams are off">
          {admin
            ? 'Set KB_SLACK_SIGNING_SECRET or KB_TEAMS_WEBHOOK_SECRET on the server, then restart it.'
            : 'Ask an administrator to turn on Slack or Teams.'}
        </PluginNotice>
      )}
      <PluginRows label="Chat apps">
        {apps.map((app) => {
          const linked = linkOf(data, app);
          const on = enabledOn(data, app);
          const hint = linked
            ? 'Linked' + (linked.displayName ? ' as ' + linked.displayName : '') + '. ' + howTo[app]
            : howTo[app];
          return (
            <PluginRow
              key={app}
              icon={icons[app]}
              title={names[app]}
              hint={hint}
              status={
                !on ? (
                  <StateChip tone="neutral">Off</StateChip>
                ) : linked ? (
                  <StateChip tone="good">Linked</StateChip>
                ) : (
                  <StateChip tone="warn">Not linked</StateChip>
                )
              }
            >
              {linked && (
                <Button
                  variant="secondary"
                  aria-label={'Unlink ' + names[app]}
                  busy={unlink.isPending && unlink.variables === app}
                  onClick={() => unlink.mutate(app)}
                >
                  Unlink
                </Button>
              )}
            </PluginRow>
          );
        })}
        <PluginRow
          icon={<Link20Regular aria-hidden="true" />}
          title="Link an account"
          hint="Send “link” to the app in Slack or Teams, then enter the code it replies with."
        >
          <form className="plugin-inline-form" onSubmit={submit}>
            <input
              aria-label="Link code"
              value={code}
              autoComplete="one-time-code"
              maxLength={9}
              placeholder="ABCD-2345"
              disabled={!anyOn}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
            <Button type="submit" busy={link.isPending} disabled={!anyOn || !code.trim()}>
              Link
            </Button>
          </form>
        </PluginRow>
      </PluginRows>
      {link.error && <ServiceFailure error={link.error} />}
      {unlink.error && <ServiceFailure error={unlink.error} />}
    </PluginSection>
  );
}

/** Why the Slack switch cannot be used yet, or what it does. */
function slackHint(data: Bridge, admin: boolean): string {
  if (!data.slackMirror)
    return admin ? 'Needs KB_SLACK_BOT_TOKEN on the server.' : 'Not available on this server.';
  if (!linkOf(data, 'slack')) return 'Link Slack under Chat apps first.';
  return 'Reminders and alerts arrive as Slack direct messages.';
}

/** The Teams row's control: the saved state with Stop, or a field for the Workflows URL with Save. */
function TeamsControl({
  data,
  settings,
}: {
  data: Bridge;
  settings: ReturnType<typeof useBridge>['settings'];
}) {
  const [url, setUrl] = useState('');
  if (data.settings.teamsWorkflow) {
    return (
      <Button
        variant="secondary"
        disabled={settings.isPending}
        onClick={() => settings.mutate({ mirrorSlack: data.settings.mirrorSlack, url: '' })}
      >
        Stop
      </Button>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim() && !settings.isPending) {
      settings.mutate(
        { mirrorSlack: data.settings.mirrorSlack, url: url.trim() },
        { onSuccess: () => setUrl('') },
      );
    }
  };
  return (
    <form className="plugin-inline-form" onSubmit={submit}>
      <input
        aria-label="Teams Workflows URL"
        type="url"
        value={url}
        autoComplete="off"
        placeholder="https://…logic.azure.com/…"
        onChange={(event) => setUrl(event.target.value)}
      />
      <Button type="submit" busy={settings.isPending} disabled={!url.trim()}>
        Save
      </Button>
    </form>
  );
}

/** Channels › Notifications: send this person's reminders and alerts to Slack or a Teams chat as well. */
export function NotificationsSection({
  service,
  admin,
}: {
  service: ConnectorService;
  admin: boolean;
}) {
  const { bridge, settings } = useBridge(service);
  if (bridge.isPending) return <LoadingState label="Loading notification settings…" />;
  if (bridge.error)
    return (
      <ServiceFailure
        error={bridge.error}
        onRetry={() => {
          void bridge.refetch();
        }}
      />
    );
  const data = bridge.data;
  const slackReady = data.slackMirror && Boolean(linkOf(data, 'slack'));
  const slackOn = data.settings.mirrorSlack && slackReady;
  const teamsOn = data.settings.teamsWorkflow;
  return (
    <PluginSection
      id="chat-notifications"
      title="Notifications"
      description="Get your reminders and alerts in chat as well as in KnowledgeBridge."
    >
      <PluginRows label="Notification channels">
        <PluginRow
          icon={<Chat20Regular aria-hidden="true" />}
          title="Slack"
          hint={slackHint(data, admin)}
          status={
            <StateChip tone={slackOn ? 'good' : 'neutral'}>{slackOn ? 'On' : 'Off'}</StateChip>
          }
        >
          <Switch
            label="Send my notifications to Slack"
            checked={slackOn}
            disabled={!slackReady || settings.isPending}
            onChange={(mirrorSlack) => settings.mutate({ mirrorSlack, url: null })}
          />
        </PluginRow>
        <PluginRow
          icon={<PeopleTeam20Regular aria-hidden="true" />}
          title="Microsoft Teams"
          hint={
            teamsOn
              ? 'Posting to your saved Workflows URL. It is stored encrypted.'
              : 'In Teams, add the Workflows template “Post to a chat when a webhook request is received”, then paste its URL.'
          }
          status={
            <StateChip tone={teamsOn ? 'good' : 'neutral'}>{teamsOn ? 'On' : 'Off'}</StateChip>
          }
        >
          <TeamsControl data={data} settings={settings} />
        </PluginRow>
      </PluginRows>
      {settings.error && <ServiceFailure error={settings.error} />}
    </PluginSection>
  );
}
