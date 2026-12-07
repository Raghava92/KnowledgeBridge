import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { chatTitle } from '../../domain/chatTitle';
import { useQuery } from '@tanstack/react-query';
import {
  Alert20Regular,
  BookOpen20Regular,
  BookQuestionMark20Regular,
  BrainCircuit20Regular,
  ChartMultiple20Regular,
  Chat20Regular,
  Clock20Regular,
  DocumentText20Regular,
  Edit20Regular,
  Folder20Regular,
  Collections20Regular,
  Notebook20Regular,
  People20Regular,
  Person20Regular,
  PlugConnected20Regular,
  Search20Regular,
  Settings20Regular,
  ShieldKeyhole20Regular,
  Sparkle20Regular,
  Tag20Regular,
  TaskListSquareLtr20Regular,
} from '../../components/ui/appIcons';
import type { ReactNode } from 'react';
import { matchesSearch, rankSearch, searchWords, searchable } from '../../domain/search';
import { useScopeOptions } from '../ask/ScopeTags';
import { noteText } from '../../domain/noteText';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { useQueryHistory } from '../ask/QueryHistory';
import { useLibrary } from '../library/useLibrary';
import { notificationLink, useNotifications } from '../notifications/useNotifications';
import { Button } from '../../components/primitives';
import { PaletteDialog } from '../../components/ui/PaletteDialog';
import { SearchField } from '../../components/ui/SearchField';
import { settingDestination, settingsSections } from '../../components/layout/settingsSections';
import { workspaceCommands } from './workspaceCommands';

export type Entry = {
  id: string;
  group: string;
  title: string;
  detail: string;
  text: string;
  icon: ReactNode;
} & ({ to: string; focus?: never } | { to?: never; focus: HTMLElement });

function visibleControls(): Entry[] {
  const page = document.getElementById('main-content');
  if (!page) return [];
  const seen = new Set<string>();
  return [
    ...page.querySelectorAll<HTMLElement>('button, summary, input, select, textarea'),
  ].flatMap((element, index): Entry[] => {
    if (
      !element.getClientRects().length ||
      element.closest('dialog, [hidden], [aria-hidden=true]') ||
      element.matches(':disabled')
    )
      return [];
    const label =
      element.getAttribute('aria-label') ??
      (element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement
        ? element.labels?.[0]?.textContent
        : element.textContent);
    const title = label?.trim();
    if (!title || title.length > 100 || seen.has(title)) return [];
    seen.add(title);
    return [
      {
        id: 'current-control-' + index,
        group: 'On this page',
        title,
        detail: 'Go to control',
        text: title,
        focus: element,
        icon: <Search20Regular aria-hidden="true" />,
      },
    ];
  });
}

