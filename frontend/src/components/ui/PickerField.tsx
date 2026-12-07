import { useMemo, useState } from 'react';
import { ChevronDown16Regular } from './appIcons';
import { Dialog } from './Dialog';
import { SearchField } from './SearchField';
import { matchesSearch } from '../../domain/search';

type PickItem = { id: string; title: string };
const RECENT = 8;
const MATCHES = 50;

/**
 * A field that picks one item (a chat, a note) in a small dialog instead of a long dropdown: the most recent items show
 * first, and the search matches every typed word in any order.
 */
export function PickerField({
  label,
  dialogTitle,
  items,
  value,
  onChange,
  noneLabel,
  emptyLabel,
}: {
  label: string;
  dialogTitle: string;
  items: readonly PickItem[];
  value: string;
  onChange: (id: string) => void;
  noneLabel: string;
  emptyLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = items.find((item) => item.id === value);
  const shown = useMemo(
    () =>
      query.trim()
        ? items.filter((item) => matchesSearch(item.title, query)).slice(0, MATCHES)
        : items.slice(0, RECENT),
    [items, query],
  );
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };
  return (
    <>
      <button
        type="button"
        className="select-trigger picker-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span>{chosen?.title ?? (items.length ? noneLabel : emptyLabel)}</span>
        <ChevronDown16Regular aria-hidden="true" />
      </button>
      <Dialog
        open={open}
        title={dialogTitle}
        lightDismiss
        onClose={() => {
          setOpen(false);
          setQuery('');
        }}
        className="picker-dialog"
      >
        <SearchField
          label={'Search ' + dialogTitle.toLowerCase()}
          value={query}
          onChange={setQuery}
          autoFocus
          placeholder="Search"
        />
        <p className="picker-caption muted">{query.trim() ? shown.length + ' found' : 'Recent'}</p>
        <ul className="picker-list" role="listbox" aria-label={dialogTitle}>
          {value && (
            <li>
              <button type="button" role="option" aria-selected={false} onClick={() => pick('')}>
                {noneLabel}
              </button>
            </li>
          )}
          {shown.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                role="option"
                aria-selected={item.id === value}
                onClick={() => pick(item.id)}
              >
                {item.title}
              </button>
            </li>
          ))}
          {!shown.length && (
            <li className="muted picker-empty">{items.length ? 'Nothing matches.' : emptyLabel}</li>
          )}
        </ul>
      </Dialog>
    </>
  );
}
