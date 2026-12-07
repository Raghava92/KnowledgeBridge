import { Presence } from '../../motion/Presence';
import { usePageAction } from '../search/usePageAction';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Add20Regular,
  ArrowUndo20Regular,
  Delete16Regular as Remove,
  Delete20Regular,
  Edit20Regular,
} from '../../components/ui/appIcons';
import { readSnapshot } from '../../services/libraryService';
import type { LibraryItem } from '../../services/libraryService';
import { noteText } from '../../domain/noteText';
import { Button } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { LoadingState } from '../../components/ui/Feedback';
import { Pager } from '../../components/ui/Pager';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { BulkBar, RowCheck, useSelection } from '../../components/ui/BulkBar';
import { matchesSearch } from '../../domain/search';
import { noteTemplates } from './NoteTemplates';
import { useLibrary } from './useLibrary';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { TabActions } from '../../components/ui/TabActions';

type Filter = 'all' | 'answers' | 'notes';
const stamp = (item: LibraryItem) => item.updatedAt ?? item.createdAt;

function snippet(item: LibraryItem): string {
  const notes = noteText(item.content).replace(/\s+/g, ' ');
  if (notes) return notes.slice(0, 200);
  const snapshot = readSnapshot(item);
  const result = snapshot?.result;
  if (item.preview)
    return item.preview
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  if (result?.kind === 'answer')
    return result.answer
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  if (result?.kind === 'gap') return result.message;
  if (result?.kind === 'reply')
    return result.answer
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  return item.body === item.title ? '' : item.body.slice(0, 200);
}

