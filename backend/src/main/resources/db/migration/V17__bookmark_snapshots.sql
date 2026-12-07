-- A bookmark keeps the whole answer it was made from: the response with its citations plus the date, model, tone and
-- whether it was new or saved, so it can be read later exactly as it was.
ALTER TABLE library_items ADD COLUMN snapshot JSONB;
