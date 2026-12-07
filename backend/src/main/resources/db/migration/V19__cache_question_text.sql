-- The question each saved answer was made for, so an administrator can see and remove single entries. Older rows have none.
ALTER TABLE answer_cache ADD COLUMN question TEXT;
