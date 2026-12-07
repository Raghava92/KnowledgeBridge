-- The provider's own total for a call. It can be larger than prompt plus completion when the provider bills hidden reasoning separately (Gemini). NULL means the provider gave none.
ALTER TABLE usage_events ADD COLUMN total_tokens INT;
