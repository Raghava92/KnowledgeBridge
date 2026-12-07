-- Jira Cloud issues as a built-in plugin (same Atlassian app registration as Confluence).
ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_provider_check;
ALTER TABLE integrations ADD CONSTRAINT integrations_provider_check
  CHECK (provider IN ('teams', 'slack', 'github', 'confluence', 'jira', 'drive', 'rest', 'gmail', 'outlook', 'onedrive'));