type Page = { title: string; to: string; words: string; icon: ReactNode; admin?: boolean };
const pages = (admin: boolean): Page[] =>
  [
    {
      title: 'New chat',
      to: '/',
      words: 'ask question chat search home',
      icon: <Edit20Regular aria-hidden="true" />,
    },
    {
      title: 'Collections',
      to: '/collections',
      words: 'history chats notebook prompts saved requests reviews reports',
      icon: <Collections20Regular aria-hidden="true" />,
    },
    {
      title: 'Notebook',
      to: '/collections?tab=notebook',
      words: 'notes bookmarks saved answers highlights todo',
      icon: <Notebook20Regular aria-hidden="true" />,
    },
    {
      title: 'Prompts',
      to: '/collections?tab=prompts',
      words: 'saved prompts templates',
      icon: <Sparkle20Regular aria-hidden="true" />,
    },
    {
      title: 'Notifications',
      to: '/notifications',
      words: 'alerts reminders security notices',
      icon: <Alert20Regular aria-hidden="true" />,
    },
    {
      title: 'Reminders',
      to: '/notifications?tab=reminders',
      words: 'remind todo due',
      icon: <Clock20Regular aria-hidden="true" />,
    },
    {
      title: 'Requests and reviews',
      to: '/collections?tab=requests',
      words: 'workspace requests reviews missing knowledge',
      icon: <Folder20Regular aria-hidden="true" />,
    },
    {
      title: 'Plugins',
      to: '/plugins',
      words: 'integrations slack github confluence google drive teams connect',
      icon: <PlugConnected20Regular aria-hidden="true" />,
    },
    {
      title: 'Analytics',
      to: '/usage',
      words: 'usage requests tokens cost price speed models employees reports system health',
      icon: <ChartMultiple20Regular aria-hidden="true" />,
    },
    {
      title: 'Settings',
      to: '/settings',
      words: 'appearance theme font preferences shortcuts guide slash commands',
      icon: <Settings20Regular aria-hidden="true" />,
    },
    {
      title: 'Security settings',
      to: '/settings?section=security',
      words: 'password passkey authenticator two factor backup codes recovery sign in',
      icon: <ShieldKeyhole20Regular aria-hidden="true" />,
    },
    {
      title: 'Guide',
      to: '/settings?section=guide',
      words: 'help how to slash commands documentation reminders rem',
      icon: <BookQuestionMark20Regular aria-hidden="true" />,
    },
    {
      title: 'Account',
      to: '/account',
      words: 'profile photo name password sign out',
      icon: <Person20Regular aria-hidden="true" />,
    },
    {
      title: 'Knowledge',
      to: '/knowledge',
      words: 'documents sources upload files trash maintenance cache',
      icon: <BookOpen20Regular aria-hidden="true" />,
      admin: true,
    },
    {
      title: 'AI models',
      to: '/models',
      words: 'model provider key pricing default trash',
      icon: <BrainCircuit20Regular aria-hidden="true" />,
      admin: true,
    },
    {
      title: 'Access',
      to: '/access',
      words: 'people users groups roles trash activity log cache maintenance system',
      icon: <People20Regular aria-hidden="true" />,
      admin: true,
    },
  ].filter((page) => admin || !page.admin);

