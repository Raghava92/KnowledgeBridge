-- Index status and revisions change during rebuilds, independently of source metadata.
CREATE OR REPLACE FUNCTION kb_touch_updated_at() RETURNS trigger AS $$
DECLARE
  ignored text[] := ARRAY['updated_at', 'index_sections', 'content_hash', 'simhash', 'external_sha',
                          'status', 'error_code', 'revision'];
BEGIN
  IF (to_jsonb(NEW) - ignored) IS DISTINCT FROM (to_jsonb(OLD) - ignored) THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
