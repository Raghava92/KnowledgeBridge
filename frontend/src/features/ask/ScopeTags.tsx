import { Presence } from '../../motion/Presence';
import { MotionPopup, MotionPortal } from '../../motion/MotionPopup';
import { PaletteDialog } from '../../components/ui/PaletteDialog';
import { SearchField } from '../../components/ui/SearchField';
import { Button } from '../../components/primitives';
import { useRecentActivity } from '../../components/ui/MetadataDialog';
import { adjacentColumn } from './columnNavigation';
import type { KnowledgeListItem } from '../../domain/knowledge';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Dismiss12Regular,
  Document20Regular,
  Folder20Regular,
  NumberSymbol16Regular,
  Tag20Regular,
} from '../../components/ui/appIcons';
import { entityKindLabels } from '../../domain/entities';
import type { EntityChoice } from '../../domain/entities';
import { matchesSearch } from '../../domain/search';
import { ItemIcon } from '../../components/ui/ItemIcon';
import type { ServiceError } from '../../services/errors';
import type { PluginProfile } from '../../services/pluginService';
import type { Integration } from '../../services/integrationService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { useFolders } from '../knowledge/folders';

/**
 * One tag in the chat box. @ tags (a knowledge folder, a whole plugin, or one source inside it) limit where the question
 * searches; # tags (a person, project or team) are supporting metadata that lift the items about them.
 */
export type ScopeTag =
  | { kind: 'folder'; id: string; label: string; detail: string; parent?: string; recent?: number }
  | {
      kind: 'plugin';
      provider: string;
      source: string | null;
      label: string;
      detail: string;
      icon?: string | null | undefined;
    }
  | { kind: 'entity'; name: string; label: string; detail: string }
  | { kind: 'item'; id: string; label: string; detail: string; recent?: number };

/** A stable identity for one tag, so the same folder, source or entity is never tagged twice. */
export const tagKey = (tag: ScopeTag) =>
  tag.kind === 'folder'
    ? 'folder:' + tag.id
    : tag.kind === 'item'
      ? 'item:' + tag.id
      : tag.kind === 'entity'
        ? 'entity:' + tag.name.toLowerCase()
        : 'plugin:' + tag.provider + ':' + (tag.source ?? '');

const TAGS_KEY = 'kb.chatTags.';

