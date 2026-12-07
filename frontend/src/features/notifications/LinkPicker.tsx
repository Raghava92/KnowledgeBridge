import { useMemo, useState } from 'react';
import { ChevronDown16Regular, Dismiss16Regular } from '../../components/ui/appIcons';
import { Button, Dialog } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import { useEntries } from '../search/UniversalSearch';
import type { Entry } from '../search/UniversalSearch';

/** What a reminder can open: anything the universal search finds, except settings fields, notices and other reminders. */
const LINKABLE = new Set([
  'Pages',
  'Chats',
  'Notebook',
  'To-dos',
  'Prompts',
  'Knowledge',
  'Folders',
  'Plugins',
  'AI models',
  'People',
  'Actions',
]);
const RECENT_PER_GROUP = 3;
const MATCHES = 60;

/** The picked item: the id the search gave it, its title, its group and the in-app path it opens. */
export type LinkTarget = { id: string; title: string; group: string; to: string };

/**
 * The list of things a reminder opens (chats, notes, knowledge items or folders, plugins, models, pages), up to {@code max},
 * shown as removable chips above a field that opens a search dialog for one more. The searchable lists are the universal
 * search's own, so administrators also see knowledge, models and people.
 */
export function LinkPicker({
  value,
  onChange,
  max = 10,
}: {
  value: LinkTarget[];
  onChange: (value: LinkTarget[]) => void;
  max?: number;
}) {
  const { entries } = useEntries();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = useMemo(() => new Set(value.map((item) => item.id)), [value]);
  const linkable = useMemo(
    () =>
      entries.filter(
        (entry): entry is Entry & { to: string } =>
          LINKABLE.has(entry.group) && typeof entry.to === 'string' && !chosen.has(entry.id),
      ),
    [entries, chosen],
  );
  const groups = useMemo(() => {
    const words = query.trim();
    const shown = words
      ? linkable
          .filter((entry) =>
            matchesSearch(entry.title + ' ' + entry.detail + ' ' + entry.text, words),
          )
          .slice(0, MATCHES)
      : [...new Set(linkable.map((entry) => entry.group))].flatMap((group) =>
          linkable.filter((entry) => entry.group === group).slice(0, RECENT_PER_GROUP),
        );
    const byGroup = new Map<string, typeof shown>();
    for (const entry of shown)
      byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), entry]);
    return [...byGroup];
  }, [linkable, query]);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const full = value.length >= max;
  return (
    <div className="link-picker">
      {value.length > 0 && (
        <ul className="link-picker-chips" aria-label="Linked">
          {value.map((item) => (
            <li key={item.id} className="link-picker-chip">
              <span className="link-picker-chip-group">{item.group}</span>
              <span className="link-picker-chip-title" title={item.title}>
                {item.title}
              </span>
              <Button
                iconOnly
                variant="ghost"
                aria-label={'Remove ' + item.title}
                title="Remove"
                onClick={() => onChange(value.filter((other) => other.id !== item.id))}
              >
                <Dismiss16Regular aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="select-trigger picker-trigger"
        aria-label="Link to"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={full}
        onClick={() => setOpen(true)}
      >
        <span className="muted">
          {full ? 'Up to ' + max + ' links' : value.length ? 'Add another link' : 'Nothing linked'}
        </span>
        <ChevronDown16Regular aria-hidden="true" />
      </button>
      <Dialog
        open={open}
        title="Link to"
        lightDismiss
        onClose={close}
        className="picker-dialog link-picker-dialog"
      >
        <SearchField
          label="Search chats, notes, knowledge and more"
          value={query}
          onChange={setQuery}
          autoFocus
          placeholder="Search"
        />
        <div className="link-picker-results" role="listbox" aria-label="Link to">
          {groups.map(([group, items]) => (
            <section key={group} aria-label={group}>
              <h3 className="link-picker-heading">{group}</h3>
              <ul className="picker-list">
                {items.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={() => {
                        onChange([
                          ...value,
                          { id: entry.id, title: entry.title, group: entry.group, to: entry.to },
                        ]);
                        close();
                      }}
                    >
                      <span className="link-picker-icon" aria-hidden="true">
                        {entry.icon}
                      </span>
                      <span className="link-picker-text">
                        <span>{entry.title}</span>
                        {entry.detail && <span className="muted">{entry.detail}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!groups.length && (
            <p className="muted picker-empty">
              {query.trim() ? 'Nothing matches.' : 'Nothing more to link.'}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}
