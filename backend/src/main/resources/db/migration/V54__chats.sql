-- Each person's chat history, kept on the server so it survives closing the browser and follows the person between devices.
-- Only the owner reads, changes or deletes a chat; deleting the account deletes its chats.
CREATE TABLE chats (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chats_user_updated_idx ON chats(user_id, updated_at DESC);
