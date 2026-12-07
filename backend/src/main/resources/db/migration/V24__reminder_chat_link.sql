-- A reminder can point at a chat as well as a note (set from the chat box with /rem and @chat).
ALTER TABLE reminders ADD COLUMN chat_id TEXT;
ALTER TABLE reminders ADD COLUMN chat_title TEXT;
