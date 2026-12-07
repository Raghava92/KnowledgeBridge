import { apiTemplates } from './pluginApi';
import type { ApiFields } from './pluginApi';

/**
 * How a plugin's API key is sent. The person types plain values (an email and an API token, say) and the header value is
 * built here, so nobody has to Base64-encode anything by hand. "header" sends what was typed as it is.
 */
export type KeyMethod = 'basic-email-token' | 'bearer' | 'header' | 'none';
/** The choices of {@link KeyMethod}, in the order the form lists them. */
export const keyMethods: ReadonlyArray<{ value: KeyMethod; label: string }> = [
  { value: 'bearer', label: 'Token' },
  { value: 'basic-email-token', label: 'Email and API token' },
  { value: 'header', label: 'Header value as typed' },
  { value: 'none', label: 'No key' },
];

/** A word in a preset's addresses that the person replaces, such as the site name in your-company.atlassian.net. */
export interface PresetPart {
  token: string;
  label: string;
  placeholder: string;
  hint?: string;
}

/**
 * A ready plugin for a common workplace app: its name and home page, an API connection (a JSON list read into Knowledge)
 * and/or an MCP server, the parts of the addresses to fill in, and how its key is made. {@code note} says plainly what
 * the preset cannot do (for example a provider whose MCP server only accepts its own sign-in).
 */
export interface PluginPreset {
  id: string;
  name: string;
  homepage: string;
  description: string;
  parts: PresetPart[];
  auth: KeyMethod;
  keyHelp: string;
  keyLink?: string;
  api?: ApiFields;
  mcp?: { url: string };
  active: 'api' | 'mcp';
  note?: string;
}

const template = (id: string): ApiFields => {
  const found = apiTemplates.find((entry) => entry.id === id);
  if (!found) throw new Error('Unknown API template ' + id);
  return found.fields;
};

const atlassianSite: PresetPart = {
  token: 'YOUR-SITE',
  label: 'Atlassian site',
  placeholder: 'your-company',
  hint: 'The first part of your-company.atlassian.net.',
};
const atlassianKey = 'Use your Atlassian email and an API token.';
const researchTopic: PresetPart = {
  token: 'YOUR-TOPIC',
  label: 'Topic',
  placeholder: 'finance',
  hint: 'A word to search for, such as finance or medical. Use + between words.',
};

