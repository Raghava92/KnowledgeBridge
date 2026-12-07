-- A 64-bit SimHash of each document's words (3-word shingles): texts that differ a little have hashes that differ in a few bits.
ALTER TABLE documents ADD COLUMN simhash BIGINT;
