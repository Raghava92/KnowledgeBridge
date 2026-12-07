import { chatTitle } from '../../domain/chatTitle';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit20Regular, Delete16Regular as Trash2 } from '../../components/ui/appIcons';
import { ChatExport } from './ChatExport';
import { useQueryHistory } from './QueryHistory';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';

/** The saved chats of this session; shown inside the Library page. */
export function HistoryPanel() {
  const history = useQueryHistory();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const selectedChats = history.entries.filter((entry) => selected.includes(entry.id));
  const [confirm, setConfirm] = useState<
    | { kind: 'all'; open: boolean }
    | { kind: 'one'; id: string; title: string; open: boolean }
    | { kind: 'selected'; ids: string[]; open: boolean }
    | null
  >(null);
  const single = selectedChats.length === 1 ? selectedChats[0] : undefined;
  const singleTitle = single
    ? (single.title ??
      chatTitle(single.turns.filter((turn) => !turn.deleted).map((turn) => turn.input.question)))
    : '';
  // Searching reads every answer in every chat: do it when the chats or the search change, not on every other keystroke.
  const visible = useMemo(
    () =>
      history.entries.filter(
        (entry) =>
          (matchesSearch(entry.title ?? '', filter) && Boolean(filter.trim())) ||
          entry.turns.some(
            (turn) =>
              !turn.deleted &&
              matchesSearch(
                turn.input.question +
                  ' ' +
                  (turn.response &&
                  (turn.response.kind === 'answer' || turn.response.kind === 'reply')
                    ? turn.response.answer
                    : ''),
                filter,
              ),
          ) ||
          (!filter.trim() && entry.turns.every((turn) => turn.deleted)),
      ),
    [history.entries, filter],
  );
  return (
    <div className="page-stack">
      <div className="history-toolbar">
        <SearchField label="Search history" value={filter} onChange={setFilter} />
        <div className="history-toolbar-actions">
          {single && (
            <Button
              iconOnly
              variant="ghost"
              title="Rename selected chat"
              onClick={() => setRenaming({ id: single.id, name: singleTitle.slice(0, 120) })}
            >
              <Edit20Regular className="action-glyph" aria-hidden="true" />
            </Button>
          )}
          {selectedChats.length > 0 && (
            <Button
              iconOnly
              variant="ghost"
              className="destructive-action"
              title={
                'Delete ' +
                selectedChats.length +
                ' selected ' +
                (selectedChats.length === 1 ? 'chat' : 'chats')
              }
              onClick={() =>
                setConfirm({
                  kind: 'selected',
                  ids: selectedChats.map((chat) => chat.id),
                  open: true,
                })
              }
            >
              <Trash2 className="action-glyph" aria-hidden="true" />
            </Button>
          )}
          {history.entries.length > 0 && (
            <ChatExport
              conversations={selectedChats.length > 0 ? selectedChats : history.entries}
            />
          )}
          <Button
            variant="secondary"
            className="destructive-action"
            disabled={!history.entries.length}
            onClick={() => setConfirm({ kind: 'all', open: true })}
          >
            Clear history
          </Button>
        </div>
      </div>
      <ul className="history-list">
        {visible.map((entry) => {
          const turns = entry.turns.filter((turn) => !turn.deleted);
          const title = entry.title ?? chatTitle(turns.map((turn) => turn.input.question));
          return (
            <li key={entry.id}>
              <input
                type="checkbox"
                aria-label={'Select chat: ' + title}
                checked={selected.includes(entry.id)}
                onChange={(event) =>
                  setSelected((previous) =>
                    event.target.checked
                      ? [...previous, entry.id]
                      : previous.filter((id) => id !== entry.id),
                  )
                }
              />
              <Link
                to={'/?chat=' + encodeURIComponent(entry.id)}
                onClick={(event) => {
                  if (
                    event.button === 0 &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey &&
                    !event.altKey
                  )
                    history.resume(entry.id);
                }}
              >
                <strong>{title}</strong>
                <span className="source-meta">
                  {turns.length} {turns.length === 1 ? 'question' : 'questions'} ·{' '}
                  {new Date(entry.updatedAt).toLocaleString()} · Continue chat
                </span>
              </Link>
              <div className="history-item-actions">
                <Button
                  iconOnly
                  variant="ghost"
                  title="Rename chat"
                  aria-label={'Rename chat: ' + title}
                  onClick={() => setRenaming({ id: entry.id, name: title.slice(0, 120) })}
                >
                  <Edit20Regular className="action-glyph" aria-hidden="true" />
                </Button>
                <Button
                  iconOnly
                  variant="ghost"
                  aria-label={'Delete chat: ' + title}
                  title={'Delete chat: ' + title}
                  onClick={() => setConfirm({ kind: 'one', id: entry.id, title, open: true })}
                >
                  <Trash2 className="action-glyph" aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {!visible.length && history.entries.length > 0 && (
        <p className="muted">No chats match your search.</p>
      )}
      <RenameDialog
        target={renaming}
        onClose={() => setRenaming(null)}
        onSave={(id, name) => {
          history.rename(id, name);
          setRenaming(null);
        }}
      />
      <Dialog
        open={confirm?.open ?? false}
        title={
          confirm?.kind === 'one'
            ? 'Delete this chat?'
            : confirm?.kind === 'selected'
              ? 'Delete selected chats?'
              : 'Clear all history?'
        }
        description={
          confirm?.kind === 'one'
            ? `This removes “${confirm.title}” and its questions and responses from this session.`
            : confirm?.kind === 'selected'
              ? `This removes ${confirm.ids.length} ${confirm.ids.length === 1 ? 'chat' : 'chats'} and their questions and responses from this session.`
              : 'This removes all saved chats, questions and responses, including the active chat, for this session.'
        }
        onClose={() => setConfirm((previous) => (previous ? { ...previous, open: false } : null))}
      >
        <div className="dialog-actions">
          <Button
            variant="secondary"
            disabled={!confirm?.open}
            onClick={() =>
              setConfirm((previous) => (previous ? { ...previous, open: false } : null))
            }
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={!confirm?.open}
            onClick={() => {
              if (confirm?.kind === 'one') {
                history.remove(confirm.id);
                setSelected((previous) => previous.filter((id) => id !== confirm.id));
              } else if (confirm?.kind === 'selected') {
                for (const id of confirm.ids) history.remove(id);
                setSelected([]);
              } else if (confirm?.kind === 'all') {
                history.clear();
                setSelected([]);
              }
              setConfirm((previous) => (previous ? { ...previous, open: false } : null));
            }}
          >
            {confirm?.kind === 'one'
              ? 'Delete chat'
              : confirm?.kind === 'selected'
                ? 'Delete chats'
                : 'Clear history'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** Renaming keeps the typed name to itself, so typing never redraws the chat list. */
function RenameDialog({
  target,
  onClose,
  onSave,
}: {
  target: { id: string; name: string } | null;
  onClose: () => void;
  onSave: (id: string, name: string) => void;
}) {
  return (
    <Dialog
      open={target !== null}
      title="Rename chat"
      description="Choose a name that makes this chat easy to find."
      onClose={onClose}
    >
      {target && <RenameForm key={target.id} target={target} onClose={onClose} onSave={onSave} />}
    </Dialog>
  );
}
function RenameForm({
  target,
  onClose,
  onSave,
}: {
  target: { id: string; name: string };
  onClose: () => void;
  onSave: (id: string, name: string) => void;
}) {
  const [name, setName] = useState(target.name);
  return (
    <form
      className="login-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && name.trim().length <= 120) onSave(target.id, name);
      }}
    >
      <label className="form-field">
        Chat name
        <input
          autoFocus
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim()}>
          Save name
        </Button>
      </div>
    </form>
  );
}