/** Presets for common workplace apps. Each was written from the provider's public API documentation; check it before use. */
export const pluginPresets: readonly PluginPreset[] = [
  {
    id: 'jira',
    name: 'Jira',
    homepage: 'https://YOUR-SITE.atlassian.net',
    description: 'Issues from Jira Cloud: summaries and descriptions.',
    parts: [atlassianSite],
    auth: 'basic-email-token',
    keyHelp: atlassianKey,
    keyLink: 'https://id.atlassian.com/manage-profile/security/api-tokens',
    api: template('jira'),
    active: 'api',
    note: 'To pick other issues, change the JQL in the list URL under the API connection.',
  },
  {
    id: 'confluence-cloud',
    name: 'Confluence pages',
    homepage: 'https://YOUR-SITE.atlassian.net/wiki',
    description: 'Pages from Confluence Cloud, read with an API token.',
    parts: [atlassianSite],
    auth: 'basic-email-token',
    keyHelp: atlassianKey,
    keyLink: 'https://id.atlassian.com/manage-profile/security/api-tokens',
    active: 'api',
    api: {
      listUrl: 'https://YOUR-SITE.atlassian.net/wiki/api/v2/pages?body-format=storage&limit=100',
      itemsPointer: '/results',
      idField: 'id',
      titleField: 'title',
      textField: '/body/storage/value',
      versionField: '/version/number',
      nextPointer: '/_links/next',
      authHeader: 'Authorization',
    },
  },
  {
    id: 'atlassian-mcp',
    name: 'Atlassian',
    homepage: 'https://www.atlassian.com',
    description: 'Jira and Confluence tools the assistant can call.',
    parts: [],
    auth: 'bearer',
    keyHelp: 'A token, if your server accepts one.',
    mcp: { url: 'https://mcp.atlassian.com/v1/mcp' },
    active: 'mcp',
    note:
      'Atlassian’s hosted MCP server asks people to sign in with Atlassian (OAuth); a token alone may be refused. ' +
      'The Jira and Confluence pages presets work with an API token today.',
  },
  {
    id: 'asana',
    name: 'Asana tasks',
    homepage: 'https://app.asana.com',
    description: 'Tasks of one Asana project: names and notes.',
    active: 'api',
    auth: 'bearer',
    parts: [
      {
        token: 'PROJECT-ID',
        label: 'Project id',
        placeholder: '1200000000000000',
        hint: 'The long number in the project’s address.',
      },
    ],
    keyHelp: 'Use a personal access token (Asana › Settings › Apps › Developer apps).',
    keyLink: 'https://app.asana.com/0/my-apps',
    api: {
      listUrl:
        'https://app.asana.com/api/1.0/tasks?project=PROJECT-ID&limit=100&opt_fields=name,notes,modified_at',
      itemsPointer: '/data',
      idField: 'gid',
      titleField: 'name',
      textField: 'notes',
      versionField: 'modified_at',
      nextPointer: '/next_page/uri',
      authHeader: 'Authorization',
    },
  },
  {
    id: 'wordpress',
    name: 'WordPress',
    homepage: 'https://YOUR-SITE',
    description: 'Published posts of a WordPress site.',
    active: 'api',
    api: template('wordpress'),
    auth: 'none',
    parts: [{ token: 'YOUR-SITE', label: 'Site address', placeholder: 'blog.example.com' }],
    keyHelp: 'Public posts need no key.',
  },
  {
    id: 'sharepoint-list',
    name: 'SharePoint list',
    homepage: 'https://www.microsoft.com/microsoft-365/sharepoint',
    description: 'Items of one SharePoint list.',
    active: 'api',
    api: template('sharepoint-list'),
    auth: 'bearer',
    parts: [
      { token: 'SITE-ID', label: 'Site id', placeholder: 'contoso.sharepoint.com,…' },
      { token: 'LIST-ID', label: 'List id', placeholder: '…' },
    ],
    keyHelp: 'A Microsoft Graph access token with Sites.Read.All.',
    note:
      'Graph tokens expire within hours. For documents, the built-in OneDrive and SharePoint plugin signs in for you' +
      ' and stays connected.',
  },
  {
    id: 'notion-mcp',
    name: 'Notion',
    homepage: 'https://www.notion.so',
    description: 'Notion pages and databases through MCP tools.',
    parts: [],
    auth: 'bearer',
    keyHelp: 'A token, if your server accepts one.',
    mcp: { url: 'https://mcp.notion.com/mcp' },
    active: 'mcp',
    note:
      'Notion’s hosted MCP server asks people to sign in with Notion (OAuth), so a token is refused there. ' +
      'Use the address of an MCP server that accepts a Notion integration token, such as one your team runs.',
  },
  {
    id: 'linear-mcp',
    name: 'Linear',
    homepage: 'https://linear.app',
    description: 'Linear issues and projects through MCP tools.',
    parts: [],
    auth: 'bearer',
    keyHelp: 'Use a Linear API key (Settings › Security and access › Personal API keys).',
    mcp: { url: 'https://mcp.linear.app/mcp' },
    active: 'mcp',
    note: 'Check Linear’s MCP documentation if the key is refused.',
  },
  {
    id: 'github-mcp',
    name: 'GitHub tools',
    homepage: 'https://github.com',
    description: 'Repositories, issues and pull requests as tools.',
    parts: [],
    auth: 'bearer',
    keyHelp: 'Use a fine-grained personal access token with read access.',
    keyLink: 'https://github.com/settings/personal-access-tokens',
    mcp: { url: 'https://api.githubcopilot.com/mcp/' },
    active: 'mcp',
  },
  {
    id: 'huggingface-datasets',
    name: 'Hugging Face datasets',
    homepage: 'https://huggingface.co/datasets',
    description:
      'Datasets on a topic, newest changes first, with their dataset card summaries. Each sync picks up updates.',
    active: 'api',
    auth: 'none',
    parts: [researchTopic],
    keyHelp:
      'Public datasets need no key. For private or gated ones, choose Token and use a Hugging Face read token.',
    keyLink: 'https://huggingface.co/settings/tokens',
    api: {
      listUrl:
        'https://huggingface.co/api/datasets?search=YOUR-TOPIC&sort=lastModified&direction=-1&limit=100&full=true',
      itemsPointer: '',
      idField: 'id',
      titleField: 'id',
      textField: 'description',
      versionField: 'sha',
      nextPointer: '',
      authHeader: 'Authorization',
    },
    note: 'Reads the 100 most recently changed datasets that match. Datasets without a card summary are skipped.',
  },
  {
    id: 'huggingface-papers',
    name: 'Hugging Face papers',
    homepage: 'https://huggingface.co/papers',
    description:
      'Daily AI research papers picked on Hugging Face: titles and abstracts. Each sync adds the new ones.',
    active: 'api',
    auth: 'none',
    parts: [],
    keyHelp: 'Public; no key needed.',
    api: {
      listUrl: 'https://huggingface.co/api/daily_papers?limit=100',
      itemsPointer: '',
      idField: '/paper/id',
      titleField: '/paper/title',
      textField: '/paper/summary',
      versionField: '/paper/publishedAt',
      nextPointer: '',
      authHeader: 'Authorization',
    },
  },
  {
    id: 'huggingface-mcp',
    name: 'Hugging Face Hub tools',
    homepage: 'https://huggingface.co',
    description: 'Search models, datasets, Spaces and papers as tools the assistant can call.',
    parts: [],
    auth: 'bearer',
    keyHelp: 'Use a Hugging Face read token.',
    keyLink: 'https://huggingface.co/settings/tokens',
    mcp: { url: 'https://huggingface.co/mcp' },
    active: 'mcp',
  },
  {
    id: 'kaggle-datasets',
    name: 'Kaggle datasets',
    homepage: 'https://www.kaggle.com/datasets',
    description:
      'Kaggle datasets on a topic, most recently updated first, with their subtitles. Each sync picks up updates.',
    active: 'api',
    auth: 'none',
    parts: [researchTopic],
    keyHelp: 'Public datasets need no key.',
    api: {
      listUrl: 'https://www.kaggle.com/api/v1/datasets/list?search=YOUR-TOPIC&sortBy=updated',
      itemsPointer: '',
      idField: 'ref',
      titleField: 'title',
      textField: 'subtitle',
      versionField: 'lastUpdated',
      nextPointer: '',
      authHeader: 'Authorization',
    },
    note: 'Reads the first 20 matching datasets. Datasets without a subtitle are skipped.',
  },
];

