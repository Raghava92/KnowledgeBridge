import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError } from './errors';

/** The server calls behind chat history. */
export interface ChatTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  save(id: string, chat: unknown): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  clear(): Promise<unknown>;
}

const savedChatsSchema = z.array(z.object({ id: z.string().uuid(), body: z.unknown() })).max(500);

/**
 * Chat history kept on the server for the signed-in person (newest first). The browser keeps the working copy and saves
 * each changed chat; the bodies come back exactly as they were saved and are checked again where they are used.
 */
export function createChatService(transport: ChatTransport) {
  const guard = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw normalizeServiceError(error);
    }
  };
  return {
    list: (signal?: AbortSignal) =>
      guard(async () =>
        parseResponse(savedChatsSchema, await transport.list(signal)).map((chat) => chat.body),
      ),
    save: (id: string, chat: unknown) =>
      guard(async () => {
        await transport.save(id, chat);
      }),
    remove: (id: string) =>
      guard(async () => {
        await transport.remove(id);
      }),
    clear: () =>
      guard(async () => {
        await transport.clear();
      }),
  };
}
export type ChatService = ReturnType<typeof createChatService>;
