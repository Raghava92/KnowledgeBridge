import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction, ReactNode } from 'react';
import type { ChatResult, QueryInput } from '../../domain/knowledge';
import { queryInputSchema } from '../../domain/knowledge';
import { usePersonalization } from '../../app/PersonalizationProvider';
import { defaultPersonalization } from '../../domain/personalization';
import type { Personalization } from '../../domain/personalization';
import { readChats, readUnsent, saveChats } from '../../domain/unsentQuestion';
import { useOptionalServices } from '../../services/ServicesProvider';
import type { ScopeTag } from './ScopeTags';

/** {@code tags}: the @ and # tags the question was asked with, shown on the question so it is clear what it was about. */
type TurnRevision = {
  id: string;
  input: QueryInput;
  tags?: ScopeTag[];
  response?: ChatResult | undefined;
  unavailable?: boolean;
  deleted?: boolean;
  responseDeleted?: boolean;
  excludedFromExport?: boolean;
};
export type ConversationTurn = TurnRevision & { revisions?: TurnRevision[] };
export type Conversation = {
  title?: string;
  id: string;
  draft: QueryInput;
  submitted: QueryInput | null;
  historyId: string | null;
  turns: ConversationTurn[];
  createdAt: number;
  updatedAt: number;
  demo: boolean;
};
export function emptyConversation(
  defaults: Personalization = defaultPersonalization,
  question = '',
): Conversation {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    draft: {
      question,
      mode: defaults.mode,
      tone: defaults.tone,
      entitySearch: defaults.entitySearch,
      ...(defaults.modelId ? { modelId: defaults.modelId } : {}),
    },
    submitted: null,
    historyId: null,
    turns: [],
    createdAt: now,
    updatedAt: now,
    demo: true,
  };
}
type Store = { conversation: Conversation; entries: Conversation[] };
export type ChatViewport = { y: number; visibleTurns: number };
type History = Store & {
  invalidateEvidence: (sourceIds?: readonly string[]) => void;
  viewports: Map<string, ChatViewport>;
  setConversation: Dispatch<SetStateAction<Conversation>>;
  remember: (input: QueryInput, demo: boolean) => string;
  complete: (id: string, response: ChatResult) => void;
  editQuestion: (id: string, question: string, options?: { fresh?: boolean }) => void;
  undoEdit: (id: string) => void;
  rename: (id: string, title: string) => void;
  startNew: () => void;
  resume: (id: string) => void;
  remove: (id: string) => void;
  clear: () => void;
};
const Context = createContext<History | null>(null);
/** How many chats are kept in the browser; the server keeps up to 500 and sends the newest 200. */
const KEPT = 200;
/**
 * Saved chats made safe to show: malformed entries dropped, and a question that was still being answered when it was saved
 * shown as unavailable, never resent.
 */
function restorable(chats: readonly unknown[]): Conversation[] {
  return (chats as Conversation[])
    .filter(
      (chat) =>
        chat &&
        typeof chat.id === 'string' &&
        Array.isArray(chat.turns) &&
        chat.turns.length > 0 &&
        typeof chat.updatedAt === 'number',
    )
    .slice(0, KEPT)
    .map((chat) => ({
      ...chat,
      submitted: null,
      historyId: null,
      turns: chat.turns.map((turn) =>
        turn.response || turn.unavailable || turn.deleted ? turn : { ...turn, unavailable: true },
      ),
    }));
}
/** Chats from earlier in this browser session. */
function restoreChats(userId: string | undefined): Conversation[] {
  return restorable(readChats<Conversation>(userId));
}
function save(entries: Conversation[], conversation: Conversation): Conversation[] {
  if (!conversation.turns.length) return entries;
  return [conversation, ...entries.filter((entry) => entry.id !== conversation.id)].slice(0, KEPT);
}
/** A chat as the server keeps it: without the in-flight request state of this tab. */
const forServer = (chat: Conversation): Conversation => ({
  ...chat,
  submitted: null,
  historyId: null,
});
/** A chat with a question still being answered is saved once the answer arrives. */
const answering = (chat: Conversation) =>
  chat.turns.some((turn) => !turn.deleted && !turn.unavailable && !turn.response);