/** The values a person types for a key: an email (for Email and API token only), and a token or key. */
export type KeyValues = { user: string; secret: string };

/** The labels of the key fields a method asks for; null when it needs no key. */
export function keyLabels(method: KeyMethod): { user: string | null; secret: string } | null {
  if (method === 'basic-email-token') return { user: 'Email', secret: 'API token' };
  if (method === 'bearer') return { user: null, secret: 'Token' };
  if (method === 'header') return { user: null, secret: 'Header value' };
  return null;
}

function base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/** The header value made from what the person typed; empty until the needed values are filled in. */
export function buildKey(method: KeyMethod, values: KeyValues): string {
  const user = values.user.trim();
  const secret = values.secret.trim();
  if (!secret || (keyLabels(method)?.user && !user)) return '';
  if (method === 'basic-email-token') return 'Basic ' + base64(user + ':' + secret);
  if (method === 'bearer') return 'Bearer ' + secret;
  if (method === 'header') return secret;
  return '';
}

/** Words such as YOUR-SITE or PROJECT-ID that a template's addresses ask the person to replace. */
const placeholderPattern = /\b(?:YOUR-[A-Z]+|[A-Z]+-ID)\b/g;

/**
 * The parts still to fill in, found in the given addresses. A template whose address matches lends its labels and hints
 * (Atlassian site, Project id); any other placeholder is asked for by its own name. Empty once everything is filled in.
 */
export function partsToFill(
  addresses: readonly string[],
  presets: readonly PluginPreset[] = pluginPresets,
): PresetPart[] {
  const known = new Map<string, PresetPart>();
  for (const preset of presets) {
    const urls = [preset.homepage, preset.api?.listUrl ?? '', preset.mcp?.url ?? ''];
    if (addresses.some((address) => address && urls.includes(address)))
      for (const part of preset.parts) known.set(part.token, part);
  }
  const found = new Set(addresses.flatMap((address) => address.match(placeholderPattern) ?? []));
  return [...found].map(
    (token) =>
      known.get(token) ?? {
        token,
        placeholder: '',
        label: token
          .replace(/^YOUR-/, '')
          .replace(/-/g, ' ')
          .toLowerCase()
          .replace(/^./, (letter) => letter.toUpperCase()),
      },
  );
}

/** {@code text} with each part's placeholder replaced by what the person typed (the placeholder stays while it is empty). */
export function fillParts(
  text: string,
  parts: readonly PresetPart[],
  values: Readonly<Record<string, string>>,
): string {
  return parts.reduce((out, part) => {
    const value = (values[part.token] ?? '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    return value ? out.split(part.token).join(value) : out;
  }, text);
}