/** One list of everything you can reach in the app. Every word typed must be found somewhere in an entry, in any order. */
export function useEntries(): { entries: Entry[]; loading: boolean } {
  const { user } = useSession();
  const { knowledge, modelAdmin, access, plugins } = useServices();
  const history = useQueryHistory();
  const admin = user?.role === 'ADMIN';
  const bookmarks = useLibrary('bookmark');
  const notes = useLibrary('note');
  const prompts = useLibrary('prompt');
  const alerts = useNotifications();
  const documents = useQuery({
    queryKey: ['search-knowledge', user?.id],
    enabled: admin,
    staleTime: 60_000,
    queryFn: ({ signal }) => knowledge.list(signal),
  });
  const models = useQuery({
    queryKey: ['model-admin', user?.id],
    enabled: Boolean(admin && modelAdmin),
    staleTime: 60_000,
    queryFn: ({ signal }) => (modelAdmin ? modelAdmin.list(signal) : Promise.resolve([])),
  });
  const scope = useScopeOptions('all');
  const people = useQuery({
    queryKey: ['search-people', user?.id],
    enabled: Boolean(admin && access),
    staleTime: 60_000,
    queryFn: async ({ signal }) => (access ? access.users(signal) : []),
  });
  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const page of pages(admin))
      out.push({
        id: 'page-' + page.to,
        group: 'Pages',
        title: page.title,
        detail: '',
        text: page.title + ' ' + page.words,
        to: page.to,
        icon: page.icon,
      });
    for (const section of settingsSections) {
      const Icon = section.icon;
      for (const field of section.fields) {
        const to = settingDestination(section.id, field);
        out.push({
          id: 'setting-' + to,
          group: 'Settings',
          title: field,
          detail: section.label,
          text: field + ' ' + section.label + ' settings',
          to,
          icon: <Icon aria-hidden="true" />,
        });
      }
    }
    for (const command of workspaceCommands) {
      if (
        (command.admin && !admin) ||
        (command.service === 'plugins' && !plugins) ||
        (command.service === 'models' && !modelAdmin?.setEnabled) ||
        (command.service === 'model-trash' && !modelAdmin?.listTrash) ||
        (command.service === 'access' && !access)
      )
        continue;
      out.push({
        id: 'command-' + command.title,
        group: command.group ?? 'Actions',
        title: command.title,
        detail: command.area,
        text: command.title + ' ' + command.area + ' ' + command.words,
        to: command.to,
        icon: <command.icon aria-hidden="true" />,
      });
    }
    const chats = [
      history.conversation,
      ...history.entries.filter((entry) => entry.id !== history.conversation.id),
    ].filter((chat) => chat.turns.length > 0);
    for (const chat of chats) {
      const questions = chat.turns
        .filter((turn) => !turn.deleted)
        .map((turn) => turn.input.question);
      out.push({
        id: 'chat-' + chat.id,
        group: 'Chats',
        title: chat.title ?? chatTitle(questions),
        detail: questions.length + (questions.length === 1 ? ' question' : ' questions'),
        text: (chat.title ?? '') + ' ' + questions.join(' '),
        to: '/?chat=' + encodeURIComponent(chat.id),
        icon: <Chat20Regular aria-hidden="true" />,
      });
    }
    for (const item of [...(notes.items.data ?? []), ...(bookmarks.items.data ?? [])]) {
      out.push({
        id: 'note-' + item.id,
        group: 'Notebook',
        title: item.title,
        detail: item.kind === 'note' ? 'Note' : 'Saved answer',
        text:
          item.title +
          ' ' +
          item.body +
          ' ' +
          noteText(item.content) +
          ' ' +
          (item.highlights ?? []).join(' '),
        to: '/collections/notes/' + item.id,
        icon: <Notebook20Regular aria-hidden="true" />,
      });
    }
    for (const item of notes.items.data ?? []) {
      if (!item.content || !item.content.includes('taskItem')) continue;
      const doc = new DOMParser().parseFromString(item.content, 'text/html');
      doc.querySelectorAll('li[data-type="taskItem"]').forEach((task, index) => {
        const text = (task.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text)
          out.push({
            id: 'todo-' + item.id + '-' + index,
            group: 'To-dos',
            title: text,
            detail:
              (task.getAttribute('data-checked') === 'true' ? 'Done · ' : 'To do · ') + item.title,
            text: text + ' todo task ' + item.title,
            to: '/collections/notes/' + item.id,
            icon: <TaskListSquareLtr20Regular aria-hidden="true" />,
          });
      });
    }
    for (const item of prompts.items.data ?? [])
      out.push({
        id: 'prompt-' + item.id,
        group: 'Prompts',
        title: item.title,
        detail: 'Prompt',
        text: item.title + ' ' + item.body,
        to: '/collections?tab=prompts',
        icon: <Sparkle20Regular aria-hidden="true" />,
      });
    for (const item of alerts.reminders.data ?? [])
      out.push({
        id: 'reminder-' + item.id,
        group: 'Reminders',
        title: item.title,
        detail: item.doneAt
          ? 'Done'
          : 'Due ' +
            new Date(item.dueAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }),
        text:
          item.title + ' reminder remind ' + (item.noteTitle ?? '') + ' ' + (item.chatTitle ?? ''),
        to: '/notifications?tab=reminders',
        icon: <Clock20Regular aria-hidden="true" />,
      });
    for (const item of alerts.list.data ?? [])
      out.push({
        id: 'notice-' + item.id,
        group: 'Notifications',
        title: item.title,
        detail:
          item.kind === 'security' ? 'Security' : item.kind === 'reminder' ? 'Reminder' : 'Notice',
        text: item.title + ' ' + (item.body ?? '') + ' ' + item.kind,
        to: notificationLink(item),
        icon: <Alert20Regular aria-hidden="true" />,
      });
    for (const item of documents.data ?? [])
      out.push({
        id: 'doc-' + item.id,
        group: 'Knowledge',
        title: item.title,
        detail: item.owner,
        text:
          item.title +
          ' ' +
          (item.description ?? '') +
          ' ' +
          (item.fileName ?? '') +
          ' ' +
          (item.entities ?? []).map((tag) => tag.name).join(' '),
        to: '/sources/' + encodeURIComponent(item.id),
        icon: <DocumentText20Regular aria-hidden="true" />,
      });
    for (const item of models.data ?? [])
      out.push({
        id: 'model-' + item.id,
        group: 'AI models',
        title: item.name,
        detail: item.providerModel,
        text: item.name + ' ' + item.providerModel + ' ' + (item.provider ?? ''),
        to: '/models',
        icon: <BrainCircuit20Regular aria-hidden="true" />,
      });
    for (const item of (people.data ?? []) as Array<{
      id: string;
      name: string;
      email: string;
      role: string;
    }>)
      out.push({
        id: 'person-' + item.id,
        group: 'People',
        title: item.name,
        detail: item.email,
        text: item.name + ' ' + item.email + ' ' + item.role,
        to: '/access',
        icon: <People20Regular aria-hidden="true" />,
      });
    // Folders, each plugin and each of its sources, and the people, projects and teams tagged on knowledge.
    for (const tag of scope) {
      if (tag.kind === 'folder')
        out.push({
          id: 'folder-' + tag.id,
          group: 'Folders',
          title: tag.label,
          detail: tag.detail,
          text: tag.label + ' ' + tag.detail + ' folder',
          to: admin ? '/knowledge/folders/' + encodeURIComponent(tag.id) : '/',
          icon: <Folder20Regular aria-hidden="true" />,
        });
      else if (tag.kind === 'plugin')
        out.push({
          id: 'plugin-' + tag.provider + '-' + (tag.source ?? ''),
          group: 'Plugins',
          title: tag.label,
          detail: tag.detail,
          text: tag.label + ' ' + tag.provider + ' plugin integration',
          to: '/plugins',
          icon: <PlugConnected20Regular aria-hidden="true" />,
        });
      else if (tag.kind === 'entity')
        out.push({
          id: 'entity-' + tag.name.toLowerCase(),
          group: 'Entities',
          title: tag.label,
          detail: tag.detail,
          text: tag.label + ' ' + tag.detail + ' entity',
          to: admin ? '/knowledge' : '/',
          icon: <Tag20Regular aria-hidden="true" />,
        });
    }
    return out;
  }, [
    admin,
    history.conversation,
    history.entries,
    notes.items.data,
    bookmarks.items.data,
    prompts.items.data,
    alerts.reminders.data,
    alerts.list.data,
    documents.data,
    models.data,
    people.data,
    scope,
    plugins,
    modelAdmin,
    access,
  ]);
  return { entries, loading: bookmarks.items.isPending || notes.items.isPending };
}

