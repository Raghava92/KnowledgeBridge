CREATE TABLE collections (
  id UUID PRIMARY KEY,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX collections_owner_idx ON collections(owner_id);

CREATE TABLE collection_sources (
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, document_id)
);

CREATE TABLE source_reviews (
  document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  owner_id BIGINT NOT NULL REFERENCES users(id),
  due_at TIMESTAMPTZ,
  outdated BOOLEAN NOT NULL DEFAULT FALSE,
  last_reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);

CREATE TABLE knowledge_requests (
  id UUID PRIMARY KEY,
  question TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  assignee_id BIGINT NOT NULL REFERENCES users(id),
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in-progress', 'resolved')),
  resolution_document_id UUID REFERENCES documents(id) ON DELETE SET NULL
);
CREATE INDEX knowledge_requests_people_idx ON knowledge_requests(assignee_id, created_by);

-- Workspace plugin availability and draft settings. Connections (OAuth) are not part of this phase.
CREATE TABLE integrations (
  provider TEXT PRIMARY KEY CHECK (provider IN ('teams', 'slack', 'github', 'confluence', 'drive')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  scopes TEXT NOT NULL DEFAULT '[]',
  sync_policy TEXT NOT NULL DEFAULT 'manual' CHECK (sync_policy IN ('manual', 'hourly', 'daily')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
