/**
 * Copy-ready samples for Plugins › Developers, filled in with this server's address. The token always comes from the
 * KB_TOKEN environment variable (or the client's own secret prompt), never from the page.
 */

/** The example question used in every sample. */
export const QUESTION = 'How many days of annual leave do new employees get?';

/** One REST endpoint: method, path, and what it returns. */
export type Endpoint = { method: 'GET' | 'POST'; path: string; returns: string };

/** The public REST API, as docs/api/openapi.yaml describes it. */
export const endpoints: readonly Endpoint[] = [
  { method: 'POST', path: '/api/v1/ask', returns: 'A cited answer to a question' },
  {
    method: 'GET',
    path: '/api/v1/search?q=…&limit=5',
    returns: 'The best passages, with item ids',
  },
  { method: 'GET', path: '/api/v1/items/{id}', returns: 'One item as Markdown' },
  { method: 'GET', path: '/api/v1/folders', returns: 'Folders the token owner can read' },
  { method: 'GET', path: '/api/v1/me', returns: 'The token owner, to check a token' },
];

/** The answers every endpoint can give besides success. */
export const responses: ReadonlyArray<readonly [status: string, code: string, meaning: string]> = [
  ['400', 'invalid-…', 'An input is empty or too long, such as invalid-question.'],
  ['401', 'unauthorized', 'The token is missing, revoked or expired.'],
  ['404', 'not-found', 'No such item, or the owner cannot read it.'],
  ['429', 'rate-limited', 'Too many calls. Wait the Retry-After seconds.'],
];

/** The MCP server's tools. */
export const mcpTools: ReadonlyArray<readonly [name: string, purpose: string]> = [
  ['ask_question', 'A cited answer to a question'],
  ['search_knowledge', 'Passages with item ids'],
  ['get_item', 'One item as Markdown'],
  ['list_folders', 'Folders the token owner can read'],
];

/** A language with a sample. JavaScript uses the typed client in sdk/typescript, which works from JavaScript and TypeScript. */
export type Sdk = 'curl' | 'javascript' | 'python' | 'java' | 'rust';
/** A developer tool with an MCP set-up sample. */
export type McpClient = 'claude' | 'vscode' | 'codex' | 'antigravity';

/** Where each MCP client keeps its settings, shown above its sample. */
export const mcpFiles: Record<McpClient, string> = {
  claude: 'Claude Code CLI',
  vscode: '.vscode/mcp.json',
  codex: '~/.codex/config.toml',
  antigravity: 'Antigravity mcp_config.json',
};

/** How to install each client; cURL and Java need nothing beyond the tool itself. */
export const sdkInstall: Record<Sdk, string | null> = {
  curl: null,
  javascript: 'npm install ./sdk/typescript',
  python: 'pip install ./sdk/python',
  java: null,
  rust: 'cargo add reqwest --features blocking,json\ncargo add serde_json',
};

/** The name each sample is shown under. */
export const sdkLabels: Record<Sdk, string> = {
  curl: 'Shell',
  javascript: 'JavaScript / TypeScript',
  python: 'Python',
  java: 'Java (AskKnowledgeBridge.java)',
  rust: 'Rust (src/main.rs)',
};

/** What each language uses, shown above its sample. */
export const sdkNotes: Record<Sdk, string> = {
  curl: 'No install needed. Any HTTP client works the same way.',
  javascript:
    'The typed client in sdk/typescript, for Node 18 or later. Works from JavaScript and TypeScript.',
  python: 'The client in sdk/python, for Python 3.9 or later, with no other dependencies.',
  java: 'A plain HttpClient call (Java 11 or later). For typed methods use the Java SDK in sdk/java (Java 17 or later).',
  rust: 'A plain reqwest call. For typed methods use the Rust SDK in sdk/rust (the knowledgebridge crate).',
};

/** The Java sample: one POST with the JDK's own HttpClient. */
function javaSample(url: string): string {
  return [
    'import java.net.URI;',
    'import java.net.http.HttpClient;',
    'import java.net.http.HttpRequest;',
    'import java.net.http.HttpResponse;',
    '',
    'public class AskKnowledgeBridge {',
    '  public static void main(String[] args) throws Exception {',
    `    String body = "{\\"question\\":\\"${QUESTION}\\"}";`,
    `    HttpRequest request = HttpRequest.newBuilder(URI.create("${url}"))`,
    '        .header("Authorization", "Bearer " + System.getenv("KB_TOKEN"))',
    '        .header("Content-Type", "application/json")',
    '        .POST(HttpRequest.BodyPublishers.ofString(body))',
    '        .build();',
    '    HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());',
    '    System.out.println(response.statusCode() + " " + response.body());',
    '  }',
    '}',
  ].join('\n');
}