function Palette({
  visible,
  onClose,
  onExited,
}: {
  visible: boolean;
  onClose: () => void;
  onExited: () => void;
}) {
  const navigate = useNavigate();
  const { entries: workspace, loading } = useEntries();
  const [currentControls] = useState(visibleControls);
  const entries = useMemo(() => {
    const indexed = new Set(workspace.map((item) => item.title));
    return [...workspace, ...currentControls.filter((item) => !indexed.has(item.title))];
  }, [workspace, currentControls]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const prepared = useMemo(
    () => entries.map((entry) => ({ entry, index: searchable(entry.title, entry.text) })),
    [entries],
  );
  const results = useMemo(() => {
    const words = searchWords(query);
    if (!words.length)
      return {
        shown: entries.filter((entry) => entry.group === 'Pages').slice(0, 8),
        partial: false,
      };
    // Best first: title matches, then words in the text, then near spellings; each group keeps its best entry's place.
    const full = prepared
      .map((item) => ({ entry: item.entry, score: rankSearch(item.index, query) }))
      .filter((item) => item.score > 0);
    if (full.length)
      return {
        shown: full
          .sort((a, b) => b.score - a.score)
          .slice(0, 40)
          .map((item) => item.entry),
        partial: false,
      };
    // Nothing has every word: show what has at least one, best first.
    const scored = entries
      .map((entry) => ({
        entry,
        hits: words.filter((word) => matchesSearch(entry.title + ' ' + entry.text, word)).length,
      }))
      .filter((item) => item.hits > 0);
    return {
      shown: scored
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 40)
        .map((item) => item.entry),
      partial: true,
    };
  }, [entries, prepared, query]);
  const destination = useRef<Entry | null>(null);
  const open = (entry: Entry) => {
    destination.current = entry;
    onClose();
  };
  const groups = [...new Set(results.shown.map((entry) => entry.group))];
  const ordered = groups.flatMap((group) => results.shown.filter((entry) => entry.group === group));
  return (
    <PaletteDialog
      open={visible}
      title="Search everything"
      className="search-dialog"
      onClose={onClose}
      onExited={() => {
        onExited();
        const entry = destination.current;
        if (entry?.to) void navigate(entry.to);
        else if (entry?.focus?.isConnected) {
          entry.focus.focus({ preventScroll: true });
          entry.focus.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }}
    >
      <div
        className="search-palette"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.target instanceof HTMLButtonElement) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((value) => Math.max(0, Math.min(ordered.length - 1, value + 1)));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((value) => Math.max(0, value - 1));
          } else if (event.key === 'Enter' && ordered[active]) {
            event.preventDefault();
            open(ordered[active]);
          }
        }}
      >
        <SearchField
          label="Search everything"
          autoFocus
          value={query}
          onChange={(value) => {
            setQuery(value);
            setActive(0);
          }}
        />
        <div className="search-palette-results" role="listbox" aria-label="Results">
          {results.partial && (
            <p className="muted search-palette-note" role="status">
              No entry has all those words. Showing entries with some of them.
            </p>
          )}{' '}
          {query.trim() && ordered.length === 0 && (
            <p className="muted search-palette-note" role="status">
              {loading ? 'Looking…' : 'Nothing found. Try fewer or different words.'}
            </p>
          )}
          {groups.map((group) => (
            <section key={group} aria-label={group}>
              <h3>{group}</h3>
              {ordered
                .filter((entry) => entry.group === group)
                .map((entry) => {
                  const index = ordered.indexOf(entry);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={index === active}
                      data-active={index === active}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => open(entry)}
                    >
                      <span className="search-result-icon">{entry.icon}</span>
                      <span className="search-result-text">
                        <strong>{entry.title}</strong>
                        {entry.detail && <small>{entry.detail}</small>}
                      </span>
                    </button>
                  );
                })}
            </section>
          ))}
        </div>
      </div>
    </PaletteDialog>
  );
}

/** The sidebar's search: opens a box that searches the whole app (Ctrl + Shift + K). */
export function UniversalSearchButton({ collapsed }: { collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  // The palette stays mounted until its exit finishes, so its results stay on screen while it closes.
  const [mounted, setMounted] = useState(false);
  const show = () => {
    setMounted(true);
    setOpen(true);
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMounted(true);
        setOpen(true);
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  return (
    <>
      <Button
        variant="ghost"
        className="sidebar-search"
        title="Search everything (Ctrl + Shift + K)"
        aria-label="Search everything"
        onClick={show}
      >
        <Search20Regular aria-hidden="true" />
        {!collapsed && <span className="sidebar-search-text">Search</span>}
        {!collapsed && <kbd>Ctrl Shift K</kbd>}
      </Button>
      {mounted && (
        <Palette visible={open} onClose={() => setOpen(false)} onExited={() => setMounted(false)} />
      )}
    </>
  );
}