/** A conversation's tags from this browser session; empty for a new chat or when storage is unavailable. */
export function readTags(conversationId: string): ScopeTag[] {
  try {
    const raw = sessionStorage.getItem(TAGS_KEY + conversationId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (tag): tag is ScopeTag =>
            typeof tag === 'object' &&
            tag !== null &&
            (tag.kind === 'folder' ||
              tag.kind === 'plugin' ||
              tag.kind === 'entity' ||
              tag.kind === 'item') &&
            typeof tag.label === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

/** Keeps a conversation's tags for this browser session (cleared with the session, like the chats themselves). */
export function saveTags(conversationId: string, tags: readonly ScopeTag[]): void {
  try {
    if (tags.length) sessionStorage.setItem(TAGS_KEY + conversationId, JSON.stringify(tags));
    else sessionStorage.removeItem(TAGS_KEY + conversationId);
  } catch {
    /* private window: tags then last as long as the page */
  }
}

/** The @ or # word being typed at the end of the question ("@fin", "#atl"), or null. */
export function pendingTag(
  question: string,
): { trigger: '@' | '#'; filter: string; start: number } | null {
  // Up to four words after @ or #, so "policy leave" finds "Leave policy" (any word order, like universal search).
  const match = /(^|\s)([@#])((?:[^\s@#]+ ?){0,4})$/.exec(question);
  if (!match) return null;
  return {
    trigger: match[2] === '#' ? '#' : '@',
    filter: match[3] ?? '',
    start: match.index + (match[1] ?? '').length,
  };
}

/** What a question's tags send to the server: folder ids, plugin sources and entity names. */
export function scopeInput(tags: readonly ScopeTag[]) {
  const folderIds = tags.flatMap((tag) => (tag.kind === 'folder' ? [tag.id] : []));
  const sources = tags.flatMap((tag) =>
    tag.kind === 'plugin'
      ? [{ provider: tag.provider, ...(tag.source ? { source: tag.source } : {}) }]
      : [],
  );
  const entities = tags.flatMap((tag) => (tag.kind === 'entity' ? [tag.name] : []));
  const itemIds = tags.flatMap((tag) => (tag.kind === 'item' ? [tag.id] : []));
  return {
    ...(folderIds.length ? { folderIds } : {}),
    ...(sources.length ? { sources } : {}),
    ...(entities.length ? { entities } : {}),
    ...(itemIds.length ? { itemIds } : {}),
  };
}

function entityDetail(choice: EntityChoice) {
  const where = [
    choice.items ? choice.items + (choice.items === 1 ? ' item' : ' items') : '',
    choice.folders ? choice.folders + (choice.folders === 1 ? ' folder' : ' folders') : '',
  ]
    .filter(Boolean)
    .join(', ');
  return entityKindLabels[choice.kind] + (where ? ' · ' + where : '');
}

/**
 * Everything @ can tag, folders first: every knowledge folder this person can see, then every enabled plugin as a whole
 * app followed by its configured sources (Teams channels, Slack channels, Drive folders, mail folders). Everything #
 * can tag: the people, projects and teams on readable items and folders. 'all' gives both lists, for the app-wide search.
 */
export function useScopeOptions(trigger: '@' | '#' | 'all' | null): ScopeTag[] {
  const folders = useFolders();
  const { integrations, entities, knowledge, plugins: pluginProfiles } = useServices();
  const { user } = useSession();
  const plugins = useQuery<Integration[], ServiceError>({
    queryKey: ['integrations', user?.id],
    enabled: Boolean(integrations) && (trigger === '@' || trigger === 'all'),
    staleTime: 60_000,
    queryFn: ({ signal }) => (integrations ? integrations.list(signal) : Promise.resolve([])),
  });
  // Plugins an administrator added (an API read into Knowledge, or MCP tools): taggable once they are on.
  const added = useQuery<PluginProfile[], ServiceError>({
    queryKey: ['custom-plugins', user?.id],
    enabled: Boolean(pluginProfiles) && (trigger === '@' || trigger === 'all'),
    staleTime: 60_000,
    queryFn: ({ signal }) => (pluginProfiles ? pluginProfiles.custom(signal) : Promise.resolve([])),
  });
  // Knowledge files, so a question can be limited to one file as well as a folder.
  const activity = useRecentActivity(trigger === '@');
  const files = useQuery<KnowledgeListItem[], ServiceError>({
    queryKey: ['scope-knowledge-files', user?.id],
    enabled: trigger === '@' || trigger === 'all',
    staleTime: 0,
    queryFn: ({ signal }) => knowledge.list(signal),
  });
  const choices = useQuery<EntityChoice[], ServiceError>({
    queryKey: ['entity-choices', user?.id],
    enabled: trigger === '#' || trigger === 'all',
    staleTime: 60_000,
    queryFn: ({ signal }) => entities.choices(signal),
  });
  return useMemo(() => {
    const tree = new Map((folders.data ?? []).map((folder) => [folder.id, folder]));
    const latest = new Map<string, number>();
    const time = (value?: string | null) => (value ? Date.parse(value) || 0 : 0);
    function markBranch(start: string, stamp: number) {
      const visited = new Set<string>();
      for (
        let at: string | null | undefined = start;
        at && tree.has(at) && !visited.has(at);
        at = tree.get(at)?.parentId
      ) {
        visited.add(at);
        latest.set(at, Math.max(latest.get(at) ?? 0, stamp));
      }
    }
    for (const folder of tree.values()) {
      markBranch(
        folder.id,
        Math.max(
          time(folder.createdAt),
          time(folder.updatedAt),
          time(activity.data?.folders[folder.id]),
        ),
      );
    }
    const readableFiles = (files.data ?? []).filter((file) => !file.hidden);
    for (const file of readableFiles) {
      if (file.folderId)
        markBranch(
          file.folderId,
          Math.max(time(file.createdAt), time(activity.data?.items[file.id])),
        );
    }
    const tagged = (choices.data ?? []).map((choice): ScopeTag => ({
      kind: 'entity',
      name: choice.name,
      label: choice.name,
      detail: entityDetail(choice),
    }));
    if (trigger === '#') return tagged;
    return [
      ...[...tree.values()].map((folder): ScopeTag => {
        const steps = folder.path.split(' › ');
        return {
          kind: 'folder',
          id: folder.id,
          recent: latest.get(folder.id) ?? 0,
          label: folder.name,
          detail: folder.path,
          ...(steps.length > 1 ? { parent: steps.slice(0, -1).join(' › ') } : {}),
        };
      }),
      ...(plugins.data ?? [])
        .filter((item) => item.enabled !== false)
        .flatMap((item): ScopeTag[] => [
          {
            kind: 'plugin',
            provider: item.provider,
            source: null,
            label: item.name,
            detail: 'Everything synced from ' + item.name,
            icon: item.icon,
          },
          ...item.scopes.map((source): ScopeTag => ({
            kind: 'plugin',
            provider: item.provider,
            source,
            label: item.name + ' › ' + source,
            detail: item.name,
            icon: item.icon,
          })),
        ]),
      ...(added.data ?? [])
        .filter((item) => item.enabled)
        .map((item): ScopeTag => ({
          kind: 'plugin',
          provider: item.key,
          source: null,
          label: item.name,
          detail:
            item.active === 'mcp'
              ? item.name + ' tools (MCP)'
              : 'Everything synced from ' + item.name,
          icon: item.icon ?? null,
        })),
      ...readableFiles.map((item): ScopeTag => ({
        kind: 'item',
        id: item.id,
        label: item.title,
        detail: (item.folderId && tree.get(item.folderId)?.path) || 'Knowledge file',
        recent: Math.max(time(item.createdAt), time(activity.data?.items[item.id])),
      })),
      ...(trigger === 'all' ? tagged : []),
    ];
  }, [trigger, folders.data, plugins.data, added.data, files.data, choices.data, activity.data]);
}

/** Last activity recorded for a file or folder. */
const recency = (tag: ScopeTag) =>
  tag.kind === 'folder' || tag.kind === 'item' ? (tag.recent ?? 0) : 0;
const byRecent = (a: ScopeTag, b: ScopeTag) =>
  recency(b) - recency(a) || a.label.localeCompare(b.label) || tagKey(a).localeCompare(tagKey(b));

/** How many folders and files the @ menu lists: the most recently added or changed first. */
const RECENT_SOURCES = 10;

/**
 * The @ menu's three columns: the folders and files most recently added or changed ({@link RECENT_SOURCES} each) and every
 * enabled plugin (whole apps until a name is typed, then their sources too). Typing searches each column. The # menu keeps
 * one list of entities.
 */
export function groupTags(matches: ScopeTag[], trigger: '@' | '#', filter: string) {
  if (trigger === '#') return [{ name: 'Entities', items: matches.slice(0, 12) }];
  const searching = filter.trim().length > 0;
  return [
    {
      name: 'Folders',
      items: matches
        .filter((tag) => tag.kind === 'folder')
        .sort(byRecent)
        .slice(0, RECENT_SOURCES),
    },
    {
      name: 'Files',
      items: matches
        .filter((tag) => tag.kind === 'item')
        .sort(byRecent)
        .slice(0, RECENT_SOURCES),
    },
    {
      name: 'Plugins',
      items: matches
        .filter((tag) => tag.kind === 'plugin' && (searching || tag.source === null))
        .sort(byName),
    },
  ];
}

/** Plugins read A to Z, ignoring case and accents; a plugin's own sources follow it. */
const byName = (a: ScopeTag, b: ScopeTag) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }) ||
  tagKey(a).localeCompare(tagKey(b));

export function tagIcon(tag: ScopeTag) {
  if (tag.kind === 'folder') return <Folder20Regular aria-hidden="true" />;
  if (tag.kind === 'item') return <Document20Regular aria-hidden="true" />;
  if (tag.kind === 'entity') return <Tag20Regular aria-hidden="true" />;
  return (
    <ItemIcon
      icon={tag.icon}
      name={tag.source ? tag.detail : tag.label}
      clues={[tag.provider]}
      size="small"
    />
  );
}

/** Anchor the inline picker in viewport coordinates so the chat scrollport cannot crop it. */
function useFloatingPlacement(open: boolean, textarea: RefObject<HTMLTextAreaElement | null>) {
  const [placement, setPlacement] = useState<{
    above: boolean;
    anchor: number;
    left: number;
    height: number;
  }>();
  useEffect(() => {
    const composer = textarea.current?.closest('.query-composer');
    if (!open || !composer) return;
    const measure = () => {
      const rect = composer.getBoundingClientRect();
      const viewport = document.documentElement;
      const above = Math.max(0, rect.top - 20);
      const below = Math.max(0, viewport.clientHeight - rect.bottom - 20);
      const fitsAbove = above >= below;
      const height = Math.min(265, Math.max(above, below));
      const anchor = fitsAbove ? viewport.clientHeight - rect.top + 8 : rect.bottom + 8;
      const left = Math.min(Math.max(rect.left, 12), Math.max(12, viewport.clientWidth - 12));
      setPlacement((current) =>
        current?.above === fitsAbove &&
        current.anchor === anchor &&
        current.left === left &&
        current.height === height
          ? current
          : { above: fitsAbove, anchor, left, height },
      );
    };
    measure();
    const scrollport = composer.closest('main');
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(composer);
    scrollport?.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      scrollport?.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [open, textarea]);
  return placement;
}

/** The pick list under the chat box while an @ or # word is typed; arrow keys and Enter pick, the mouse works too. */
export function ScopePicker({
  question,
  textarea,
  chosen,
  onPick,
  explicit,
  onDismiss,
  trigger,
}: {
  question: string;
  textarea: RefObject<HTMLTextAreaElement | null>;
  chosen: readonly ScopeTag[];
  onPick: (tag: ScopeTag, rest: string) => void;
  explicit?: boolean;
  onDismiss: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const [filter, setFilter] = useState('');
  const [dismissed, setDismissed] = useState<string>();
  const filterInput = useRef<HTMLInputElement>(null);
  const explicitPresent = Boolean(explicit);
  const pending = explicitPresent
    ? { trigger: '@' as const, filter, start: question.length }
    : question === dismissed
      ? null
      : pendingTag(question);
  const options = useScopeOptions(pending?.trigger ?? null);
  const [active, setActive] = useState(0);
  const kind = pending?.trigger;
  const term = pending?.filter ?? '';
  const groups = useMemo(() => {
    if (!kind) return [];
    const taken = new Set(chosen.map(tagKey));
    return groupTags(
      options.filter(
        (tag) =>
          !taken.has(tagKey(tag)) && matchesSearch(tag.label + ' ' + tag.detail, term.trim()),
      ),
      kind,
      term,
    );
  }, [chosen, kind, options, term]);
  const shown = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const reveal = useRef(false);
  const returnToEditor = useRef(false);
  const pick = (tag: ScopeTag) => {
    if (!pending || (explicitPresent && !explicit)) return;
    returnToEditor.current = Boolean(explicit);
    onPick(tag, explicit ? question : question.slice(0, pending.start).replace(/\s+$/, ' '));
  };
  const latest = useRef({ shown, active, pick, groups, question, onDismiss });
  latest.current = { shown, active, pick, groups, question, onDismiss };
  useEffect(() => {
    setActive(0);
  }, [pending?.filter, pending?.trigger]);
  useEffect(() => {
    if (dismissed !== undefined && question !== dismissed) setDismissed(undefined);
  }, [dismissed, question]);
  // Words that match nothing are just the question going on, so the menu steps aside.
  const open = Boolean(
    pending && (explicitPresent || shown.length > 0 || !pending.filter.trim().includes(' ')),
  );
  const root = useRef<HTMLDivElement>(null);
  const placement = useFloatingPlacement(open && !explicitPresent, textarea);
  useLayoutEffect(() => {
    if (!explicitPresent) setFilter('');
  }, [explicitPresent]);
  useEffect(() => {
    if (!open || explicitPresent) return;
    const outside = (event: PointerEvent) => {
      if (
        !(event.target instanceof Node) ||
        root.current?.contains(event.target) ||
        trigger.current?.contains(event.target) ||
        textarea.current === event.target
      )
        return;
      setDismissed(latest.current.question);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, explicitPresent, trigger, textarea]);
  useEffect(() => {
    if (!reveal.current) return;
    reveal.current = false;
    root.current?.querySelector('[data-active=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  useEffect(() => {
    const input = explicit ? filterInput.current : textarea.current;
    if (!input || !open || (explicitPresent && !explicit)) return undefined;
    const key = (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return;
      const now = latest.current;
      if (event.key === 'Escape') {
        if (!explicit) {
          event.preventDefault();
          event.stopPropagation();
          setDismissed(now.question);
        } else if (input instanceof HTMLInputElement && input.value) {
          event.preventDefault();
          now.onDismiss();
        }
        return;
      }
      if (
        explicit &&
        (event.key === 'Tab' ||
          (input instanceof HTMLInputElement &&
            input.value &&
            ['ArrowLeft', 'ArrowRight'].includes(event.key)))
      )
        return;
      if (explicit && event.key === 'Enter' && !now.shown.length) {
        event.preventDefault();
        return;
      }
      if (
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        !now.shown.length
      )
        return;
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter', 'Tab'].includes(event.key))
        return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const next = adjacentColumn(
          now.groups.map((group) => group.items),
          now.shown[now.active],
          event.key === 'ArrowRight' ? 1 : -1,
        );
        if (!next) return;
        event.preventDefault();
        event.stopPropagation();
        reveal.current = true;
        setActive(now.shown.indexOf(next));
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === 'Tab') {
        const tag = now.shown[now.active];
        if (tag) now.pick(tag);
        return;
      }
      reveal.current = true;
      setActive(
        (index) =>
          (index + (event.key === 'ArrowDown' ? 1 : -1) + now.shown.length) % now.shown.length,
      );
    };
    input.addEventListener('keydown', key, true);
    return () => input.removeEventListener('keydown', key, true);
  }, [textarea, trigger, open, explicit, explicitPresent]);
  const filled = pending?.trigger === '#' ? groups.filter((group) => group.items.length) : groups;
  const empty = pending?.trigger === '#' ? 'No matching entities.' : 'No matching sources.';
  const listName = pending?.trigger === '#' ? 'Entities to tag' : 'Folders and plugins to search';
  const inlineStyle = placement && {
    left: placement.left,
    top: placement.above ? 'auto' : placement.anchor,
    bottom: placement.above ? placement.anchor : 'auto',
    maxHeight: placement.height,
    maxWidth: `calc(100dvw - ${placement.left + 12}px)`,
  };
  const Container = explicitPresent ? 'div' : MotionPopup;
  const contents = pending && open && (
    <Container
      ref={root}
      className={
        explicitPresent
          ? 'composer-panel-content source-panel-content'
          : 'scope-menu scope-menu-floating'
      }
      style={explicitPresent ? undefined : inlineStyle}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLButtonElement &&
          ['ArrowLeft', 'ArrowRight'].includes(event.key)
        ) {
          const columns = [...event.currentTarget.querySelectorAll('.scope-picks section')].map(
            (group) => [...group.querySelectorAll<HTMLButtonElement>('button')],
          );
          const next = adjacentColumn(columns, event.target, event.key === 'ArrowRight' ? 1 : -1);
          if (next) {
            event.preventDefault();
            next.focus();
            next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          }
        }
      }}
    >
      {explicitPresent && (
        <SearchField
          inputRef={filterInput}
          label="Find sources"
          placeholder="Find a folder, file or plugin"
          autoFocus
          value={filter}
          onChange={setFilter}
        />
      )}
      {pending.trigger === '#' && (
        <p className="scope-menu-head">Tag what this question is about</p>
      )}
      <div
        className="rem-picks scope-picks"
        data-dialog-scroll={explicitPresent || undefined}
        role="listbox"
        aria-label={listName}
        data-columns={pending.trigger === '@' ? 3 : undefined}
      >
        {!filled.length ? (
          <p className="muted">{empty}</p>
        ) : (
          filled.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <h3>{group.name}</h3>
              {!group.items.length && <p className="muted scope-none">No matches</p>}
              {group.items.map((tag) => {
                const index = shown.indexOf(tag);
                return (
                  <button
                    key={tagKey(tag)}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    data-active={index === active}
                    onMouseDown={(event) => event.preventDefault()}
                    onFocus={() => setActive(index)}
                    onClick={() => pick(tag)}
                  >
                    <span className="search-result-icon">{tagIcon(tag)}</span>
                    <span className="search-result-text">
                      <strong>{tag.label}</strong>
                      {tag.kind === 'folder' ? (
                        tag.parent && (
                          <small className="scope-parent-path" title={tag.parent}>
                            {tag.parent}
                          </small>
                        )
                      ) : (
                        <small title={tag.detail}>{tag.detail}</small>
                      )}
                    </span>
                  </button>
                );
              })}
            </section>
          ))
        )}
      </div>
    </Container>
  );
  return (
    <>
      <PaletteDialog
        open={explicitPresent}
        title="Add sources"
        className="composer-panel source-picker-dialog"
        onClose={onDismiss}
        onExited={() => {
          if (!returnToEditor.current) return;
          returnToEditor.current = false;
          textarea.current?.focus({ preventScroll: true });
        }}
      >
        {explicitPresent && contents}
      </PaletteDialog>
      <Presence>
        {!explicitPresent && contents && (
          <MotionPortal key="scope" target={document.body}>
            {contents}
          </MotionPortal>
        )}
      </Presence>
    </>
  );
}

/** The chosen tags above the question, each removable: where the question searches (@), then what it is about (#). */
export function ScopeChips({
  tags,
  onRemove,
}: {
  tags: readonly ScopeTag[];
  onRemove: (tag: ScopeTag) => void;
}) {
  if (!tags.length) return null;
  const places = tags.filter((tag) => tag.kind !== 'entity');
  const about = tags.filter((tag) => tag.kind === 'entity');
  const chip = (tag: ScopeTag) => (
    <span key={tagKey(tag)} className="ask-scope-chip" data-kind={tag.kind}>
      {tagIcon(tag)}
      <strong>{tag.label}</strong>
      {tag.kind === 'folder' && tag.parent && (
        <small className="scope-sub">{tag.parent.split(' › ').at(-1)}</small>
      )}
      <Button
        iconOnly
        variant="ghost"
        className="ask-scope-clear"
        aria-label={'Remove ' + tag.label}
        title={'Remove ' + tag.label}
        onClick={() => onRemove(tag)}
      >
        <Dismiss12Regular aria-hidden="true" />
      </Button>
    </span>
  );
  return (
    <div className="ask-scope" role="group" aria-label="Question tags">
      {places.length > 0 && (
        <>
          <span className="ask-scope-label">Search in</span>
          {places.map(chip)}
        </>
      )}
      {about.length > 0 && (
        <>
          <span className="ask-scope-label">
            <NumberSymbol16Regular aria-hidden="true" />
            About
          </span>
          {about.map(chip)}
        </>
      )}
    </div>
  );
}
