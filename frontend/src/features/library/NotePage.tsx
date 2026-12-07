import { useEffect, useMemo, useRef, useState } from 'react';
import { describeMoment } from '../../domain/reminderWhen';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import {
  ArrowLeft20Regular,
  ArrowExportRtl20Regular,
  Delete20Regular,
  Dismiss12Regular,
} from '../../components/ui/appIcons';
import { readSnapshot } from '../../services/libraryService';
import type { LibraryItem } from '../../services/libraryService';
import type { Reminder } from '../../services/alertsService';
import type { ServiceError } from '../../services/errors';
import { toneOptions } from '../../domain/personalization';
import { noteHtml } from '../../domain/noteHtml';
import { htmlToMarkdown, noteText } from '../../domain/noteText';
import { QueryResults } from '../ask/QueryResults';
import { responseToText } from '../ask/answerText';
import { useQueryHistory } from '../ask/QueryHistory';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { announce } from '../notifications/announce';
import { askLink, useLibrary } from './useLibrary';
import { itemInput } from './useNotebook';
import { NoteEditor } from './NoteEditor';
import { RemindMenu } from './RemindMenu';
import { SelectableText } from './SelectionToolbar';

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One Notebook entry: the saved question and answer (with your highlights) above an editor for your own notes. */
export function NotePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const history = useQueryHistory();
  const { alerts } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const bookmarks = useLibrary('bookmark');
  const notes = useLibrary('note');
  const item: LibraryItem | undefined = [
    ...(bookmarks.items.data ?? []),
    ...(notes.items.data ?? []),
  ].find((entry) => entry.id === id);
  const library = item?.kind === 'note' ? notes : bookmarks;
  const { library: libraryService } = useServices();
  const whole = useQuery<LibraryItem, ServiceError>({
    queryKey: ['library-item', id],
    enabled: Boolean(libraryService && item?.hasSnapshot !== false && item?.kind === 'bookmark'),
    staleTime: 60_000,
    queryFn: ({ signal }) => libraryService!.get(id, signal),
  });
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [removing, setRemoving] = useState(false);
  const loaded = useRef('');
  const latest = useRef({ title: '', content: '' });
  const timer = useRef(0);
  const itemRef = useRef<LibraryItem | undefined>(undefined);
  const editor = useRef<Editor | null>(null);
  itemRef.current = item;

  // Fill the editor once per entry; later refreshes of the list must not overwrite what is being typed.
  useEffect(() => {
    if (!item || loaded.current === item.id) return;
    loaded.current = item.id;
    const html = noteHtml(item.content);
    setTitle(item.title);
    setContent(html);
    setReady(true);
    latest.current = { title: item.title, content: html };
  }, [item]);

  function persist() {
    window.clearTimeout(timer.current);
    const current = itemRef.current;
    if (!current || loaded.current !== current.id) return Promise.resolve();
    const next = latest.current;
    if (next.title === current.title && next.content === noteHtml(current.content)) {
      setStatus('saved');
      return Promise.resolve();
    }
    setStatus('saving');
    const heading = next.title.trim() || 'Untitled note';
    return library.update
      .mutateAsync({
        id: current.id,
        input: itemInput(current, {
          title: heading.slice(0, 200),
          ...(current.kind === 'note' ? { body: heading.slice(0, 200) } : {}),
          content: next.content,
        }),
      })
      .then(() => setStatus('saved'))
      .catch(() => setStatus('idle'));
  }
  function edit(next: Partial<{ title: string; content: string }>) {
    latest.current = { ...latest.current, ...next };
    if (next.title !== undefined) setTitle(next.title);
    if (next.content !== undefined) setContent(next.content);
    setStatus('idle');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void persist();
    }, 900);
  }
  // Leaving the page saves what is pending.
  useEffect(
    () => () => {
      void persist();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const reminders = useQuery<Reminder[], ServiceError>({
    queryKey: ['reminders', user?.id],
    enabled: Boolean(alerts && user),
    staleTime: 10_000,
    queryFn: ({ signal }) => (alerts ? alerts.reminders(signal) : Promise.resolve([])),
  });
  const addReminder = useMutation({
    mutationFn: (input: { title: string; dueAt: string }) =>
      alerts
        ? alerts.addReminder({
            ...input,
            noteId: id,
            noteTitle: (latest.current.title || 'Untitled note').slice(0, 200),
          })
        : Promise.reject(new Error('unavailable')),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['reminders'] });
    },
  });
  const dropReminder = useMutation({
    mutationFn: (reminder: string) =>
      alerts ? alerts.removeReminder(reminder) : Promise.reject(new Error('unavailable')),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['reminders'] });
    },
  });
  function remind(seconds: number, message?: string) {
    const current = editor.current;
    let what = '';
    if (current) {
      const { from, to, $from } = current.state.selection;
      what =
        from !== to
          ? current.state.doc.textBetween(from, to, ' ')
          : current.isActive('taskItem')
            ? $from.parent.textContent
            : '';
    }
    const due = new Date(Date.now() + seconds * 1000);
    addReminder.mutate(
      {
        title: (message || what.trim() || latest.current.title.trim() || 'Untitled note').slice(
          0,
          300,
        ),
        dueAt: due.toISOString(),
      },
      {
        onSuccess: () =>
          announce(
            'Reminder set',
            'You will be reminded ' +
              (seconds < 86_400
                ? 'at ' +
                  due.toLocaleTimeString(undefined, {
                    hour: 'numeric',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                : 'on ' + describeMoment(due.getTime())) +
              '.',
          ),
      },
    );
  }
  const mine = useMemo(
    () => (reminders.data ?? []).filter((reminder) => reminder.noteId === id && !reminder.doneAt),
    [reminders.data, id],
  );

  if (
    bookmarks.items.isPending ||
    notes.items.isPending ||
    (item?.kind === 'bookmark' && whole.isLoading)
  )
    return (
      <div className="page-stack note-page">
        <LoadingState label="Opening your note…" />
      </div>
    );
  if (!item)
    return (
      <div className="page-stack note-page">
        <p className="muted">This note was not found. It may be in Trash or removed.</p>
        <Link className="button button-secondary" to="/collections?tab=notebook">
          <ArrowLeft20Regular aria-hidden="true" />
          Back to the Notebook
        </Link>
      </div>
    );

  const snapshot = readSnapshot(whole.data ?? item);
  const marks = item.highlights ?? [];
  const tone = toneOptions.find((option) => option.value === snapshot?.tone)?.label;
  const answerText = snapshot
    ? responseToText(snapshot.result, false, window.location.origin, false)
    : '';
  const heading = title.trim() || 'Untitled note';
  const exportText = () =>
    heading +
    '\n\n' +
    (snapshot
      ? 'Question: ' +
        item.body +
        '\n\n' +
        answerText +
        '\n\n' +
        (marks.length ? 'Highlights: ' + marks.join('; ') + '\n\n' : '') +
        'Notes\n\n'
      : '') +
    noteText(content) +
    '\n';
  const exportMarkdown = () =>
    '# ' +
    heading +
    '\n\n' +
    (snapshot
      ? '**Question:** ' +
        item.body +
        '\n\n' +
        answerText +
        '\n\n' +
        (marks.length
          ? '**Highlights:** ' + marks.map((mark) => '“' + mark + '”').join(', ') + '\n\n'
          : '') +
        '## Notes\n\n'
      : '') +
    htmlToMarkdown(content);
  const exportHtml = () =>
    (snapshot
      ? '<p><strong>Question:</strong> ' +
        escapeHtml(item.body) +
        '</p><p>' +
        escapeHtml(answerText).replace(/\n/g, '<br>') +
        '</p><h2>Notes</h2>'
      : '') + content;
  const addMark = (text: string) =>
    library.update
      .mutateAsync({
        id: item.id,
        input: itemInput(item, { highlights: [...new Set([...marks, text])].slice(-100) }),
      })
      .then(() => undefined);
  const dropMark = (text: string) => {
    void library.update.mutateAsync({
      id: item.id,
      input: itemInput(item, { highlights: marks.filter((mark) => mark !== text) }),
    });
  };
  const quote = (text: string) => {
    editor.current
      ?.chain()
      .focus('end')
      .insertContent(
        '<blockquote><p>' +
          escapeHtml(text.replace(/\s+/g, ' ').trim()) +
          '</p></blockquote><p></p>',
      )
      .run();
    return Promise.resolve();
  };

  return (
    <div className="page-stack note-page">
      <div className="note-head">
        <Link
          className="button button-ghost"
          to="/collections?tab=notebook"
          onClick={() => {
            void persist();
          }}
        >
          <ArrowLeft20Regular aria-hidden="true" />
          Notebook
        </Link>
        <span className="note-status" role="status">
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
        </span>
        <span className="note-head-actions">
          {snapshot && (
            <Link
              className="button button-secondary"
              to={askLink(item)}
              onClick={() => history.startNew()}
            >
              <ArrowExportRtl20Regular aria-hidden="true" />
              Ask again
            </Link>
          )}
          <ExportMenu
            title={heading}
            filename={heading.replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 60) || 'note'}
            text={exportText}
            markdown={exportMarkdown()}
            html={exportHtml}
            formats={['md', 'txt', 'docx', 'pdf']}
          />
          <Button
            variant="secondary"
            className="destructive-action"
            onClick={() => setRemoving((value) => !value)}
          >
            <Delete20Regular aria-hidden="true" />
            Trash
          </Button>
        </span>
      </div>
      {removing && (
        <ConfirmRow
          message="Move this entry to Trash? You can restore it from the Notebook's Trash."
          confirmLabel="Move to Trash"
          busy={library.remove.isPending}
          onCancel={() => setRemoving(false)}
          onConfirm={() => {
            window.clearTimeout(timer.current);
            library.remove.mutate(item.id, {
              onSuccess: () => {
                navigate('/collections?tab=notebook');
              },
            });
          }}
        />
      )}
      <label className="form-field note-title">
        <span className="sr-only">Title</span>
        <input
          aria-label="Title"
          maxLength={200}
          value={title}
          placeholder="Untitled note"
          onChange={(event) => edit({ title: event.target.value })}
        />
      </label>
      {(library.update.error ?? library.remove.error) && (
        <ServiceFailure error={(library.update.error ?? library.remove.error)!} />
      )}
      {snapshot && (
        <section className="note-saved" aria-label="Saved question and answer">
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
          </ul>
          <p className="note-question">
            <span className="message-sender">Question</span>
            {item.body}
          </p>
          <SelectableText marks={marks} onHighlight={addMark} onQuote={quote}>
            <QueryResults result={snapshot.result} demo={false} question={item.body} />
          </SelectableText>
          <p className="muted note-hint">
            Select words in the answer to highlight them or copy them into your notes.
          </p>
          {marks.length > 0 && (
            <ul className="note-marks" aria-label="Highlights">
              {marks.map((mark) => (
                <li key={mark}>
                  <mark>{mark}</mark>
                  <button
                    type="button"
                    aria-label={'Remove highlight: ' + mark}
                    title="Remove highlight"
                    onClick={() => dropMark(mark)}
                  >
                    <Dismiss12Regular aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="note-editor" aria-label="Your notes">
        <h2 className="ax-kicker">Your notes</h2>
        {ready && (
          <NoteEditor
            key={item.id}
            content={content}
            onChange={(html) => edit({ content: html })}
            editorRef={editor}
            extra={
              alerts ? <RemindMenu disabled={addReminder.isPending} onPick={remind} /> : undefined
            }
            onRemindText={(message, seconds) => remind(seconds, message)}
          />
        )}
        {addReminder.error && (
          <p className="field-error" role="alert">
            The reminder could not be set. Try again.
          </p>
        )}
        {mine.length > 0 && (
          <ul className="note-reminders" aria-label="Reminders for this note">
            {mine.map((reminder) => (
              <li key={reminder.id}>
                <span>{reminder.title}</span>
                <time dateTime={reminder.dueAt}>
                  {new Date(reminder.dueAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
                <Button
                  iconOnly
                  variant="ghost"
                  title="Cancel this reminder"
                  aria-label={'Cancel reminder: ' + reminder.title}
                  onClick={() => dropReminder.mutate(reminder.id)}
                >
                  <Dismiss12Regular aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
