-- How an AI model or a plugin is shown: an administrator's display name and icon. A missing row (or a NULL icon) means
-- "automatic": the app picks a brand mark from the item's name and settings.
CREATE TABLE appearance (
  kind TEXT NOT NULL CHECK (kind IN ('model', 'plugin')),
  ref TEXT NOT NULL,
  display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 60),
  icon TEXT CHECK (icon IS NULL OR char_length(icon) <= 70000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);
