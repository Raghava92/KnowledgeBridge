-- Owner decision 2026-11-17: GBrain's embeddings cover text and transcripts, so the local EmbeddingGemma 2 index (V31) is removed.
DROP TABLE IF EXISTS semantic_passages;
DELETE FROM app_settings WHERE key = 'semantic_enabled';
