import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { TabActions } from '../../components/ui/TabActions';
import {
  Add20Regular,
  ArrowExportRtl20Regular as Open,
  Delete16Regular as Remove,
  Edit20Regular as Edit,
} from '../../components/ui/appIcons';
import { readSnapshot } from '../../services/libraryService';
import type { BookmarkSnapshot, LibraryItem, LibraryKind } from '../../services/libraryService';
import { toneOptions } from '../../domain/personalization';
import { QueryResults } from '../ask/QueryResults';
import { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useQueryHistory } from '../ask/QueryHistory';
import { askLink, useLibrary } from './useLibrary';
import { matchesSearch } from '../../domain/search';

type Draft = {
  id: string | null;
  title: string;
  body: string;
  note: string;
  mode: 'search' | 'synthesis';
};
const empty: Draft = { id: null, title: '', body: '', note: '', mode: 'synthesis' };

const copy = {
  bookmark: {
    title: 'bookmark',
    noun: 'bookmarks',
    search: 'Search bookmarks',
    find: 'Find a bookmarked question',
    add: null,
    intro:
      'Bookmarked questions with their full answers, citations, date, model and tone. Open or ask again at any time.',
  },
  prompt: {
    title: 'prompt',
    noun: 'prompts',
    search: 'Search prompts',
    find: 'Find a prompt',
    add: 'New prompt',
    intro:
      'Reusable questions and instructions. Put the parts you will change in {braces}, for example: Summarise {topic} for the {team} team.',
  },
} as const;

/** The words of a saved answer, so a bookmark can be found by what it says. */
function snapshotText(item: LibraryItem): string {
  const snapshot = readSnapshot(item);
  if (!snapshot) return '';
  const result = snapshot.result;
  return result.kind === 'answer' || result.kind === 'reply'
    ? result.answer
    : result.kind === 'gap'
      ? result.message
      : '';
}

/** A short plain-text preview of a saved response for the bookmark list. */
function preview(snapshot: BookmarkSnapshot): string {
  const result = snapshot.result;
  if (result.kind === 'answer')
    return result.answer
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
  if (result.kind === 'gap') return result.message;
  if (result.kind === 'reply')
    return result.answer
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
  if (result.kind === 'multi') return result.parts.length + ' questions answered together.';
  const count = result.sources.length;
  return count + (count === 1 ? ' matching source' : ' matching sources') + ' were returned.';
}

