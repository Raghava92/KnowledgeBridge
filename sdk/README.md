# KnowledgeBridge SDKs, REST API and MCP

Other apps use KnowledgeBridge through three doors that share one access model: a personal access token acts as its
owner and sees only what that person can read in the app.

| Door | Address | Contract |
| --- | --- | --- |
| REST API | `https://<server>/api/v1` | `docs/api/openapi.yaml`, also served at `/api/v1/openapi.yaml` |
| TypeScript / JavaScript SDK | `sdk/typescript` (`@knowledgebridge/sdk`) | typed wrapper; `npm run build` gives plain JavaScript |
| Python SDK | `sdk/python` (`knowledgebridge`) | dependency-free wrapper over the REST API |
| Java SDK | `sdk/java` (`com.knowledgebridge:knowledgebridge-sdk`) | Java 17+, `java.net.http` and Jackson |
| Rust SDK | `sdk/rust` (`knowledgebridge` crate) | blocking client on `ureq` and `serde` |
| MCP server | `https://<server>/mcp` (Streamable HTTP) | tools `ask_question`, `search_knowledge`, `get_item`, `list_folders` |

The app's **Plugins › Developers** tab shows whether each door is on, creates and tests tokens, and gives copy-ready
samples with the server's own address.

## Set-up

1. On the server, set `KB_PUBLIC_API_ENABLED=true` (REST and SDKs) and `KB_MCP_SERVER_ENABLED=true` (MCP), and
   `KB_PUBLIC_URL` to the address people use. Restart the backend.
2. In **Plugins › Developers**, create a token and select **Test**. The token is shown once.
3. Store it in an environment variable such as `KB_TOKEN`. Never put it in code, URLs or logs.

Each person may make 60 calls a minute; past that the API answers 429 with `Retry-After`.

## TypeScript / JavaScript

```sh
npm install ./sdk/typescript
```

```ts
import { KnowledgeBridge } from '@knowledgebridge/sdk';

const kb = new KnowledgeBridge({ baseUrl: 'https://kb.example.com', token: process.env.KB_TOKEN! });
console.log((await kb.me()).name);
const answer = await kb.ask('How many days of annual leave do new employees get?');
console.log(answer.answer, answer.citations);
```

Build with `npm run build` (output in `dist/`); test with `npm test` (Node 22.6+ runs the TypeScript tests directly).

Plain JavaScript (Node 18+, ES modules) uses the same package after `npm run build`:

```js
import { KnowledgeBridge } from '@knowledgebridge/sdk';

const kb = new KnowledgeBridge({ baseUrl: 'https://kb.example.com', token: process.env.KB_TOKEN });
const hits = await kb.search('support portal', 3);
console.log(hits.map((hit) => hit.title));
```

## Python

```sh
pip install ./sdk/python
```

```python
import os
from knowledgebridge import KnowledgeBridge

kb = KnowledgeBridge("https://kb.example.com", os.environ["KB_TOKEN"])
answer = kb.ask("How many days of annual leave do new employees get?")
print(answer.answer)
for citation in answer.citations:
    print(citation.title, "-", citation.quote)
```

Test with `python -m unittest discover -s tests` from `sdk/python`.

## Methods

| Method | REST | Returns |
| --- | --- | --- |
| `ask(question)` | `POST /api/v1/ask` | A cited answer (`kind`: answer, gap or reply) |
| `search(query, limit)` | `GET /api/v1/search` | Best passages, with item ids |
| `item(id)` | `GET /api/v1/items/{id}` | One item as Markdown |
| `folders()` | `GET /api/v1/folders` | Readable folders, with item counts |
| `me()` | `GET /api/v1/me` | The token owner, to check a token |

Errors raise `KnowledgeBridgeError` with the HTTP status (0 when the server cannot be reached or times out), the API's
error code and, for 429, the seconds to wait.

## MCP clients

Claude Code:

```sh
claude mcp add --transport http knowledgebridge https://kb.example.com/mcp --header "Authorization: Bearer $KB_TOKEN"
```

VS Code (`.vscode/mcp.json`):

```json
{
  "inputs": [{ "type": "promptString", "id": "kb-token", "description": "KnowledgeBridge access token", "password": true }],
  "servers": {
    "knowledgebridge": { "type": "http", "url": "https://kb.example.com/mcp", "headers": { "Authorization": "Bearer ${input:kb-token}" } }
  }
}
```

Codex from OpenAI (`~/.codex/config.toml`, or `codex mcp add knowledgebridge --url https://kb.example.com/mcp --bearer-token-env-var KB_TOKEN`):

```toml
[mcp_servers.knowledgebridge]
url = "https://kb.example.com/mcp"
bearer_token_env_var = "KB_TOKEN"
```

Antigravity from Google (MCP servers › Manage › View raw config). It has no environment-variable option, so the token
is kept in this file as plain text: keep the file private.

```json
{ "mcpServers": { "knowledgebridge": { "serverUrl": "https://kb.example.com/mcp", "headers": { "Authorization": "Bearer YOUR_KB_TOKEN" } } } }
```

Microsoft Copilot Studio (agents in Teams and Microsoft 365 Copilot): add a tool, choose Model Context Protocol, paste
`https://kb.example.com/mcp`, choose API key sent in a header named `Authorization`, and enter `Bearer` followed by the
token. Teams and Slack chat apps are set up under **Plugins › Channels** instead.

## Java

Java 17 or later. Install into the local Maven repository, then add the dependency
`com.knowledgebridge:knowledgebridge-sdk:0.1.0`:

```sh
mvn -f sdk/java/pom.xml install
```

```java
import com.knowledgebridge.sdk.KnowledgeBridge;

var kb = new KnowledgeBridge("https://kb.example.com", System.getenv("KB_TOKEN"));
var answer = kb.ask("How many days of annual leave do new employees get?");
System.out.println(answer.answer());
answer.citations().forEach(c -> System.out.println(c.title() + " - " + c.quote()));
```

Errors throw `KnowledgeBridgeException` (`status()`, `code()`, `retryAfter()`). Test with `mvn -f sdk/java/pom.xml test`.

## Rust

Rust 1.85 or later. Add the crate by path (or from your Git repository):

```toml
[dependencies]
knowledgebridge = { path = "sdk/rust" }
```

```rust
use knowledgebridge::KnowledgeBridge;

let kb = KnowledgeBridge::new("https://kb.example.com", &std::env::var("KB_TOKEN")?)?;
let answer = kb.ask("How many days of annual leave do new employees get?")?;
println!("{}", answer.answer);
```

Errors are `knowledgebridge::Error` (`Api { status, code, retry_after }`, `Transport`, `Decode`). Test with
`cargo test` from `sdk/rust`.

## Extending

A new endpoint needs four changes: the controller method in `backend/.../mcp/PublicApiController.java` (it goes through
`run()`, which checks the token and the rate limit), the path in `docs/api/openapi.yaml`, a method in all four SDKs with a
test, and a row in `endpoints` in `frontend/src/features/integrations/developerSamples.ts`, which the Developers tab's
REST API sub-tab lists. An MCP tool is added in `backend/.../mcp/McpServerController.java` and listed in `mcpTools` in the
same file, for the MCP sub-tab.
