/**
 * Ways to fill in a plugin's API connection without knowing JSON pointers: ready templates for common JSON list APIs, and
 * an import that reads an OpenAPI (3.x) or Swagger (2.0) document and proposes each GET operation that returns a list.
 * Everything filled in stays editable; the server checks it again (https, public host, field syntax).
 */
export interface ApiFields {
  listUrl: string;
  itemsPointer: string;
  idField: string;
  titleField: string;
  textField: string;
  versionField: string;
  nextPointer: string;
  authHeader: string;
}

/** A template: what it reads, and the fields with placeholders such as YOUR-SITE to replace. */
export interface ApiTemplate {
  id: string;
  label: string;
  hint: string;
  fields: ApiFields;
}

/** Common JSON list APIs; each needs its placeholders replaced and, for most, a key. Check the provider's docs. */
export const apiTemplates: readonly ApiTemplate[] = [
  {
    id: 'jira',
    label: 'Jira Cloud issues',
    hint: 'Key: "Basic " + base64 of email:API-TOKEN. Change the JQL to pick issues.',
    fields: {
      listUrl:
        'https://YOUR-SITE.atlassian.net/rest/api/3/search/jql?jql=order%20by%20updated&maxResults=100' +
        '&fields=summary,updated&expand=renderedFields',
      itemsPointer: '/issues',
      idField: 'id',
      titleField: '/fields/summary',
      textField: '/renderedFields/description',
      versionField: '/fields/updated',
      nextPointer: '',
      authHeader: 'Authorization',
    },
  },
  {
    id: 'wordpress',
    label: 'WordPress posts',
    hint: 'Public posts need no key.',
    fields: {
      listUrl: 'https://YOUR-SITE/wp-json/wp/v2/posts?per_page=100',
      itemsPointer: '',
      idField: 'id',
      titleField: '/title/rendered',
      textField: '/content/rendered',
      versionField: 'modified',
      nextPointer: '',
      authHeader: 'Authorization',
    },
  },
  {
    id: 'sharepoint-list',
    label: 'SharePoint list items (Microsoft Graph)',
    hint: 'Key: "Bearer " + a Graph access token with Sites.Read.All. Tokens expire, so this suits tests; the built-in Teams plugin signs in for you.',
    fields: {
      listUrl: 'https://graph.microsoft.com/v1.0/sites/SITE-ID/lists/LIST-ID/items?expand=fields',
      itemsPointer: '/value',
      idField: 'id',
      titleField: '/fields/Title',
      textField: '/fields/Body',
      versionField: 'lastModifiedDateTime',
      nextPointer: '/@odata.nextLink',
      authHeader: 'Authorization',
    },
  },
];

/** One GET operation of an imported API that returns a list, ready to use. */
export interface ApiOperation {
  label: string;
  fields: ApiFields;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Follows a local "#/components/schemas/X" (or "#/definitions/X") reference, at most a few levels deep. */
function resolve(spec: Json, schema: unknown, depth = 0): Json | null {
  if (!isObject(schema) || depth > 6) return null;
  const ref = schema['$ref'];
  if (typeof ref !== 'string') return schema;
  if (!ref.startsWith('#/')) return null;
  let node: unknown = spec;
  for (const part of ref.slice(2).split('/'))
    node = isObject(node) ? node[part.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
  return resolve(spec, node, depth + 1);
}

const pick = (names: string[], wanted: string[]) =>
  wanted.find((name) => names.includes(name)) ?? '';

/** The list inside a response: the response itself, or its first array property (its pointer is returned too). */
function listOf(spec: Json, schema: Json | null): { pointer: string; item: Json | null } | null {
  if (!schema) return null;
  if (schema.type === 'array') return { pointer: '', item: resolve(spec, schema.items) };
  const properties = isObject(schema.properties) ? schema.properties : {};
  for (const [name, value] of Object.entries(properties)) {
    const property = resolve(spec, value);
    if (property?.type === 'array')
      return { pointer: '/' + name, item: resolve(spec, property.items) };
  }
  return null;
}

function baseUrl(spec: Json): string {
  const servers = Array.isArray(spec.servers) ? spec.servers : [];
  const first = servers.find(isObject);
  if (first && typeof first.url === 'string') return first.url.replace(/\/+$/, '');
  if (typeof spec.host === 'string') {
    const schemes = Array.isArray(spec.schemes) ? spec.schemes : [];
    const scheme = schemes.includes('https') || !schemes.length ? 'https' : String(schemes[0]);
    return (
      scheme +
      '://' +
      spec.host +
      (typeof spec.basePath === 'string' ? spec.basePath : '').replace(/\/+$/, '')
    );
  }
  return '';
}

/**
 * The GET operations of an OpenAPI 3 or Swagger 2 document that return a list, best first (those with a text field).
 * Throws an Error with a plain message when the text is not such a document. Reads at most 300 operations.
 */
export function importOpenApi(text: string): ApiOperation[] {
  let spec: unknown;
  try {
    spec = JSON.parse(text);
  } catch {
    throw new Error('Paste the API description as JSON (OpenAPI 3 or Swagger 2).');
  }
  if (!isObject(spec) || !isObject(spec.paths) || !(spec.openapi || spec.swagger)) {
    throw new Error('This is not an OpenAPI or Swagger document.');
  }
  const doc = spec;
  const base = baseUrl(doc);
  const found: Array<ApiOperation & { rank: number }> = [];
  for (const [path, item] of Object.entries(doc.paths as Json).slice(0, 300)) {
    const get = isObject(item) && isObject(item.get) ? item.get : null;
    if (!get || path.includes('{')) continue;
    const responses = isObject(get.responses) ? get.responses : {};
    const ok = resolve(doc, responses['200'] ?? responses['201']);
    const content = ok && isObject(ok.content) ? ok.content : null;
    const media = content ? (content['application/json'] ?? Object.values(content)[0]) : null;
    const schema = resolve(doc, isObject(media) ? media.schema : ok?.schema);
    const list = listOf(doc, schema);
    if (!list) continue;
    const names =
      list.item && isObject(list.item.properties) ? Object.keys(list.item.properties) : [];
    const textField = pick(names, [
      'body',
      'content',
      'description',
      'text',
      'html',
      'markdown',
      'summary',
    ]);
    const fields: ApiFields = {
      listUrl: base + path,
      itemsPointer: list.pointer,
      idField: pick(names, ['id', 'key', 'uuid', 'slug']) || 'id',
      titleField: pick(names, ['title', 'name', 'subject', 'summary']) || 'title',
      textField: textField || 'body',
      versionField: pick(names, [
        'updated_at',
        'updatedAt',
        'modified',
        'lastModified',
        'version',
        'etag',
      ]),
      nextPointer: '',
      authHeader: 'Authorization',
    };
    const summary =
      typeof get.summary === 'string'
        ? get.summary
        : typeof get.operationId === 'string'
          ? get.operationId
          : '';
    found.push({
      label: 'GET ' + path + (summary ? ' · ' + summary : ''),
      fields,
      rank: textField ? 0 : 1,
    });
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ label, fields }) => ({ label, fields }));
}