function BookmarkCard({
  item,
  snapshot,
  onOpen,
  onEdit,
  onRemove,
  onStart,
}: {
  item: LibraryItem;
  snapshot: BookmarkSnapshot;
  onOpen: string;
  onEdit: () => void;
  onRemove: () => void;
  onStart: () => void;
}) {
  const tone = toneOptions.find((option) => option.value === snapshot.tone)?.label;
  const citations =
    snapshot.result.kind === 'answer'
      ? new Set(snapshot.result.citations.map((citation) => citation.sourceId)).size
      : snapshot.result.kind === 'multi'
        ? snapshot.result.parts.length
        : snapshot.result.sources.length;
  return (
    <li className="bookmark-card">
      <header>
        <h3>{item.title}</h3>
        <div className="history-item-actions">
          <Link
            className="button button-ghost button-icon"
            to={onOpen}
            title={'Ask again in chat: ' + item.title}
            aria-label={'Open in chat: ' + item.title}
            onClick={onStart}
          >
            <Open aria-hidden="true" />
          </Link>
          <Button
            iconOnly
            variant="ghost"
            title={'Edit bookmark: ' + item.title}
            aria-label={'Edit bookmark: ' + item.title}
            onClick={onEdit}
          >
            <Edit className="action-glyph" aria-hidden="true" />
          </Button>
          <Button
            iconOnly
            variant="ghost"
            title={'Remove bookmark: ' + item.title}
            aria-label={'Remove bookmark: ' + item.title}
            onClick={onRemove}
          >
            <Remove className="action-glyph" aria-hidden="true" />
          </Button>
        </div>
      </header>
      <ul className="bookmark-facts" aria-label="Saved answer details">
        <li>
          {new Date(snapshot.answeredAt).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </li>
        <li>{snapshot.mode === 'search' ? 'Search' : 'AI answer'}</li>
        {snapshot.modelLabel && <li>{snapshot.modelLabel}</li>}
        {tone && <li>{tone}</li>}
        <li data-state={snapshot.cached ?? 'new'}>
          {snapshot.cached === 'saved' ? 'Saved answer' : 'New answer'}
        </li>
        <li>
          {citations} {citations === 1 ? 'source cited' : 'sources cited'}
        </li>
      </ul>
      <p className="bookmark-preview">{preview(snapshot)}</p>
      {item.note && <p className="source-meta">Note: {item.note}</p>}
      <details className="bookmark-response">
        <summary>Show the full response</summary>
        <QueryResults result={snapshot.result} demo={false} question={item.body} />
      </details>
    </li>
  );
}

/** The edit form keeps what is typed to itself, so a keystroke redraws only these fields and never the list behind the dialog. */
function DraftForm({
  initial,
  kind,
  busy,
  error,
  onCancel,
  onSave,
}: {
  initial: Draft;
  kind: 'bookmark' | 'prompt';
  busy: boolean;
  error: ServiceError | null;
  onCancel: () => void;
  onSave: (values: Draft) => void;
}) {
  const [values, setValues] = useState(initial);
  return (
    <form
      className="login-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(values);
      }}
    >
      <label className="form-field">
        Name
        <input
          autoFocus
          required
          maxLength={200}
          value={values.title}
          onChange={(event) => setValues({ ...values, title: event.target.value })}
        />
      </label>
      <label className="form-field">
        {kind === 'prompt' ? 'Prompt' : 'Question'}
        <textarea
          required
          maxLength={2000}
          rows={4}
          value={values.body}
          onChange={(event) => setValues({ ...values, body: event.target.value })}
        />
      </label>
      <Select
        label="Open in"
        value={values.mode}
        options={[
          { value: 'synthesis', label: 'AI answer' },
          { value: 'search', label: 'Search' },
        ]}
        onChange={(value) => {
          if (value === 'search' || value === 'synthesis') setValues({ ...values, mode: value });
        }}
      />
      <label className="form-field">
        Note (optional)
        <input
          maxLength={1000}
          value={values.note}
          onChange={(event) => setValues({ ...values, note: event.target.value })}
        />
      </label>
      {error && <ServiceFailure error={error} />}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" busy={busy} disabled={!values.title.trim() || !values.body.trim()}>
          Save
        </Button>
      </div>
    </form>
  );
}

