import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionConfirmDialog, Button, MultiSelect } from '../../components/primitives';
import { Alert20Regular } from '../../components/ui/appIcons';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import { webhookEvents } from '../../services/webhookService';
import type { CreatedWebhook, Webhook, WebhookService } from '../../services/webhookService';
import { CopyButton, PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';
import type { ChipTone } from './pluginLayout';

const queryKey = ['admin-webhooks'];
const about =
  'Tell another system the moment a document is ready, fails, or a question goes unanswered. ' +
  'Each delivery is a signed JSON POST, retried up to three times.';
const eventLabel = new Map<string, string>(
  webhookEvents.map((event) => [event.value, event.label]),
);

/** How the last delivery went, in a word, and the tone of its chip. */
export function deliveryState(hook: Webhook): { tone: ChipTone; label: string } {
  if (!hook.enabled) return { tone: 'neutral', label: 'Paused' };
  if (hook.lastStatus === null) return { tone: 'neutral', label: 'Not sent yet' };
  if (hook.consecutiveFailures > 0) {
    return { tone: 'bad', label: `Failing (${hook.consecutiveFailures})` };
  }
  return { tone: 'good', label: 'Delivering' };
}

/** What an endpoint's answer to a test means, in plain words. */
export function testOutcome(status: string): string {
  if (/^2\d\d$/.test(status)) return `Delivered. The endpoint answered ${status}.`;
  if (status.startsWith('http-')) return `Not accepted. The endpoint answered ${status.slice(5)}.`;
  if (status === 'unreachable') return 'Not delivered. The endpoint could not be reached.';
  return `Not delivered (${status}).`;
}

function rowHint(hook: Webhook): string {
  const events = hook.events.map((event) => eventLabel.get(event) ?? event).join(', ');
  const last = hook.lastDeliveredAt
    ? ' · last sent ' + new Date(hook.lastDeliveredAt).toLocaleString()
    : '';
  return `${hook.url} · ${events}${last}`;
}

/** One webhook: where it posts, what it sends, how the last delivery went, and Send test and Remove. */
function WebhookRow({
  hook,
  testing,
  onTest,
  onRemove,
}: {
  hook: Webhook;
  testing: boolean;
  onTest: () => void;
  onRemove: () => void;
}) {
  const state = deliveryState(hook);
  return (
    <PluginRow
      icon={<Alert20Regular aria-hidden="true" />}
      title={hook.name}
      hint={rowHint(hook)}
      status={<StateChip tone={state.tone}>{state.label}</StateChip>}
    >
      <Button
        variant="secondary"
        aria-label={'Send a test to ' + hook.name}
        busy={testing}
        onClick={onTest}
      >
        Send test
      </Button>
      <Button
        variant="secondary"
        className="destructive-action"
        aria-label={'Remove ' + hook.name}
        onClick={onRemove}
      >
        Remove
      </Button>
    </PluginRow>
  );
}

/** The webhook just added and its signing secret, shown this once. */
function CreatedSecret({ created, onDone }: { created: CreatedWebhook; onDone: () => void }) {
  return (
    <div role="status" className="success-notice token-created">
      <p>
        Copy the signing secret for {created.webhook.name} now. It is not shown again. The receiver
        uses it to check each delivery&apos;s <code>KB-Signature</code> header.
      </p>
      <p className="token-secret">{created.secret}</p>
      <div className="page-actions">
        <CopyButton text={created.secret} label="Copy secret" />
        <Button variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}

/** The form that adds a webhook: a name, a public https address and the events to send. */
function AddWebhook({
  service,
  onAdded,
}: {
  service: WebhookService;
  onAdded: (created: CreatedWebhook) => void;
}) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>(['answer.gap']);
  const create = useMutation<CreatedWebhook, ServiceError, void>({
    mutationFn: () => service.create({ name, url, events }),
    retry: false,
    onSuccess: (created) => {
      setName('');
      setUrl('');
      onAdded(created);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  };
  return (
    <>
      <PluginRows label="New webhook">
        <PluginRow
          icon={<Alert20Regular aria-hidden="true" />}
          title="New webhook"
          hint="Its address must be public and start with https://."
        >
          <form className="plugin-inline-form" onSubmit={submit}>
            <input
              aria-label="Webhook name"
              value={name}
              maxLength={120}
              placeholder="Support desk"
              onChange={(event) => setName(event.target.value)}
            />
            <input
              aria-label="Endpoint address"
              type="url"
              inputMode="url"
              value={url}
              maxLength={2000}
              placeholder="https://example.com/hooks/kb"
              onChange={(event) => setUrl(event.target.value)}
            />
            <MultiSelect
              label="Events"
              values={events}
              onChange={setEvents}
              empty="No event"
              options={webhookEvents}
            />
            <Button type="submit" busy={create.isPending} disabled={!name.trim() || !url.trim()}>
              Add webhook
            </Button>
          </form>
        </PluginRow>
      </PluginRows>
      {create.error && <ServiceFailure error={create.error} />}
    </>
  );
}

/**
 * Developers › Webhooks (administrators): add an endpoint, see whether deliveries arrive, send a signed test and
 * remove it. Each delivery is a signed JSON POST; the secret is shown once, when the webhook is added.
 */
export function WebhooksSection({ service }: { service: WebhookService }) {
  const client = useQueryClient();
  const hooks = useQuery<Webhook[], ServiceError>({
    queryKey,
    queryFn: ({ signal }) => service.list(signal),
  });
  const [created, setCreated] = useState<CreatedWebhook | null>(null);
  const [removing, setRemoving] = useState<Webhook | null>(null);
  const [tested, setTested] = useState<{ id: string; status: string } | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey });
  const test = useMutation<string, ServiceError, string>({
    mutationFn: (id) => service.test(id),
    retry: false,
    onSuccess: async (status, id) => {
      setTested({ id, status });
      await refresh();
    },
  });
  const remove = useMutation<void, ServiceError, string>({
    mutationFn: (id) => service.remove(id),
    retry: false,
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });
  return (
    <PluginSection id="dev-webhooks" title="Webhooks" description={about}>
      {created && <CreatedSecret created={created} onDone={() => setCreated(null)} />}
      <AddWebhook
        service={service}
        onAdded={(value) => {
          setCreated(value);
          void refresh();
        }}
      />
      <h3 className="plugin-subheading">Your webhooks</h3>
      {hooks.isPending ? (
        <LoadingState label="Loading webhooks…" />
      ) : hooks.error ? (
        <ServiceFailure error={hooks.error} onRetry={() => void hooks.refetch()} />
      ) : hooks.data.length === 0 ? (
        <p className="empty-state">No webhooks yet.</p>
      ) : (
        <PluginRows label="Your webhooks">
          {hooks.data.map((hook) => (
            <WebhookRow
              key={hook.id}
              hook={hook}
              testing={test.isPending && test.variables === hook.id}
              onTest={() => test.mutate(hook.id)}
              onRemove={() => {
                remove.reset();
                setRemoving(hook);
              }}
            />
          ))}
        </PluginRows>
      )}
      {tested && (
        <p role="status" className="muted">
          {(hooks.data?.find((hook) => hook.id === tested.id)?.name ?? 'Webhook') + ': '}
          {testOutcome(tested.status)}
        </p>
      )}
      {test.error && <ServiceFailure error={test.error} />}
      <ActionConfirmDialog
        open={removing !== null}
        title="Remove webhook?"
        subject={removing?.name ?? ''}
        description="Its endpoint stops receiving events at once. This cannot be undone."
        confirmLabel="Remove"
        busy={remove.isPending}
        error={remove.error && <ServiceFailure error={remove.error} />}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id);
        }}
      />
    </PluginSection>
  );
}
