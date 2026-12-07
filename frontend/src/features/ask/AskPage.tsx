import { conversationHistory } from './conversationHistory';
import { chatTitle } from '../../domain/chatTitle';
import { mergeAnswers, splitQuestionAt, splitQuestions } from '../../domain/multiQuestion';
import { useLocation, useNavigate } from 'react-router-dom';
import { pulseGlow } from '../../components/ui/BorderBeam';
import { clearUnsent, saveUnsent } from '../../domain/unsentQuestion';
import { useQueryHistory } from './QueryHistory';
import { QueryMenu } from './QueryMenu';
import type { AIModel } from '../../services/modelService';
import { useTheme } from '../../app/ThemeProvider';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Brand } from '../../components/ui/Brand';
import {
  FolderAdd20Regular,
  ArrowUp20Regular as ArrowSend,
  Stop20Regular as Square,
} from '../../components/ui/appIcons';
import { ScopeChips, ScopePicker, readTags, saveTags, scopeInput, tagKey } from './ScopeTags';
import type { ScopeTag } from './ScopeTags';
import { useFolders } from '../knowledge/folders';
import { pageChoices as appPageChoices } from './appPages';
import type { KnowledgeListItem } from '../../domain/knowledge';
import { queryInputSchema } from '../../domain/knowledge';
import type { ChatResult, QueryInput } from '../../domain/knowledge';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import {
  isReminderText,
  parseReminder,
  describeDuration,
  shortName,
} from '../../domain/reminderCommand';
import { MAX_REMINDER_DAYS, describeMoment, resolveMoment } from '../../domain/reminderWhen';
import { ReminderAssist } from './ReminderAssist';
import type { PickItem } from './ReminderAssist';
import { useLibrary } from '../library/useLibrary';
import { announce } from '../notifications/announce';
import { Button } from '../../components/primitives';
import { Surface } from '../../components/ui/Surface';
import { ThinkingIndicator } from './ThinkingIndicator';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useSession } from '../auth/SessionProvider';
import { ChatExport } from './ChatExport';
import { TurnContent } from './TurnContent';
import { ChatTimeline } from './ChatTimeline';
import { toneSchema } from '../../domain/personalization';
import { usePersonalization } from '../../app/PersonalizationProvider';
import { SlashCommands } from './SlashCommands';
import { matchingCommands } from '../../domain/slashCommands';

const typedLength = new WeakMap<HTMLTextAreaElement, number>();
function fitQuestion(textarea: HTMLTextAreaElement | null) {
  if (!textarea) return;
  // Typing more into a box that still has room needs no measuring (a measure resets the height and lays the page out twice per key).
  const length = textarea.value.length;
  const before = typedLength.get(textarea);
  typedLength.set(textarea, length);
  if (
    before !== undefined &&
    length > before &&
    textarea.style.height !== '' &&
    textarea.scrollHeight <= textarea.clientHeight
  )
    return;
  textarea.style.height = '0px';
  const contentHeight = textarea.scrollHeight;
  textarea.style.height = Math.max(32, Math.min(contentHeight, 240)) + 'px';
  textarea.style.overflowY = contentHeight > 240 ? 'auto' : 'hidden';
}

