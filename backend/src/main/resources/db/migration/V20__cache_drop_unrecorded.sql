-- Saved answers made before the question text was kept cannot be listed or searched by question. The cache only holds
-- copies that are rebuilt on the next ask, so those rows are dropped; every new entry records its question.
DELETE FROM answer_cache WHERE kind = 'answer' AND question IS NULL;
