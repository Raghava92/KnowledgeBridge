-- Which section of which item mentions a tagged person, project or team (by name or alias). Search uses it as one more
-- ranked list, so "what did Tom own in Q3" reaches the sections that name Tom even when the wording differs.
CREATE TABLE entity_mentions (
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name_key TEXT NOT NULL,          -- lower-case name or alias as written in the text
  entity TEXT NOT NULL,            -- the entity's display name
  kind TEXT NOT NULL,
  PRIMARY KEY (document_id, ord, name_key)
);
CREATE INDEX entity_mentions_name_idx ON entity_mentions(name_key);
