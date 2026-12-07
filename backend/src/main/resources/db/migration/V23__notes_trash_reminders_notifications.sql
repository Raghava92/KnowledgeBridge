-- Notes and saved answers go to Trash first (restorable); reminders; and a person's notification list.
ALTER TABLE library_items ADD COLUMN deleted_at TIMESTAMPTZ;
CREATE INDEX library_items_trash_idx ON library_items(user_id, deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE reminders (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  note_id UUID,
  note_title TEXT,
  fired_at TIMESTAMPTZ,
  done_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reminders_due_idx ON reminders(user_id, due_at);

CREATE TABLE notifications (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reminder', 'security', 'system')),
  title TEXT NOT NULL,
  body TEXT,
  tag TEXT,
  meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX notifications_owner_idx ON notifications(user_id, created_at DESC);