/** Bookmarks and prompts share one list: search, open in chat, edit, remove and export. */
export function SavedItemsPanel({ kind }: { kind: Exclude<LibraryKind, 'note'> }) {
  const text = copy[kind];
  const { available, items, add, update, remove } = useLibrary(kind);
  const history = useQueryHistory();
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<LibraryItem | null>(null);
  const failure: ServiceError | null = add.error ?? update.error ?? remove.error;

  const rows = useMemo(() => items.data ?? [], [items.data]);
  const term = filter.trim().toLowerCase();
  // Searching reads every saved answer, so it is worked out only when the list or the search changes, never while a dialog is typed in.
  const visible = useMemo(
    () =>
      rows.filter(
        (item) =>
          !term ||
          matchesSearch(
            item.title + ' ' + item.body + ' ' + (item.note ?? '') + ' ' + snapshotText(item),
            term,
          ),
      ),
    [rows, term],
  );

  if (!available) return <p className="muted">Saved items are not connected for this workspace.</p>;
  if (items.isPending) return <LoadingState label={'Loading ' + text.noun + '…'} />;
  if (items.error)
    return (
      <ServiceFailure
        error={items.error}
        newerServer="The Library"
        onRetry={() => {
          void items.refetch();
        }}
      />
    );

  function open(item: LibraryItem) {
    setDraft({
      id: item.id,
      title: item.title,
      body: item.body,
      note: item.note ?? '',
      mode: item.mode ?? 'synthesis',
    });
    add.reset();
    update.reset();
  }
  function submit(values: Draft) {
    const base = {
      kind,
      title: values.title.trim(),
      body: values.body.trim(),
      mode: values.mode,
      ...(values.note.trim() ? { note: values.note.trim() } : {}),
    };
    const done = { onSuccess: () => setDraft(null) };
    if (values.id) update.mutate({ id: values.id, input: base }, done);
    else add.mutate(base, done);
  }
  const heading = (text.noun[0]?.toUpperCase() ?? '') + text.noun.slice(1);
  const exportMarkdown = () =>
    '# ' +
    heading +
    '\n\n' +
    rows
      .map(
        (item) =>
          '## ' +
          item.title +
          '\n\n' +
          item.body +
          (item.note ? '\n\n_' + item.note + '_' : '') +
          '\n',
      )
      .join('\n');
  const exportText = () =>
    rows
      .map((item) => item.title + '\n' + item.body + (item.note ? '\n' + item.note : ''))
      .join('\n\n');

  return (
    <div className="page-stack">
      {text.add && (
        <TabActions>
          <Button
            onClick={() => {
              add.reset();
              setDraft({ ...empty });
            }}
          >
            <Add20Regular aria-hidden="true" />
            {text.add}
          </Button>
        </TabActions>
      )}
      {/* The search sits right under the tabs, at the same place as on every other Collections tab. */}
      <div className="history-toolbar">
        <SearchField label={text.search} value={filter} onChange={setFilter} />
        {rows.length > 0 && (
          <div className="history-toolbar-actions">
            <ExportMenu
              title={heading}
              filename={text.noun}
              formats={['txt', 'md', 'docx', 'json', 'pdf']}
              text={exportText}
              markdown={exportMarkdown()}
              json={() =>
                rows.map((item) => ({
                  title: item.title,
                  body: item.body,
                  note: item.note ?? null,
                }))
              }
            />
          </div>
        )}
      </div>
      <p className="muted saved-intro">{text.intro}</p>
      {failure && <ServiceFailure error={failure} />}
      <ul className="history-list saved-list">
        {visible.map((item) => {
          const snapshot = kind === 'bookmark' ? readSnapshot(item) : null;
          if (snapshot)
            return (
              <BookmarkCard
                key={item.id}
                item={item}
                snapshot={snapshot}
                onOpen={askLink(item)}
                onEdit={() => open(item)}
                onRemove={() => setRemoving(item)}
                onStart={() => history.startNew()}
              />
            );
          return (
            <li key={item.id}>
              <Link
                to={askLink(item)}
                onClick={(event) => {
                  if (
                    event.button === 0 &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey &&
                    !event.altKey
                  )
                    history.startNew();
                }}
              >
                <strong>{item.title}</strong>
                {item.title !== item.body && <span className="source-meta">{item.body}</span>}
                <span className="source-meta">
                  {item.mode === 'search' ? 'Search' : 'AI answer'} · saved{' '}
                  {new Date(item.createdAt).toLocaleDateString()}
                  {item.note ? ' · ' + item.note : ''}
                </span>
              </Link>
              <div className="history-item-actions">
                <Link
                  className="button button-ghost button-icon"
                  to={askLink(item)}
                  title={'Open in chat: ' + item.title}
                  aria-label={'Open in chat: ' + item.title}
                  onClick={() => history.startNew()}
                >
                  <Open aria-hidden="true" />
                </Link>
                <Button
                  iconOnly
                  variant="ghost"
                  title={'Edit ' + text.title + ': ' + item.title}
                  aria-label={'Edit ' + text.title + ': ' + item.title}
                  onClick={() => open(item)}
                >
                  <Edit className="action-glyph" aria-hidden="true" />
                </Button>
                <Button
                  iconOnly
                  variant="ghost"
                  title={'Remove ' + text.title + ': ' + item.title}
                  aria-label={'Remove ' + text.title + ': ' + item.title}
                  onClick={() => setRemoving(item)}
                >
                  <Remove className="action-glyph" aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {!visible.length && rows.length > 0 && <p className="muted">Nothing matches your search.</p>}

      <Dialog
        open={draft !== null}
        title={draft?.id ? 'Edit ' + text.title : (text.add ?? 'New ' + text.title)}
        description={
          kind === 'prompt'
            ? 'Use {braces} for the parts you will change each time.'
            : 'Rename the bookmark or add a note to remember why you saved it.'
        }
        onClose={() => setDraft(null)}
        busy={add.isPending || update.isPending}
      >
        {draft && (
          <DraftForm
            key={draft.id ?? 'new'}
            initial={draft}
            kind={kind}
            busy={add.isPending || update.isPending}
            error={add.error ?? update.error}
            onCancel={() => setDraft(null)}
            onSave={submit}
          />
        )}
      </Dialog>
      <Dialog
        open={removing !== null}
        title={'Remove this ' + text.title + '?'}
        description={removing ? '“' + removing.title + '” will be removed from your library.' : ''}
        onClose={() => setRemoving(null)}
        busy={remove.isPending}
      >
        <div className="dialog-actions">
          <Button variant="secondary" onClick={() => setRemoving(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            busy={remove.isPending}
            onClick={() => {
              if (removing) remove.mutate(removing.id, { onSuccess: () => setRemoving(null) });
            }}
          >
            Remove
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
