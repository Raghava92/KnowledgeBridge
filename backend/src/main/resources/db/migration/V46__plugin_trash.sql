-- Every plugin, built in or added, can go to Trash (hidden and switched off) and come back, or be deleted for good. A
-- built-in plugin deleted for good keeps a row marked removed: its settings are cleared and it can be added back.
ALTER TABLE plugin_profiles ADD COLUMN trashed_at TIMESTAMPTZ;
ALTER TABLE plugin_profiles ADD COLUMN removed BOOLEAN NOT NULL DEFAULT FALSE;