export function AskPage() {
  const { knowledge, models, alerts, mode: serviceMode } = useServices();
  // The chat's Export sits in the top-left corner of the workspace, opposite the theme switch.
  const [cornerSlot, setCornerSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setCornerSlot(document.getElementById('workspace-leading-slot'));
  }, []);
  const { user } = useSession();
  const { sendKey, appearance } = useTheme();
  const client = useQueryClient();
  const history = useQueryHistory();
  const location = useLocation();
  const navigate = useNavigate();
  const { conversation, setConversation, entries, resume } = history;
  const { submitted, historyId } = conversation;
  const currentTurn = conversation.turns.find((turn) => turn.id === historyId);
  const [visibleTurns, setVisibleTurns] = useState(
    () => history.viewports.get(conversation.id)?.visibleTurns ?? 10,
  );
  const pageRef = useRef<HTMLDivElement>(null);
  const visibleTurnsRef = useRef(visibleTurns);
  visibleTurnsRef.current = visibleTurns;
  const selectedEntityRoute = useRef<string | null>(null);
  const selectedRoute = useRef<string | null>(null);
  const prefilledRoute = useRef<string | null>(null);
  const setSubmitted = (value: QueryInput | null) =>
    setConversation((previous) => ({ ...previous, submitted: value }));
  const [cancelled, setCancelled] = useState(false);
  const [composerTyping, setComposerTyping] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatId = new URLSearchParams(location.search).get('chat');
  const missingTitle = new URLSearchParams(location.search).get('title');
  const loadedConversation = useRef(conversation.id);
  const form = useForm<QueryInput>({
    resolver: zodResolver(queryInputSchema),
    defaultValues: conversation.draft,
  });
  const mode = form.watch('mode');
  const question = form.watch('question');
  const modelId = form.watch('modelId');
  const tone = form.watch('tone') ?? 'balanced';
  // @ tags: knowledge folders and plugins (whole apps or single channels) the questions search, until removed.
  // "Ask about this folder" arrives as ?folder= and becomes the first tag.
  const folderList = useFolders();
  // Tags belong to the conversation: they stay for every follow-up and come back when the chat is reopened this session.
  const [tags, setTags] = useState<ScopeTag[]>(() => readTags(conversation.id));
  const [scopeOpen, setScopeOpen] = useState(false);
  const sendGlow = useRef<HTMLSpanElement>(null);
  const scopeTrigger = useRef<HTMLButtonElement>(null);
  const tagsFor = useRef(conversation.id);
  useEffect(() => {
    if (tagsFor.current === conversation.id) return;
    tagsFor.current = conversation.id;
    setTags(readTags(conversation.id));
  }, [conversation.id]);
  useEffect(() => {
    if (tagsFor.current === conversation.id) saveTags(conversation.id, tags);
  }, [tags, conversation.id]);
  const [requestedFolder, setRequestedFolder] = useState<string | null>(null);
  useEffect(() => {
    // "Ask with it" on a plugin card opens the chat with that plugin tagged, ready for a question.
    const params = new URLSearchParams(location.search);
    const plugin = params.get('plugin');
    if (plugin && /^[a-z0-9][a-z0-9-]{0,63}$/.test(plugin)) {
      const label = (params.get('name') ?? plugin).slice(0, 120);
      setTags((current) =>
        current.some(
          (tag) => tag.kind === 'plugin' && tag.provider === plugin && tag.source === null,
        )
          ? current
          : [
              ...current,
              {
                kind: 'plugin',
                provider: plugin,
                source: null,
                label,
                detail: 'Everything synced from ' + label,
              },
            ],
      );
      navigate('/', { replace: true });
      return;
    }
    const requested = params.get('folder');
    if (!requested) return;
    setRequestedFolder(requested);
    navigate('/', { replace: true });
  }, [location.search, navigate]);
  useEffect(() => {
    if (!requestedFolder || !folderList.data) return;
    const folder = folderList.data.find((item) => item.id === requestedFolder);
    if (folder)
      setTags((current) =>
        current.some((tag) => tag.kind === 'folder' && tag.id === folder.id)
          ? current
          : [
              ...current,
              { kind: 'folder', id: folder.id, label: folder.name, detail: folder.path },
            ],
      );
    setRequestedFolder(null);
  }, [requestedFolder, folderList.data]);
  // Each chat starts with the Settings default (off unless turned on there); the switch changes only this chat.
  const { defaults: personal } = usePersonalization();
  const [deep, setDeepThinking] = useState(personal.deepThinking);
  // Regex and OCR start from the Settings default; a switch in Query settings applies to this chat only.
  const [patternOptions, setPatternOptions] = useState({
    regex: personal.regex,
    ocr: personal.ocr,
  });
  const deepFor = useRef(conversation.id);
  useEffect(() => {
    if (deepFor.current === conversation.id) return;
    deepFor.current = conversation.id;
  }, [conversation.id, personal.deepThinking, personal.regex, personal.ocr]);
  // Entity matching is always on: names in a question are matched, and # tags make it explicit (no switch any more).
  const entitySearch = true;
  const latestDraft = useRef({ question, mode, modelId, tone, entitySearch });
  latestDraft.current = { question, mode, modelId, tone, entitySearch };
  const turnCount = useRef(0);
  turnCount.current = conversation.turns.length;
  const commitDraft = useCallback(() => {
    const draft = latestDraft.current;
    if (turnCount.current === 0) saveUnsent(user?.id, draft.question);
    setConversation((previous) =>
      previous.id !== conversation.id ||
      (previous.draft.question === draft.question &&
        previous.draft.mode === draft.mode &&
        previous.draft.modelId === draft.modelId &&
        previous.draft.tone === draft.tone &&
        previous.draft.entitySearch === draft.entitySearch)
        ? previous
        : { ...previous, draft },
    );
  }, [conversation.id, setConversation, user?.id]);
  // Choices (mode, model, tone) are saved at once. Typed text is saved when typing pauses, not on every key: saving re-renders the
  // whole conversation, which makes long chats feel laggy.
  useEffect(() => {
    if (loadedConversation.current === conversation.id) commitDraft();
  }, [mode, modelId, tone, entitySearch, conversation.id, commitDraft]);
  useEffect(() => {
    if (loadedConversation.current !== conversation.id) return;
    const timer = window.setTimeout(commitDraft, 250);
    return () => window.clearTimeout(timer);
  }, [question, conversation.id, commitDraft]);
  useEffect(
    () => () => {
      if (loadedConversation.current === conversation.id) commitDraft();
    },
    [conversation.id, commitDraft],
  );
  useEffect(() => {
    if (loadedConversation.current === conversation.id) return;
    loadedConversation.current = conversation.id;
    form.reset(conversation.draft);
    setCancelled(false);
    setVisibleTurns(history.viewports.get(conversation.id)?.visibleTurns ?? 10);
    setComposerTyping(false);
  }, [conversation.id, conversation.draft, form, history.viewports]);
  useEffect(() => {
    const state: unknown = location.state;
    if (
      selectedEntityRoute.current === location.key ||
      !state ||
      typeof state !== 'object' ||
      !('entityQuery' in state) ||
      typeof state.entityQuery !== 'string'
    )
      return;
    selectedEntityRoute.current = location.key;
    form.setValue('question', state.entityQuery.slice(0, 2000));
  }, [location.key, location.state, form]);
  useEffect(() => {
    // A bookmark or saved prompt opens the chat with its question ready to send (never sent automatically).
    if (prefilledRoute.current === location.key) return;
    const params = new URLSearchParams(location.search);
    const ask = params.get('ask');
    if (!ask) return;
    prefilledRoute.current = location.key;
    form.setValue('question', ask.slice(0, 2000), { shouldDirty: true });
    const requestedMode = params.get('mode');
    if (requestedMode === 'search' || requestedMode === 'synthesis')
      form.setValue('mode', requestedMode);
    const requestedTone = toneSchema.safeParse(params.get('tone'));
    if (requestedTone.success) form.setValue('tone', requestedTone.data);
    const requestedModel = params.get('model');
    if (requestedModel) form.setValue('modelId', requestedModel);
    navigate('/', { replace: true });
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, [location.key, location.search, form, navigate]);
  useEffect(() => {
    if (selectedRoute.current === location.key) return;
    selectedRoute.current = location.key;
    if (chatId && chatId !== conversation.id && entries.some((entry) => entry.id === chatId))
      resume(chatId);
  }, [chatId, conversation.id, entries, resume, location.key]);
  useEffect(() => {
    const focusComposer = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k' ||
        (event.target instanceof Element && event.target.closest('dialog'))
      )
        return;
      if (!textareaRef.current || textareaRef.current.disabled) return;
      event.preventDefault();
      delete textareaRef.current.dataset.focusOrigin;
      textareaRef.current.focus();
    };
    document.addEventListener('keydown', focusComposer);
    return () => document.removeEventListener('keydown', focusComposer);
  }, []);
  useLayoutEffect(() => {
    const page = pageRef.current;
    const scroller = page?.closest('main');
    if (!page || !scroller) return;
    const id = conversation.id;
    const saved = history.viewports.get(id);
    let y = saved?.y ?? 0;
    const captureScroll = () => {
      y = scroller.scrollTop;
    };
    let observer: ResizeObserver | undefined;
    const restore = () => {
      scroller.scrollTop = saved?.y ?? 0;
      if (scroller.scrollHeight - scroller.clientHeight >= (saved?.y ?? 0)) observer?.disconnect();
    };
    if (saved && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(restore);
      observer.observe(page);
    }
    const stopRestore = () => observer?.disconnect();
    scroller.addEventListener('wheel', stopRestore, { passive: true, once: true });
    scroller.addEventListener('pointerdown', stopRestore, { once: true });
    const timeout = window.setTimeout(stopRestore, 1500);
    const frame = requestAnimationFrame(restore);
    scroller.addEventListener('scroll', captureScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      observer?.disconnect();
      scroller.removeEventListener('wheel', stopRestore);
      scroller.removeEventListener('pointerdown', stopRestore);
      scroller.removeEventListener('scroll', captureScroll);
      history.viewports.set(id, { y, visibleTurns: visibleTurnsRef.current });
    };
  }, [conversation.id, history.viewports]);
  const catalog = useQuery<AIModel[], ServiceError>({
    queryKey: ['models', user?.id],
    queryFn: ({ signal }) => (models ? models.list(signal) : Promise.resolve([])),
    enabled: Boolean(user && mode === 'synthesis' && models),
    staleTime: 60_000,
  });
  const result = useQuery<ChatResult, ServiceError>({
    queryKey: ['ask', user?.id, submitted, historyId],
    queryFn: ({ signal }) => {
      if (!submitted) throw new Error('A submitted query is required.');
      const parts = splitQuestions(submitted.question);
      if (parts.length < 2)
        return knowledge.query(parts[0] ? { ...submitted, question: parts[0] } : submitted, signal);
      // Numbered questions are asked together and come back as one response, each answered with its own citations.
      return Promise.allSettled(
        parts.map((part) => knowledge.query({ ...submitted, question: part }, signal)),
      ).then((settled) => {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        return mergeAnswers(parts, settled);
      });
    },
    enabled: Boolean(submitted && user && !currentTurn?.response && !currentTurn?.unavailable),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
  const busy = Boolean(submitted && result.isFetching);
  const timelineTurns = useMemo(
    () =>
      conversation.turns
        .slice(-visibleTurns)
        .filter((turn) => !turn.deleted)
        .map((turn) => ({ id: turn.id, question: turn.input.question })),
    [conversation.turns, visibleTurns],
  );
  const completeHistory = history.complete;
  useEffect(() => {
    if (
      historyId &&
      submitted &&
      result.data &&
      !result.isFetching &&
      !result.isStale &&
      !result.error
    )
      completeHistory(historyId, result.data);
  }, [
    historyId,
    submitted,
    result.data,
    result.isFetching,
    result.isStale,
    result.error,
    completeHistory,
  ]);
  useLayoutEffect(() => {
    fitQuestion(textareaRef.current);
  }, [
    question,
    appearance.fontSize,
    appearance.fontFamily,
    appearance.fontWeight,
    appearance.readingSpacing,
  ]);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (typeof ResizeObserver === 'undefined') {
      const resize = () => fitQuestion(textarea);
      window.addEventListener('resize', resize);
      return () => window.removeEventListener('resize', resize);
    }
    let width = -1;
    // Ignore height notifications produced by fitting the text itself.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      fitQuestion(textarea);
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, []);
  // /rem "task" 30 sec: a reminder set from the chat box, optionally tied to a chat and a note with @chat and @note.
  const [reminderError, setReminderError] = useState('');
  const noteLibrary = useLibrary('note');
  const answerLibrary = useLibrary('bookmark');
  const chatChoices: PickItem[] = [
    conversation,
    ...entries.filter((entry) => entry.id !== conversation.id),
  ]
    .filter((chat) => chat.turns.length > 0)
    .map((chat): PickItem => ({
      id: chat.id,
      kind: 'chat',
      title:
        chat.title ??
        chatTitle(chat.turns.filter((turn) => !turn.deleted).map((turn) => turn.input.question)),
      detail: chat.turns.length + (chat.turns.length === 1 ? ' question' : ' questions'),
    }));
  const knownItems = client.getQueryData<KnowledgeListItem[]>(['knowledge', user?.id, 'list']);
  const pageChoices: PickItem[] = useMemo(
    () => appPageChoices(user?.role === 'ADMIN', folderList.data ?? [], knownItems ?? []),
    [user?.role, folderList.data, knownItems],
  );
  const noteChoices: PickItem[] = [
    ...(noteLibrary.items.data ?? []),
    ...(answerLibrary.items.data ?? []),
  ].map((item): PickItem => ({
    id: item.id,
    kind: 'note',
    title: shortName(item.title),
    detail: item.kind === 'note' ? 'Note' : 'Saved answer',
  }));
  function insertText(text: string, caret?: number) {
    // Write the text and the caret into the box at once, so whatever is typed next lands where the caret is.
    const box = textareaRef.current;
    if (box) {
      box.value = text;
      box.focus();
      const at = caret ?? text.length;
      box.setSelectionRange(at, at);
    }
    form.setValue('question', text, { shouldDirty: true });
    setReminderError('');
    // Keep the caret after React re-renders, unless something else took focus meanwhile (a slash panel's own field).
    window.requestAnimationFrame(() => {
      const input = textareaRef.current;
      const elsewhere =
        document.activeElement &&
        document.activeElement !== document.body &&
        document.activeElement !== input;
      if (input && !elsewhere) {
        input.focus();
        const at = caret ?? input.value.length;
        input.setSelectionRange(at, at);
      }
    });
  }
  const calendarDue = useRef<number | null>(null);
  const rememberDue = useCallback((due: number | null) => {
    calendarDue.current = due;
  }, []);
  async function setReminder(text: string, pickedAt?: number) {
    const command = parseReminder(text);
    setReminderError('');
    if (!alerts) {
      setReminderError('Reminders are not available in this workspace.');
      return;
    }
    if (!command || !command.message || command.open) {
      setReminderError(
        'Write what to remember, for example /rem me about the finance call 4 Dec or /rem "call finance" 30 sec.',
      );
      return;
    }
    // What the calendar shows wins; then a typed date (at 9:00), then a typed time.
    const dueAt = pickedAt ?? calendarDue.current ?? resolveMoment(command);
    if (dueAt === null) {
      setReminderError(
        'Say when: add 30 sec, 5 min, 2 days, a month, a date such as 4 Dec or 09-mar-2027, or a time such as 6 PM, or use the timer.',
      );
      return;
    }
    if (dueAt - Date.now() < 4000) {
      setReminderError('Choose a time at least 5 seconds from now.');
      return;
    }
    if (dueAt - Date.now() > MAX_REMINDER_DAYS * 86_400_000) {
      setReminderError('Reminders can be set up to a year ahead.');
      return;
    }
    const seconds = Math.round((dueAt - Date.now()) / 1000);
    const chat = command.tags.find((tag) => tag.kind === 'chat');
    const note = command.tags.find((tag) => tag.kind === 'note');
    const page = command.tags.find((tag) => tag.kind === 'page');
    const wantedPage = page
      ? (pageChoices.find((item) => item.title.toLowerCase() === page.title.toLowerCase()) ??
        pageChoices.find((item) => item.title.toLowerCase().includes(page.title.toLowerCase())))
      : undefined;
    const wantedChat = chat
      ? (chatChoices.find((item) => item.title.toLowerCase() === chat.title.toLowerCase()) ??
        chatChoices.find((item) => item.title.toLowerCase().includes(chat.title.toLowerCase())))
      : undefined;
    const wantedNote = note
      ? (noteChoices.find((item) => item.title.toLowerCase() === note.title.toLowerCase()) ??
        noteChoices.find((item) => item.title.toLowerCase().includes(note.title.toLowerCase())))
      : undefined;
    if (chat && !wantedChat) {
      setReminderError('No chat is called “' + chat.title + '”. Type @chat and pick one.');
      return;
    }
    if (note && !wantedNote) {
      setReminderError('No note is called “' + note.title + '”. Type @note and pick one.');
      return;
    }
    const due = new Date(dueAt);
    try {
      await alerts.addReminder({
        title: command.message.slice(0, 300),
        dueAt: due.toISOString(),
        ...(wantedNote ? { noteId: wantedNote.id, noteTitle: wantedNote.title } : {}),
        ...(wantedChat ? { chatId: wantedChat.id, chatTitle: wantedChat.title } : {}),
        ...(wantedPage?.link ? { link: wantedPage.link, linkTitle: wantedPage.title } : {}),
      });
      void client.invalidateQueries({ queryKey: ['reminders'] });
      announce(
        'Reminder set',
        '“' +
          command.message +
          '” ' +
          (seconds < 86_400
            ? 'in ' +
              describeDuration(seconds) +
              ', at ' +
              due.toLocaleTimeString(undefined, {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              })
            : 'on ' + describeMoment(dueAt)) +
          '.',
      );
      form.setValue('question', '');
      clearUnsent(user?.id);
      setComposerTyping(false);
    } catch {
      setReminderError('The reminder could not be set. Try again.');
    }
  }
  const modeControl = (
    <QueryMenu
      key={conversation.id}
      mode={mode}
      modelId={modelId}
      models={catalog.data ?? []}
      busy={busy}
      loadingModels={catalog.isPending && catalog.isFetching}
      freeFilter={user?.role !== 'ADMIN'}
      modelError={catalog.error?.message}

      response={{
        tone,
        onTone: (value) => form.setValue('tone', value),
        options: { deep, regex: patternOptions.regex, ocr: patternOptions.ocr },
        onOptions: (next) => {
          setDeepThinking(next.deep);
          setPatternOptions({ regex: next.regex, ocr: next.ocr });
        },
      }}
      onMode={(value) => {
        form.setValue('mode', value);
        form.clearErrors('modelId');
      }}
      onModel={(value) => {
        form.setValue('modelId', value);
        form.clearErrors('modelId');
      }}
    />
  );
  return (
    <div ref={pageRef} className="page-stack ask-page" data-results={conversation.turns.length > 0}>
      {chatId &&
        chatId !== conversation.id &&
        !history.entries.some((entry) => entry.id === chatId) && (
          <div role="status" className="chat-missing">
            <span>
              Chat not found. It was deleted or belongs to another account. Start a New Chat or
              choose one from History.
            </span>
            {missingTitle && (
              <Button
                variant="secondary"
                onClick={() => {
                  void navigate('/?ask=' + encodeURIComponent(missingTitle));
                }}
              >
                Ask “{shortName(missingTitle)}” again
              </Button>
            )}
          </div>
        )}
      {conversation.turns.length > 0 && <h1 className="sr-only">Conversation</h1>}
      {!conversation.turns.length && (
        <h1 className="ask-brand">
          <Brand />
        </h1>
      )}
      {conversation.turns.length > visibleTurns && (
        <Button variant="secondary" onClick={() => setVisibleTurns((value) => value + 10)}>
          Show earlier questions
        </Button>
      )}
      <ChatTimeline turns={timelineTurns} />
      <div className="conversation-feed" aria-label="Conversation turns">
        {conversation.turns.slice(-visibleTurns).map((turn) => {
          const active = turn.id === historyId && Boolean(submitted);
          const feedback = active ? (
            turn.unavailable ? (
              <p role="status">Knowledge changed. Ask again to retrieve current evidence.</p>
            ) : result.isFetching ? (
              <ThinkingIndicator
                mode={turn.input.mode === 'search' ? 'search' : 'synthesis'}
                question={turn.input.question}
              />
            ) : result.error ? (
              <ServiceFailure
                error={result.error}
                onRetry={() => {
                  if (!submitted) return;
                  const id = history.remember(submitted, serviceMode === 'demo');
                  setConversation((previous) => ({
                    ...previous,
                    historyId: id,
                    turns: previous.turns.map((value) =>
                      value.id === historyId ? { ...value, id, response: undefined } : value,
                    ),
                  }));
                }}
              />
            ) : result.data && result.isStale ? (
              <p role="status">Knowledge changed. Submit again to refresh the response.</p>
            ) : undefined
          ) : undefined;
          return (
            <section
              key={turn.id}
              id={'turn-' + turn.id}
              className="conversation-turn"
              aria-label={active ? 'Query response' : undefined}
            >
              <TurnContent
                turn={
                  active && !turn.unavailable
                    ? { ...turn, response: turn.response ?? result.data }
                    : turn
                }
                demo={conversation.demo}
                busy={busy}
              >
                {feedback}
              </TurnContent>
            </section>
          );
        })}
      </div>
      <Surface className="query-composer" data-mode={mode} data-typing={composerTyping}>
        <ScopeChips
          tags={tags}
          onRemove={(tag) =>
            setTags((current) => current.filter((item) => tagKey(item) !== tagKey(tag)))
          }
        />
        <form
          data-typing={composerTyping}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setComposerTyping(false);
            }
          }}
          onClick={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              !target.closest(
                'button, a, input, textarea, [role=listbox], .scope-menu, .slash-menu, .query-menu-panel',
              )
            ) {
              const input = textareaRef.current;
              if (input) {
                if (event.detail > 0) input.dataset.focusOrigin = 'pointer';
                input.focus({ preventScroll: true });
              }
            }
          }}
          onSubmit={form.handleSubmit((value) => {
            if (isReminderText(value.question) && !matchingCommands(value.question).length) {
              void setReminder(value.question);
              return;
            }
            if (matchingCommands(value.question).length) {
              form.setError('question', { message: 'Choose a slash command or type a question.' });
              return;
            }
            if (
              value.mode === 'synthesis' &&
              models &&
              (catalog.isPending || catalog.error || !catalog.data?.length)
            ) {
              form.setError('modelId', {
                message: 'An enabled model catalog must be available before submitting.',
              });
              return;
            }
            if (
              value.mode === 'synthesis' &&
              value.modelId &&
              !catalog.data?.some((model) => model.id === value.modelId)
            ) {
              form.setError('modelId', { message: 'Choose an available model.' });
              return;
            }
            if (busy) return;
            pulseGlow(sendGlow.current);
            const keywords = value.mode === 'search' ? { match: 'keywords' as const } : {};
            const input: QueryInput = {
              question: value.question,
              mode: value.mode,
              ...keywords,
              entitySearch,
              conversationId: conversation.id,
              previousQuestions: conversation.turns
                .filter((turn) => !turn.deleted)
                .slice(-20)
                .map((turn) => turn.input.question),
              history: conversationHistory(conversation.turns),
              ...(value.mode === 'synthesis'
                ? {
                    tone: value.tone ?? 'balanced',
                    ...(deep ? { deep: true } : {}),
                    ...(value.modelId ? { modelId: value.modelId } : {}),
                  }
                : {}),
              ...scopeInput(tags),
              ...(patternOptions.regex ? { regex: true } : {}),
              ...(patternOptions.ocr ? {} : { ocr: false }),
            };
            setCancelled(false);
            const id = history.remember(input, serviceMode === 'demo');
            setConversation((previous) => ({
              ...previous,
              historyId: id,
              submitted: input,
              turns: [
                ...previous.turns,
                { id, input, ...(tags.length ? { tags: [...tags] } : {}) },
              ],
            }));
            form.setValue('question', '');
            clearUnsent(user?.id);
            setComposerTyping(false);
            if (chatId !== conversation.id)
              navigate('/?chat=' + encodeURIComponent(conversation.id), { replace: true });
          })}
          noValidate
        >
          <SlashCommands
            question={question}
            textarea={textareaRef}
            busy={busy}
            models={catalog.data ?? []}
            loading={catalog.isFetching}
            modelError={catalog.error?.message}
            loadModels={() => {
              void catalog.refetch();
            }}
            mode={mode}
            modelId={modelId}
            tone={tone}
            onMode={(value) => {
              form.setValue('mode', value);
              form.clearErrors('modelId');
            }}
            onModel={(value) => {
              form.setValue('mode', 'synthesis');
              form.setValue('modelId', value || undefined);
              form.clearErrors('modelId');
            }}
            onTone={(value) => form.setValue('tone', value)}
            onDone={() => {
              form.setValue('question', '');
              form.clearErrors('question');
              setComposerTyping(false);
            }}
            onInsert={insertText}
          />
          {!isReminderText(question) && (
            <ScopePicker
              question={question}
              textarea={textareaRef}
              chosen={tags}
              explicit={scopeOpen && !busy}
              trigger={scopeTrigger}
              onDismiss={() => setScopeOpen(false)}
              onPick={(tag, rest) => {
                setScopeOpen(false);
                setTags((current) => [...current, tag]);
                insertText(rest);
              }}
            />
          )}
          <ReminderAssist
            question={question}
            textarea={textareaRef}
            chats={chatChoices}
            notes={noteChoices}
            pages={pageChoices}
            error={reminderError}
            onChange={(text) => insertText(text)}
            onSet={(due) => {
              void setReminder(question, due);
            }}
            onDue={rememberDue}
          />
          <label className="sr-only" htmlFor="question">
            Your question
          </label>
          <textarea
            {...form.register('question')}
            onPointerDown={(event) => {
              event.currentTarget.dataset.focusOrigin = 'pointer';
            }}
            onBlur={(event) => {
              delete event.currentTarget.dataset.focusOrigin;
              void form.register('question').onBlur(event);
            }}
            onInput={(event) => {
              setComposerTyping(true);
              // Typing @ at the start of a word opens the Add sources panel (the @ itself is not kept in the question).
              const box = event.currentTarget;
              const at = box.selectionStart ?? box.value.length;
              if (
                !busy &&
                !isReminderText(box.value) &&
                box.value[at - 1] === '@' &&
                (at === 1 || /\s/.test(box.value[at - 2] ?? ''))
              ) {
                insertText(box.value.slice(0, at - 1) + box.value.slice(at), at - 1);
                setScopeOpen(true);
              }
            }}
            onFocus={(event) => {
              // A box that only holds spaces looks empty, so the caret starts at the beginning rather than after them.
              const box = event.currentTarget;
              if (box.value && !box.value.trim()) {
                box.value = '';
                form.setValue('question', '', { shouldDirty: false });
                box.setSelectionRange(0, 0);
              }
            }}
            onCompositionStart={() => {
              setComposerTyping(true);
            }}
            ref={(element) => {
              form.register('question').ref(element);
              textareaRef.current = element;
            }}
            id="question"
            rows={1}
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229 ||
                event.altKey
              )
                return;
              const textarea = event.currentTarget;
              const modifier = event.ctrlKey || event.metaKey;
              const put = (text: string, caret: number) => {
                event.preventDefault();
                setComposerTyping(true);
                textarea.value = text;
                form.setValue('question', text, { shouldDirty: true });
                textarea.setSelectionRange(caret, caret);
              };
              if (event.shiftKey) {
                // Shift + Enter starts a new question block at the cursor; the words after the cursor move into it.
                const split = splitQuestionAt(textarea.value, textarea.selectionStart);
                put(split.text, split.caret);
                return;
              }
              const shouldSend = sendKey === 'enter' ? !modifier : modifier;
              if (shouldSend) {
                event.preventDefault();
                if (!busy) textarea.form?.requestSubmit();
              } else if (modifier) {
                // Ctrl + Enter (when Enter sends) adds a plain new line inside the current question.
                const at = textarea.selectionStart;
                put(
                  textarea.value.slice(0, at) + '\n' + textarea.value.slice(textarea.selectionEnd),
                  at + 1,
                );
              }
            }}
            maxLength={2000}
            disabled={busy}
            placeholder={
              conversation.turns.length ? 'Ask a follow-up…' : 'Ask your company knowledge'
            }
            aria-invalid={Boolean(form.formState.errors.question)}
            aria-describedby="composer-help question-error"
          />
          {/^\s*1[.)]\s/.test(question) && (
            <p className="multi-hint" role="status">
              Shift + Enter starts the next question at the cursor.
            </p>
          )}
          <p id="question-error" className="field-error">
            {form.formState.errors.question?.message}
          </p>
          {form.formState.errors.modelId && (
            <p className="field-error" role="alert">
              {form.formState.errors.modelId.message}
            </p>
          )}
          {mode === 'synthesis' && catalog.error && (
            <ServiceFailure
              error={catalog.error}
              onRetry={() => {
                void catalog.refetch();
              }}
            />
          )}
          <div className="composer-preferences">
            <Button
              ref={scopeTrigger}
              iconOnly
              variant="ghost"
              className="composer-source-trigger"
              type="button"
              title="Add sources"
              aria-haspopup="dialog"
              aria-expanded={scopeOpen && !busy}
              disabled={busy || isReminderText(question)}
              onClick={() => setScopeOpen((value) => !value)}
            >
              <FolderAdd20Regular aria-hidden="true" />
            </Button>
          </div>
          <div className="composer-actions">
            {modeControl}
            <div className="composer-send-slot">
              <span className="composer-send-glow" ref={sendGlow} aria-hidden="true" />
              {busy ? (
                <Button
                  iconOnly
                  type="button"
                  aria-label="Cancel request"
                  onClick={() => {
                    void client.cancelQueries({
                      queryKey: ['ask', user?.id, submitted, historyId],
                      exact: true,
                    });
                    setSubmitted(null);
                    form.setValue('question', submitted?.question ?? '');
                    setCancelled(true);
                  }}
                >
                  <Square aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  iconOnly
                  type="submit"
                  disabled={!question.trim() || matchingCommands(question).length > 0}
                  title={sendKey === 'enter' ? 'Send (Enter)' : 'Send (Ctrl / Command + Enter)'}
                  aria-label="Submit question"
                >
                  <ArrowSend aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
          <p id="composer-help" className="sr-only">
            {sendKey === 'enter'
              ? 'Enter sends; Shift + Enter starts a new question at the cursor; Ctrl + Enter adds a line.'
              : 'Ctrl + Enter sends; Enter adds a line; Shift + Enter starts a new question at the cursor.'}
          </p>
        </form>
      </Surface>
      {conversation.turns.length > 0 &&
        cornerSlot &&
        createPortal(
          <div className="chat-export-corner">
            <ChatExport conversation={conversation} openBelow />
          </div>,
          cornerSlot,
        )}
      {cancelled && (
        <p className="muted" role="status">
          Request cancelled. Your question is ready to edit or send again.
        </p>
      )}
    </div>
  );
}
