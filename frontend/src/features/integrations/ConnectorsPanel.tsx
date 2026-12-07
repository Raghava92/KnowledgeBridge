import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { Connector, ConnectorTest } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { Button, Tabs } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { ItemIcon } from '../../components/ui/ItemIcon';
import {
  Braces20Regular,
  PlugConnected20Regular,
  Server20Regular,
  TaskListSquareLtr20Regular,
} from '../../components/ui/appIcons';
import { PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';
import { RestConnectorsSection } from './RestConnectors';
import { McpServersSection } from './McpServers';
import { ApprovalsSection } from './McpToolsPanel';

type Section = 'builtin' | 'rest' | 'mcp' | 'approvals';
const sections: ReadonlyArray<{ id: Section; label: string; icon: ReactNode }> = [
  { id: 'builtin', label: 'Built-in', icon: <PlugConnected20Regular aria-hidden="true" /> },
  { id: 'rest', label: 'REST / JSON', icon: <Braces20Regular aria-hidden="true" /> },
  { id: 'mcp', label: 'MCP servers', icon: <Server20Regular aria-hidden="true" /> },
  { id: 'approvals', label: 'Approvals', icon: <TaskListSquareLtr20Regular aria-hidden="true" /> },
];

/** A test result as one word, with the account or error code on hover. */
function TestChip({ result }: { result: ConnectorTest | undefined }) {
  if (!result) return null;
  if (result.ok)
    return (
      <StateChip tone="good" title={result.account ?? undefined}>
        Working
      </StateChip>
    );
  return result.code === 'not-connected' ? (
    <StateChip tone="warn">Not connected</StateChip>
  ) : (
    <StateChip tone="bad" title={result.code}>
      Failed
    </StateChip>
  );
}

/** Everything about one built-in connector, shown under its row: sign-in, scopes, sources, what it reads, sync and limits. */
function ConnectorDetails({ item }: { item: Connector }) {
  const facts: Array<[string, string]> = [
    [
      'Sign-in',
      item.auth === 'oauth2'
        ? 'Each person signs in with OAuth 2'
        : 'An API key saved on each connector',
    ],
    ...(item.scopes.length
      ? [['Permissions asked', item.scopes.join(', ')] as [string, string]]
      : []),
    ['Sources', item.sourceForms.join(' · ')],
    ['Reads', item.content.join(' · ')],
    ['Sync', item.sync],
    ['Access', item.permissions],
    ['Limits', item.limits],
  ];
  return (
    <div className="connector-details">
      <dl>
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <a className="text-link" href={item.docs} target="_blank" rel="noreferrer noopener">
        {item.name} API documentation
      </a>
    </div>
  );
}

/** Connectors › Built-in: the systems KnowledgeBridge reads out of the box, each with a test of your own connection. */
function CatalogSection({ service }: { service: ConnectorService }) {
  const catalog = useQuery<Connector[], ServiceError>({
    queryKey: ['connector-catalog'],
    queryFn: ({ signal }) => service.catalog(signal),
  });
  const [results, setResults] = useState<Record<string, ConnectorTest>>({});
  const [open, setOpen] = useState<string | null>(null);
  const test = useMutation<ConnectorTest, ServiceError, string>({
    mutationFn: (provider) => service.test(provider),
    retry: false,
    onSuccess: (value, provider) => setResults((current) => ({ ...current, [provider]: value })),
  });
  return (
    <PluginSection
      id="connector-catalog"
      title="Built-in connectors"
      description="What each built-in plugin reads and how it signs in. Switch them on and pick sources on the Plugins tab."
    >
      {catalog.isPending ? (
        <LoadingState label="Loading connectors…" />
      ) : catalog.error ? (
        <ServiceFailure
          error={catalog.error}
          onRetry={() => {
            void catalog.refetch();
          }}
        />
      ) : (
        <PluginRows label="Built-in connectors">
          {catalog.data.map((item) => {
            const shown = open === item.provider;
            return (
              <PluginRow
                key={item.provider}
                icon={<ItemIcon name={item.name} clues={[item.provider]} />}
                title={item.name}
                hint={
                  (item.auth === 'oauth2' ? 'OAuth 2' : 'API key') +
                  ' · Reads ' +
                  (item.content[0] ?? 'items') +
                  (item.content.length > 1 ? ' and more' : '')
                }
                status={<TestChip result={results[item.provider]} />}
                below={shown && <ConnectorDetails item={item} />}
              >
                {item.auth === 'oauth2' && (
                  <Button
                    variant="secondary"
                    aria-label={'Test my ' + item.name + ' connection'}
                    busy={test.isPending && test.variables === item.provider}
                    onClick={() => test.mutate(item.provider)}
                  >
                    Test
                  </Button>
                )}
                <Button
                  variant="ghost"
                  aria-expanded={shown}
                  aria-label={'Details of ' + item.name}
                  onClick={() => setOpen(shown ? null : item.provider)}
                >
                  {shown ? 'Hide' : 'Details'}
                </Button>
              </PluginRow>
            );
          })}
        </PluginRows>
      )}
      {test.error && <ServiceFailure error={test.error} />}
    </PluginSection>
  );
}

/**
 * Plugins › Connectors (administrators): the built-in connectors, REST / JSON readers, MCP servers and the tool calls
 * waiting for approval, each in its own sub-tab.
 */
export function ConnectorsPanel() {
  const { connectors } = useServices();
  const [section, setSection] = useState<Section>('builtin');
  if (!connectors)
    return <p className="empty-state">Connectors need a connected KnowledgeBridge server.</p>;
  return (
    <div className="plugin-tab">
      <Tabs label="Connector sections" tabs={sections} value={section} onChange={setSection} />
      {section === 'builtin' && <CatalogSection service={connectors} />}
      {section === 'rest' && <RestConnectorsSection service={connectors} />}
      {section === 'mcp' && <McpServersSection service={connectors} />}
      {section === 'approvals' && <ApprovalsSection service={connectors} />}
    </div>
  );
}
