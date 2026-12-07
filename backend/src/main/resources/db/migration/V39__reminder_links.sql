-- A reminder can point at any page or feature of the app (a knowledge folder, an item, Analytics, a settings section):
-- link is an in-app path starting with a single slash, link_title what the person picked.
ALTER TABLE reminders ADD COLUMN link TEXT CHECK (link IS NULL OR (link LIKE '/%' AND link NOT LIKE '//%' AND length(link) <= 300));
ALTER TABLE reminders ADD COLUMN link_title TEXT CHECK (link_title IS NULL OR length(link_title) <= 200);
