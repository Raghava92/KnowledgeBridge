import { useState } from 'react';
import type { ReactNode } from 'react';
import { Tabs } from '../../components/primitives';
import { Link } from 'react-router-dom';
import {
  ArrowDownload20Regular,
  Bot20Regular,
  BotSparkle20Regular,
  Braces20Regular,
  Building20Regular,
  Code20Regular,
  CodeBlock20Regular,
  Desktop20Regular,
  Gauge20Regular,
  Globe20Regular,
  Key20Regular,
  Keyboard20Regular,
  Link20Regular,
  PeopleTeam20Regular,
  PlugConnected20Regular,
  Rocket20Regular,
  Settings20Regular,
  Wrench20Regular,
} from '../../components/ui/appIcons';
import type { DeveloperStatus } from '../../domain/media';
import {
  answerExample,
  endpoints,
  mcpFiles,
  mcpNotes,
  mcpSample,
  mcpTools,
  responses,
  sdkInstall,
  sdkLabels,
  sdkNotes,
  sdkSample,
} from './developerSamples';
import type { McpClient, Sdk } from './developerSamples';
import {
  CodeSample,
  CopyValue,
  PluginRow,
  PluginRows,
  PluginSection,
  StateChip,
} from './pluginLayout';

/** On or Off for a door, with the setting that turns it on when it is off. */
export function DoorChip({ on }: { on: boolean | undefined }) {
  if (on === undefined) return null;
  return <StateChip tone={on ? 'good' : 'neutral'}>{on ? 'On' : 'Off'}</StateChip>;
}