/** Everything you keep from your questions in one place: saved answers (with highlights and notes) and free notes, with a Trash. */
export function NotebookPanel() {
  const navigate = useNavigate();
  const bookmarks = useLibrary('bookmark');
  const notes = useLibrary('note');
  const trashedBookmarks = useLibrary('bookmark', true);
  const trashedNotes = useLibrary('note', true);
  const [trash, setTrash] = useState(false);
  usePageAction({ trash: () => setTrash(true) });
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [removing, setRemoving] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const live = trash ? [trashedBookmarks, trashedNotes] : [bookmarks, notes];
  const rows = useMemo(
    () =>
      [...(live[0]!.items.data ?? []), ...(live[1]!.items.data ?? [])].sort((a, b) =>
        trash
          ? (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')
          : stamp(b).localeCompare(stamp(a)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live[0]!.items.data, live[1]!.items.data, trash],
  );
  const term = search.trim();
  const matches = rows.filter(
    (item) =>
      (filter === 'all' ||
        (filter === 'notes' ? item.kind === 'note' : item.kind === 'bookmark')) &&
      (!term ||
        matchesSearch(
          item.title +
            ' ' +
            item.body +
            ' ' +
            noteText(item.content) +
            ' ' +
            (item.highlights ?? []).join(' ') +
            ' ' +
            (item.note ?? '') +
            ' ' +
            snippet(item),
          term,
        )),
  );
  const selection = useSelection(matches.map((item) => item.id));
  if (!bookmarks.available)
    return <p className="muted">The Notebook is not connected for this workspace.</p>;
  if (live[0]!.items.isPending || live[1]!.items.isPending)
    return <LoadingState label="Loading your Notebook…" />;
  const failed = live[0]!.items.error ?? live[1]!.items.error;
  if (failed)
    return (
      <ServiceFailure
        error={failed}
        newerServer="The Notebook"
        onRetry={() => {
          void live[0]!.items.refetch();
          void live[1]!.items.refetch();
        }}
      />
    );

  const current = Math.min(page, Math.max(0, Math.ceil(matches.length / size) - 1));
  const shown = matches.slice(current * size, current * size + size);
  const owner = (item: LibraryItem) => (item.kind === 'note' ? notes : bookmarks);
  const trashOwner = (item: LibraryItem) =>
    item.kind === 'note' ? trashedNotes : trashedBookmarks;
  const failure =
    notes.add.error ??
    bookmarks.remove.error ??
    notes.remove.error ??
    trashedBookmarks.restore.error ??
    trashedNotes.restore.error ??
    trashedBookmarks.remove.error ??
    trashedNotes.remove.error;

  async function start(html = '', title = 'Untitled note') {
    const created = await notes.add.mutateAsync({
      kind: 'note',
      title,
      body: title,
      content: html,
    });
    void navigate('/collections/notes/' + created.id);
  }
  const byId = new Map(rows.map((item) => [item.id, item]));
  async function bringMany(ids: string[]) {
    for (const id of ids) {
      const item = byId.get(id);
      if (item) await trashOwner(item).restore.mutateAsync(id);
    }
    await Promise.all([bookmarks.items.refetch(), notes.items.refetch()]);
  }
  async function deleteMany(ids: string[]) {
    for (const id of ids) {
      const item = byId.get(id);
      if (item) await trashOwner(item).remove.mutateAsync({ id, permanent: true });
    }
  }
  async function bring(item: LibraryItem) {
    await trashOwner(item).restore.mutateAsync(item.id);
    await Promise.all([bookmarks.items.refetch(), notes.items.refetch()]);
  }
  const exportText = () =>
    rows
      .map(
        (item) =>
          item.title +
          '\n' +
          (item.kind === 'bookmark' ? 'Question: ' + item.body + '\n' : '') +
          (item.highlights?.length ? 'Highlights: ' + item.highlights.join('; ') + '\n' : '') +
          (item.content ? noteText(item.content) : ''),
      )
      .join('\n\n');
  const exportMarkdown = () =>
    '# Notebook\n\n' +
    rows
      .map(
        (item) =>
          '## ' +
          item.title +
          '\n\n' +
          (item.kind === 'bookmark' ? '**Question:** ' + item.body + '\n\n' : '') +
          (item.highlights?.length
            ? '**Highlights:** ' +
              item.highlights.map((mark) => '“' + mark + '”').join(', ') +
              '\n\n'
            : '') +
          (item.content ? noteText(item.content) + '\n' : ''),
      )
      .join('\n');

  return (
    <div className="page-stack notebook">
      <div className="history-toolbar">
        <SearchField
          label="Search the Notebook"
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
        />
        <Select
          compact
          label="Show"
          value={filter}
          options={[
            { value: 'all', label: 'Everything' },
            { value: 'answers', label: 'Saved answers' },
            { value: 'notes', label: 'Notes' },
          ]}
          onChange={(value) => {
            if (value === 'all' || value === 'answers' || value === 'notes') {
              setFilter(value);
              setPage(0);
            }
          }}
        />
        <div className="history-toolbar-actions">
          {!trash && (
            <Select
              compact
              label="New from template"
              value=""
              options={[
                { value: '', label: 'From template' },
                ...noteTemplates.map((template) => ({ value: template.id, label: template.label })),
              ]}
              onChange={(value) => {
                const template = noteTemplates.find((entry) => entry.id === value);
                if (template) void start(template.html, template.title);
              }}
            />
          )}
          {!trash && rows.length > 0 && (
            <ExportMenu
              title={
                rows.length === 1
                  ? rows[0]!.title || 'Note'
                  : 'Notes ' + new Date().toISOString().slice(0, 10)
              }
              filename="notes"
              formats={['txt', 'md', 'docx', 'json', 'pdf']}
              text={exportText}
              markdown={exportMarkdown()}
              json={() =>
                rows.map((item) => ({
                  title: item.title,
                  kind: item.kind,
                  question: item.kind === 'bookmark' ? item.body : null,
                  highlights: item.highlights ?? [],
                  notes: item.content ? noteText(item.content) : null,
                }))
              }
            />
          )}
          {!trash && (
            <TabActions>
              <Button
                busy={notes.add.isPending}
                onClick={() => {
                  void start();
                }}
              >
                <Add20Regular aria-hidden="true" />
                New note
              </Button>
            </TabActions>
          )}
          {trash ? (
            <Button
              variant="secondary"
              onClick={() => {
                setTrash(false);
                setPage(0);
                setRemoving(null);
                setDeleting(null);
              }}
            >
              <ArrowUndo20Regular aria-hidden="true" />
              Back to Notebook
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                setTrash(true);
                setPage(0);
                setRemoving(null);
                setDeleting(null);
              }}
            >
              Trash
            </Button>
          )}
        </div>
      </div>
      {failure && <ServiceFailure error={failure} />}
      {trash && rows.length > 0 && (
        <BulkBar
          noun="item"
          requireWord={false}
          allIds={rows.map((item) => item.id)}
          visible={matches.length}
          selection={selection}
          onRestore={bringMany}
          onDelete={deleteMany}
        />
      )}
      {matches.length > 0 && (
        <div className="list-pager list-pager-top">
          <Pager
            total={matches.length}
            page={current}
            size={size}
            onPage={setPage}
            onSize={setSize}
            newer="Newer entries"
            older="Older entries"
          />
        </div>
      )}
      <ul className="notebook-list" aria-label={trash ? 'Trash entries' : 'Notebook entries'}>
        {shown.map((item) => {
          const answer = item.kind === 'bookmark';
          return (
            <li key={item.id} className="notebook-row" data-selectable={trash || undefined}>
              {trash && <RowCheck selection={selection} id={item.id} label={item.title} />}
              {trash ? (
                <div className="notebook-main">
                  <span className="notebook-title">{item.title}</span>
                  {snippet(item) && <span className="notebook-snippet">{snippet(item)}</span>}
                  <span className="notebook-meta">
                    <i>{answer ? 'Saved answer' : 'Note'}</i>
                    <time dateTime={item.deletedAt ?? ''}>
                      Removed{' '}
                      {item.deletedAt
                        ? new Date(item.deletedAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })
                        : ''}
                    </time>
                  </span>
                </div>
              ) : (
                <Link
                  className="notebook-main"
                  to={'/collections/notes/' + item.id}
                  aria-label={'Open: ' + item.title}
                >
                  <span className="notebook-title">{item.title}</span>
                  {snippet(item) && <span className="notebook-snippet">{snippet(item)}</span>}
                  <span className="notebook-meta">
                    <i>{answer ? 'Saved answer' : 'Note'}</i>
                    {(item.highlights?.length ?? 0) > 0 && (
                      <span>{item.highlights!.length} highlighted</span>
                    )}
                    {item.content ? <span>Has notes</span> : null}
                    <time dateTime={stamp(item)}>
                      {new Date(stamp(item)).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </time>
                  </span>
                </Link>
              )}
              {trash ? (
                <div className="history-item-actions">
                  <Button
                    iconOnly
                    variant="ghost"
                    title="Restore"
                    aria-label={'Restore: ' + item.title}
                    disabled={trashOwner(item).restore.isPending}
                    onClick={() => {
                      void bring(item);
                    }}
                  >
                    <ArrowUndo20Regular aria-hidden="true" />
                  </Button>
                  <Button
                    iconOnly
                    variant="ghost"
                    className="destructive-action"
                    title="Delete permanently"
                    aria-label={'Delete permanently: ' + item.title}
                    onClick={() => {
                      trashOwner(item).remove.reset();
                      setDeleting(item.id);
                    }}
                  >
                    <Delete20Regular aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <div className="history-item-actions">
                  <Button
                    iconOnly
                    variant="ghost"
                    title="Edit"
                    aria-label={'Edit: ' + item.title}
                    onClick={() => {
                      void navigate('/collections/notes/' + item.id);
                    }}
                  >
                    <Edit20Regular className="action-glyph" aria-hidden="true" />
                  </Button>
                  <Button
                    iconOnly
                    variant="ghost"
                    className="destructive-action"
                    title="Move to Trash"
                    aria-label={'Move to Trash: ' + item.title}
                    onClick={() => setRemoving(removing === item.id ? null : item.id)}
                  >
                    <Remove className="action-glyph" aria-hidden="true" />
                  </Button>
                </div>
              )}
              <Presence>
                {trash && deleting === item.id && (
                  <ConfirmDialog
                    key="delete-note"
                    title="Delete notebook entry?"
                    description={item.title + ' will be deleted permanently.'}
                    busy={trashOwner(item).remove.isPending}
                    onClose={() => setDeleting(null)}
                    onConfirm={() =>
                      trashOwner(item).remove.mutate(
                        { id: item.id, permanent: true },
                        { onSuccess: () => setDeleting(null) },
                      )
                    }
                  >
                    {trashOwner(item).remove.error && (
                      <ServiceFailure error={trashOwner(item).remove.error!} />
                    )}
                  </ConfirmDialog>
                )}
              </Presence>
              {!trash && removing === item.id && (
                <div className="notebook-confirm">
                  <ConfirmRow
                    message={'Move “' + item.title + '” to Trash? You can restore it later.'}
                    confirmLabel="Move to Trash"
                    busy={owner(item).remove.isPending}
                    onCancel={() => setRemoving(null)}
                    onConfirm={() =>
                      owner(item).remove.mutate(item.id, { onSuccess: () => setRemoving(null) })
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!matches.length && (rows.length > 0 || trash) && (
        <p className="muted">{rows.length ? 'Nothing matches your search.' : 'Trash is empty.'}</p>
      )}
    </div>
  );
}