/** The Rust sample: one blocking POST with reqwest, the answer read with serde_json. */
function rustSample(url: string): string {
  return [
    'use serde_json::{json, Value};',
    '',
    'fn main() -> Result<(), Box<dyn std::error::Error>> {',
    '    let token = std::env::var("KB_TOKEN")?;',
    '    let answer: Value = reqwest::blocking::Client::new()',
    `        .post("${url}")`,
    '        .bearer_auth(token)',
    `        .json(&json!({ "question": "${QUESTION}" }))`,
    '        .send()?',
    '        .error_for_status()?',
    '        .json()?;',
    '    println!("{}", answer["answer"]);',
    '    Ok(())',
    '}',
  ].join('\n');
}

/** A sample that asks one question, for each language. */
export function sdkSample(kind: Sdk, base: string): string {
  const url = base + '/api/v1/ask';
  if (kind === 'curl') {
    return (
      `curl ${url} \\\n  -H "Authorization: Bearer $KB_TOKEN" \\\n  -H "Content-Type: application/json" \\\n` +
      `  -d '{"question":"${QUESTION}"}'`
    );
  }
  if (kind === 'javascript') {
    return (
      `import { KnowledgeBridge } from '@knowledgebridge/sdk';\n\n` +
      `const kb = new KnowledgeBridge({ baseUrl: '${base}', token: process.env.KB_TOKEN });\n` +
      `const answer = await kb.ask('${QUESTION}');\nconsole.log(answer.answer, answer.citations);`
    );
  }
  if (kind === 'java') return javaSample(url);
  if (kind === 'rust') return rustSample(url);
  return (
    `import os\nfrom knowledgebridge import KnowledgeBridge\n\n` +
    `kb = KnowledgeBridge("${base}", os.environ["KB_TOKEN"])\nanswer = kb.ask("${QUESTION}")\nprint(answer.answer)`
  );
}

/** What POST /api/v1/ask returns, as an example. */
export const answerExample = JSON.stringify(
  {
    kind: 'answer',
    answer: 'New employees get 25 days of annual leave.',
    citations: [
      {
        itemId: '6f1c…',
        title: 'Leave policy',
        quote: 'New employees receive 25 days…',
        locator: 'Section 2',
      },
    ],
  },
  null,
  2,
);

/** The settings that connect each developer tool to this server with the person's token. */
export function mcpSample(client: McpClient, base: string): string {
  const url = base + '/mcp';
  if (client === 'claude')
    return `claude mcp add --transport http knowledgebridge ${url} \\\n  --header "Authorization: Bearer $KB_TOKEN"`;
  if (client === 'vscode') {
    return JSON.stringify(
      {
        inputs: [
          {
            type: 'promptString',
            id: 'kb-token',
            description: 'KnowledgeBridge access token',
            password: true,
          },
        ],
        servers: {
          knowledgebridge: {
            type: 'http',
            url,
            headers: { Authorization: 'Bearer ${input:kb-token}' },
          },
        },
      },
      null,
      2,
    );
  }
  if (client === 'codex') {
    return (
      `# Or run: codex mcp add knowledgebridge --url ${url} --bearer-token-env-var KB_TOKEN\n` +
      `[mcp_servers.knowledgebridge]\nurl = "${url}"\nbearer_token_env_var = "KB_TOKEN"`
    );
  }
  return JSON.stringify(
    {
      mcpServers: {
        knowledgebridge: { serverUrl: url, headers: { Authorization: 'Bearer YOUR_KB_TOKEN' } },
      },
    },
    null,
    2,
  );
}

/** What each developer tool needs to know, shown above its sample. */
export const mcpNotes: Record<McpClient, string> = {
  claude: 'Run it once in a terminal where KB_TOKEN is set.',
  vscode: 'VS Code asks for the token the first time and keeps it in its secret storage.',
  codex: 'Codex reads the token from KB_TOKEN. Set it in the shell that starts Codex.',
  antigravity:
    'In Antigravity open MCP servers, then Manage, then View raw config. Replace YOUR_KB_TOKEN with your token. ' +
    'Antigravity keeps it in this file as plain text, so keep the file private.',
};
