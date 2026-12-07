-- OneDrive and SharePoint files as a built-in plugin.
ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_provider_check;
ALTER TABLE integrations ADD CONSTRAINT integrations_provider_check
  CHECK (provider IN ('teams', 'slack', 'github', 'confluence', 'drive', 'rest', 'gmail', 'outlook', 'onedrive'));