/** Developers › REST API: address, sign-in, format and limits, the endpoints, the error answers and one full example. */
export function RestApiSection({
  status,
  base,
}: {
  status: DeveloperStatus | undefined;
  base: string;
}) {
  return (
    <>
      <PluginSection
        id="dev-rest"
        title="REST API"
        description="JSON over HTTPS. Every call acts as the token's owner."
        action={
          <a
            className="button button-secondary"
            href="/api/v1/openapi.yaml"
            download="knowledgebridge-openapi.yaml"
          >
            <ArrowDownload20Regular aria-hidden="true" />
            OpenAPI contract
          </a>
        }
      >
        <PluginRows label="REST API settings">
          <PluginRow
            icon={<Globe20Regular aria-hidden="true" />}
            title="Base URL"
            status={<DoorChip on={status?.apiEnabled} />}
            hint={
              status?.apiEnabled === false
                ? 'Set KB_PUBLIC_API_ENABLED=true on the server, then restart it.'
                : 'Every path below starts here.'
            }
          >
            <CopyValue value={base + '/api/v1'} label="base URL" />
          </PluginRow>
          <PluginRow
            icon={<Key20Regular aria-hidden="true" />}
            title="Authentication"
            hint="A personal access token in the Authorization header."
          >
            <code>Authorization: Bearer $KB_TOKEN</code>
          </PluginRow>
          <PluginRow
            icon={<Braces20Regular aria-hidden="true" />}
            title="Format"
            hint="Requests and answers are JSON. Errors are JSON with one code."
          >
            <code>{'{ "error": "code" }'}</code>
          </PluginRow>
          <PluginRow
            icon={<Gauge20Regular aria-hidden="true" />}
            title="Rate limit"
            hint="Per person, across the REST API and MCP. Past it the API answers 429 with Retry-After."
          >
            <span>{(status?.perMinute ?? 60) + ' calls a minute'}</span>
          </PluginRow>
        </PluginRows>
      </PluginSection>
      <PluginSection id="dev-endpoints" title="Endpoints">
        <div className="table-scroll">
          <table className="knowledge-table dev-endpoints">
            <caption className="sr-only">REST endpoints</caption>
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Path</th>
                <th scope="col">Returns</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((item) => (
                <tr key={item.path}>
                  <td>
                    <span className="dev-method" data-method={item.method}>
                      {item.method}
                    </span>
                  </td>
                  <td>
                    <code>{item.path}</code>
                  </td>
                  <td>{item.returns}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="plugin-subheading">Errors</h3>
        <div className="table-scroll">
          <table className="knowledge-table dev-endpoints">
            <caption className="sr-only">Error answers</caption>
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">Code</th>
                <th scope="col">Meaning</th>
              </tr>
            </thead>
            <tbody>
              {responses.map(([code, name, meaning]) => (
                <tr key={code}>
                  <td>
                    <code>{code}</code>
                  </td>
                  <td>
                    <code>{name}</code>
                  </td>
                  <td>{meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PluginSection>
      <PluginSection
        id="dev-example"
        title="Example"
        description="Ask one question, then read the answer and its sources."
      >
        <CodeSample label="Request" code={sdkSample('curl', base)} />
        <CodeSample label="Response" code={answerExample} />
      </PluginSection>
    </>
  );
}

const languageTabs: ReadonlyArray<{ id: Sdk; label: string; icon: ReactNode }> = [
  { id: 'curl', label: 'cURL', icon: <Keyboard20Regular aria-hidden="true" /> },
  { id: 'javascript', label: 'JavaScript (npm)', icon: <Braces20Regular aria-hidden="true" /> },
  { id: 'python', label: 'Python', icon: <CodeBlock20Regular aria-hidden="true" /> },
  { id: 'java', label: 'Java', icon: <Code20Regular aria-hidden="true" /> },
  { id: 'rust', label: 'Rust', icon: <Settings20Regular aria-hidden="true" /> },
];

/** Developers › SDKs: a sample per language, with what it needs and how to install it. */
export function SdkSection({ base }: { base: string }) {
  const [sdk, setSdk] = useState<Sdk>('curl');
  const install = sdkInstall[sdk];
  return (
    <PluginSection
      id="dev-sdk"
      title="SDKs"
      description="Clients for the REST API. JavaScript and Python have typed clients in the repository's sdk folder."
    >
      <Tabs label="SDK language" value={sdk} onChange={setSdk} tabs={languageTabs} />
      <p className="muted">{sdkNotes[sdk]}</p>
      {install && <CodeSample label="Install" code={install} />}
      <CodeSample label={sdkLabels[sdk]} code={sdkSample(sdk, base)} />
    </PluginSection>
  );
}

const clientTabs: ReadonlyArray<{ id: McpClient; label: string; icon: ReactNode }> = [
  { id: 'claude', label: 'Claude Code', icon: <Bot20Regular aria-hidden="true" /> },
  { id: 'vscode', label: 'VS Code', icon: <Desktop20Regular aria-hidden="true" /> },
  { id: 'codex', label: 'Codex (OpenAI)', icon: <BotSparkle20Regular aria-hidden="true" /> },
  {
    id: 'antigravity',
    label: 'Antigravity (Google)',
    icon: <Rocket20Regular aria-hidden="true" />,
  },
];

/**
 * The business apps people already work in: Teams and Slack through Channels, and Microsoft Copilot Studio agents (which
 * reach Teams and Microsoft 365 Copilot) through this MCP server with an API key header.
 */
function BusinessApps({ base }: { base: string }) {
  return (
    <PluginSection
      id="dev-mcp-business"
      title="Business apps"
      description="Bring cited answers into the apps your teams use every day. Each person sees only what they can read."
    >
      <PluginRows label="Business apps">
        <PluginRow
          icon={<PeopleTeam20Regular aria-hidden="true" />}
          title="Microsoft Teams and Slack"
          hint="Ask in a chat and get cited answers, with each person's own access. Set up under Channels."
        >
          <Link className="button button-secondary" to="/plugins?action=chat">
            Open Channels
          </Link>
        </PluginRow>
        <PluginRow
          icon={<Building20Regular aria-hidden="true" />}
          title="Microsoft Copilot Studio"
          hint={
            'For agents in Teams and Microsoft 365 Copilot. In the agent, add a tool, choose Model Context Protocol, ' +
            'paste the endpoint, choose API key in a header named Authorization, and enter Bearer followed by the token.'
          }
        >
          <CopyValue value={base + '/mcp'} label="MCP endpoint for Copilot Studio" />
        </PluginRow>
      </PluginRows>
    </PluginSection>
  );
}

/** Developers › MCP: the endpoint and its tools, the business apps, and the settings for each developer tool. */
export function McpSection({
  status,
  base,
}: {
  status: DeveloperStatus | undefined;
  base: string;
}) {
  const [client, setClient] = useState<McpClient>('claude');
  return (
    <>
      <PluginSection
        id="dev-mcp"
        title="MCP server"
        description="Lets AI assistants search and ask your knowledge, with the same token and the same access as the REST API."
      >
        <PluginRows label="MCP settings">
          <PluginRow
            icon={<Link20Regular aria-hidden="true" />}
            title="Endpoint"
            status={<DoorChip on={status?.mcpEnabled} />}
            hint={
              status?.mcpEnabled === false
                ? 'Set KB_MCP_SERVER_ENABLED=true on the server, then restart it.'
                : 'Streamable HTTP, with the token in the Authorization header.'
            }
          >
            <CopyValue value={base + '/mcp'} label="MCP endpoint" />
          </PluginRow>
          {mcpTools.map(([name, purpose]) => (
            <PluginRow
              key={name}
              icon={<Wrench20Regular aria-hidden="true" />}
              title={<code>{name}</code>}
              hint={purpose}
            />
          ))}
        </PluginRows>
      </PluginSection>
      <BusinessApps base={base} />
      <PluginSection
        id="dev-mcp-clients"
        title="Developer tools"
        description="Store the token in KB_TOKEN first."
      >
        <Tabs label="MCP client" value={client} onChange={setClient} tabs={clientTabs} />
        <p className="muted">{mcpNotes[client]}</p>
        <CodeSample label={mcpFiles[client]} code={mcpSample(client, base)} />
      </PluginSection>
    </>
  );
}

/** The icon for each door on the Overview, so it matches its own sub-tab. */
export const doorIcons = {
  rest: <Globe20Regular aria-hidden="true" />,
  mcp: <PlugConnected20Regular aria-hidden="true" />,
};
