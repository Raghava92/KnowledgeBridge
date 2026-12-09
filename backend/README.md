# KnowledgeBridge backend

Spring Boot service on Java 21. It serves the REST API, runs the answer pipeline, ingests documents and talks to GBrain search over MCP.

## Layout

| Path | What it holds |
|---|---|
| `src/main/java/com/knowledgebridge/` | Application code, one package per area (access, auth, ingest, knowledge, query, mcp, ops and others) |
| `src/main/resources/db/migration/` | Flyway migrations (`V1__core.sql` onward); the schema only changes through a new migration |
| `src/test/` | Unit and integration tests |
| `config/` | Database setup scripts and `local.properties.example` |
| `scripts/` | Operations scripts: backup, restore drill, GBrain setup, group admin |

## Configure

Copy `config/local.properties.example` to `config/local.properties` and fill in your own values. `local.properties` is ignored by git; never commit it.

## Build and test

```bash
mvn -B -f backend/pom.xml verify
```

This is the same command CI runs. It needs Java 21 and a PostgreSQL database (see `config/create-db.sh`).

For the full stack (database, search, backend, web), use Docker Compose as described in `docs/KnowledgeBridge_Setup_Guide.pdf`.
