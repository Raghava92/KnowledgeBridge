-- When the current transcription run started (set each time a recording enters 'extracting'); shown as elapsed time.
ALTER TABLE media_assets ADD COLUMN started_at TIMESTAMPTZ;