function clearEvidence(conversation: Conversation, sourceIds?: readonly string[]): Conversation {
  const retire = (revision: TurnRevision): TurnRevision => {
    // Pending responses have unknown provenance; never accept a late completion
    // after an edit/access change, even when existing unrelated answers survive.
    if (
      sourceIds &&
      revision.response &&
      !(
        revision.response.kind === 'multi'
          ? revision.response.parts.flatMap((part) => part.result.sources)
          : revision.response.sources
      ).some((source) => sourceIds.includes(source.id))
    )
      return revision;
    return { ...revision, response: undefined, unavailable: true };
  };
  return {
    ...conversation,
    turns: conversation.turns.map((turn) => ({
      ...retire(turn),
      ...(turn.revisions ? { revisions: turn.revisions.map(retire) } : {}),
    })),
  };
}
export function QueryHistoryProvider({
  children,
  userId,
}: {
  children: ReactNode;
  userId?: string | undefined;
}) {
  const { defaults } = usePersonalization();
  const client = useQueryClient();
  const viewports = useRef(new Map<string, ChatViewport>());
  const [store, setStore] = useState<Store>(() => ({
    conversation: emptyConversation(defaults, readUnsent(userId)),
    entries: restoreChats(userId),
  }));
  // Chats are kept for this browser session (see unsentQuestion.ts). Writing them is deferred until typing and answering have settled.
  useEffect(() => {
    const timer = window.setTimeout(() => saveChats(userId, store.entries), 900);
    return () => window.clearTimeout(timer);
  }, [store.entries, userId]);
  // With a server, chats are also kept there, so they survive closing the app and follow the person to other devices.
  // On sign-in the server's chats are merged in (the newer copy of a chat wins); afterwards each changed chat is saved,
  // and removed or cleared chats are deleted there too. A failed save is simply tried again with the next change.
  const chats = useOptionalServices()?.chats;
  const synced = useRef(new Map<string, Conversation>());
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    synced.current = new Map();
    setLoaded(false);
    if (!chats || !userId) return undefined;
    const controller = new AbortController();
    void chats
      .list(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        const remote = restorable(list);
        for (const chat of remote) synced.current.set(chat.id, chat);
        setStore((previous) => {
          const byId = new Map(previous.entries.map((entry) => [entry.id, entry]));
          for (const chat of remote) {
            const local = byId.get(chat.id);
            if (!local || chat.updatedAt > local.updatedAt) byId.set(chat.id, chat);
          }
          return {
            ...previous,
            entries: [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, KEPT),
          };
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [chats, userId]);
  useEffect(() => {
    if (!chats || !userId || !loaded) return undefined;
    const timer = window.setTimeout(() => {
      const current = new Set(store.entries.map((entry) => entry.id));
      if (!store.entries.length && synced.current.size > 0) {
        synced.current.clear();
        void chats.clear().catch(() => undefined);
        return;
      }
      for (const id of [...synced.current.keys()]) {
        if (current.has(id)) continue;
        synced.current.delete(id);
        void chats.remove(id).catch(() => undefined);
      }
      for (const entry of store.entries) {
        if (synced.current.get(entry.id) === entry || answering(entry)) continue;
        synced.current.set(entry.id, entry);
        void chats.save(entry.id, forServer(entry)).catch(() => {
          if (synced.current.get(entry.id) === entry) synced.current.delete(entry.id);
        });
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [store.entries, chats, userId, loaded]);
  const setConversation = useCallback<Dispatch<SetStateAction<Conversation>>>((action) => {
    setStore((previous) => {
      const value = typeof action === 'function' ? action(previous.conversation) : action;
      if (value === previous.conversation) return previous;
      const conversation = { ...value, updatedAt: Date.now() };
      return { conversation, entries: save(previous.entries, conversation) };
    });
  }, []);
  const remember = useCallback((_input: QueryInput, demo: boolean) => {
    setStore((previous) => ({ ...previous, conversation: { ...previous.conversation, demo } }));
    return crypto.randomUUID();
  }, []);
  const editQuestion = useCallback(
    (turnId: string, question: string, options: { fresh?: boolean } = {}) => {
      const id = crypto.randomUUID();
      setConversation((previous) => {
        const index = previous.turns.findIndex((turn) => turn.id === turnId && !turn.deleted);
        const turn = previous.turns[index];
        if (!turn) return previous;
        const next: Record<string, unknown> = {
          ...turn.input,
          question: question.trim(),
          conversationId: previous.id,
          previousQuestions: previous.turns
            .slice(0, index)
            .filter((value) => !value.deleted)
            .slice(-20)
            .map((value) => value.input.question),
        };
        delete next.fresh;
        if (options.fresh) next.fresh = true;
        const parsed = queryInputSchema.safeParse(next);
        if (!parsed.success) return previous;
        const { revisions = [], ...snapshot } = turn;
        const replacement: ConversationTurn = {
          id,
          input: parsed.data,
          ...(turn.tags?.length ? { tags: turn.tags } : {}),
          excludedFromExport: Boolean(turn.excludedFromExport),
          revisions: [...revisions, snapshot],
        };
        return {
          ...previous,
          submitted: parsed.data,
          historyId: id,
          turns: previous.turns.map((value) => (value.id === turnId ? replacement : value)),
        };
      });
    },
    [setConversation],
  );
  const undoEdit = useCallback(
    (id: string) => {
      if (store.conversation.historyId === id) void client.cancelQueries({ queryKey: ['ask'] });
      setConversation((previous) => {
        const turn = previous.turns.find((value) => value.id === id);
        const revisions = turn?.revisions ?? [];
        const snapshot = revisions[revisions.length - 1];
        if (!snapshot) return previous;
        // Restore the old request identity so late results from the edit cannot overwrite it.
        return {
          ...previous,
          ...(previous.historyId === id ? { submitted: null, historyId: null } : {}),
          turns: previous.turns.map((value) =>
            value.id === id ? { ...snapshot, revisions: revisions.slice(0, -1) } : value,
          ),
        };
      });
    },
    [client, setConversation, store.conversation.historyId],
  );
  const complete = useCallback((id: string, response: ChatResult) => {
    const update = (conversation: Conversation): Conversation => {
      if (
        !conversation.turns.some(
          (turn) => turn.id === id && !turn.unavailable && turn.response !== response,
        )
      )
        return conversation;
      return {
        ...conversation,
        turns: conversation.turns.map((turn) =>
          turn.id === id && !turn.unavailable ? { ...turn, response } : turn,
        ),
      };
    };
    setStore((previous) => {
      const conversation = update(previous.conversation);
      const entries = previous.entries.map(update);
      return conversation === previous.conversation &&
        entries.every((entry, index) => entry === previous.entries[index])
        ? previous
        : { conversation, entries };
    });
  }, []);
  const rename = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed || trimmed.length > 120) return;
    setStore((previous) => {
      if (!previous.entries.some((entry) => entry.id === id)) return previous;
      const update = (entry: Conversation) =>
        entry.id === id ? { ...entry, title: trimmed, updatedAt: Date.now() } : entry;
      return { conversation: update(previous.conversation), entries: previous.entries.map(update) };
    });
  }, []);
  const startNew = useCallback(() => {
    void client.cancelQueries({ queryKey: ['ask'] });
    setStore((previous) => ({
      conversation: emptyConversation(defaults, readUnsent(userId)),
      entries: previous.entries,
    }));
  }, [client, defaults, userId]);
  const resume = useCallback(
    (id: string) => {
      void client.cancelQueries({ queryKey: ['ask'] });
      setStore((previous) => {
        const entry = previous.entries.find((value) => value.id === id);
        // Opening a saved chat displays snapshots; it never resubmits a pending/failed turn.
        return entry
          ? { ...previous, conversation: { ...entry, submitted: null, historyId: null } }
          : previous;
      });
    },
    [client],
  );
  const invalidateEvidence = useCallback((sourceIds?: readonly string[]) => {
    setStore((previous) => ({
      conversation: clearEvidence(previous.conversation, sourceIds),
      entries: previous.entries.map((entry) => clearEvidence(entry, sourceIds)),
    }));
  }, []);
  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (
          event.type !== 'updated' ||
          event.action.type !== 'invalidate' ||
          !['ask', 'knowledge'].includes(String(event.query.queryKey[0]))
        )
          return;
        invalidateEvidence();
      }),
    [client, invalidateEvidence],
  );
  const remove = useCallback(
    (id: string) => {
      viewports.current.delete(id);
      void client.cancelQueries({ queryKey: ['ask'] });
      setStore((previous) => ({
        conversation:
          previous.conversation.id === id ? emptyConversation(defaults) : previous.conversation,
        entries: previous.entries.filter((entry) => entry.id !== id),
      }));
    },
    [client, defaults],
  );
  const clear = useCallback(() => {
    viewports.current.clear();
    void client.cancelQueries({ queryKey: ['ask'] });
    setStore({ conversation: emptyConversation(defaults), entries: [] });
  }, [client, defaults]);
  return (
    <Context.Provider
      value={{
        ...store,
        viewports: viewports.current,
        invalidateEvidence,
        setConversation,
        remember,
        complete,
        editQuestion,
        undoEdit,
        rename,
        startNew,
        resume,
        remove,
        clear,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useQueryHistory() {
  const history = useContext(Context);
  if (!history) throw new Error('Query history requires its provider.');
  return history;
}
