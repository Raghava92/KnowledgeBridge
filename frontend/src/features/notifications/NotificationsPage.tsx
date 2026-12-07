import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert20Regular,
  Checkmark20Regular,
  Delete20Regular,
  Dismiss16Regular,
  ShieldKeyhole20Filled,
} from '../../components/ui/appIcons';
import type { AppNotification, Reminder } from '../../services/alertsService';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pager } from '../../components/ui/Pager';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Tabs } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import { ReminderForm } from './ReminderForm';
import { notificationLink, useNotifications } from './useNotifications';

const kindLabel = { reminder: 'Reminder', security: 'Security', system: 'Notice' } as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const tabs = [
  { id: 'notifications', label: 'Notifications' },
  { id: 'reminders', label: 'Reminders' },
] as const;
type TabId = (typeof tabs)[number]['id'];

function Entry({
  item,
  onClear,
  onOpen,
}: {
  item: AppNotification;
  onClear: () => void;
  onOpen: () => void;
}) {
  const meta = item.meta ?? {};
  const noteTitle =
    typeof meta.noteTitle === 'string'
      ? meta.noteTitle
      : typeof meta.chatTitle === 'string'
        ? meta.chatTitle
        : null;
  const pageTitle = !noteTitle && typeof meta.linkTitle === 'string' ? meta.linkTitle : null;
  const due = typeof meta.dueAt === 'string' ? meta.dueAt : null;
  return (
    <li className="notice-row" data-unread={!item.readAt} data-kind={item.kind}>
      <span className="notice-icon" aria-hidden="true">
        {item.kind === 'security' ? <ShieldKeyhole20Filled /> : <Alert20Regular />}
      </span>
      <div className="notice-main">
        <strong>{item.title}</strong>
        {item.body && <span className="notice-body">{item.body}</span>}
        <span className="notice-meta">
          <i data-kind={item.kind}>{kindLabel[item.kind]}</i>
          <time dateTime={item.createdAt}>{when(item.createdAt)}</time>
          {due && <span>Due {when(due)}</span>}
          {noteTitle && (
            <span>
              {typeof meta.chatTitle === 'string' && typeof meta.noteTitle !== 'string'
                ? 'Chat'
                : 'Note'}
              : {noteTitle}
            </span>
          )}
          {pageTitle && <span>Page: {pageTitle}</span>}
          <Link to={notificationLink(item)} onClick={onOpen}>
            {item.kind === 'security'
              ? 'Open security settings'
              : typeof meta.chatId === 'string'
                ? 'Open chat'
                : noteTitle
                  ? 'Open note'
                  : pageTitle
                    ? 'Open ' + pageTitle
                    : 'Open'}
          </Link>
        </span>
      </div>
      <Button
        iconOnly
        variant="ghost"
        title="Clear this notification"
        aria-label={'Clear notification: ' + item.title}
        onClick={onClear}
      >
        <Dismiss16Regular aria-hidden="true" />
      </Button>
    </li>
  );
}

function RemindersPanel() {
  const { reminders, finishReminder, removeReminder } = useNotifications();
  const [term, setTerm] = useState('');
  const all = (reminders.data ?? []).filter((item) =>
    matchesSearch(
      [item.title, item.noteTitle, item.chatTitle, item.linkTitle].filter(Boolean).join(' '),
      term,
    ),
  );
  const upcoming = all.filter((item) => !item.doneAt);
  const done = all.filter((item) => item.doneAt);
  if (reminders.isPending) return <LoadingState label="Loading reminders…" />;
  if (reminders.error)
    return (
      <ServiceFailure
        error={reminders.error}
        onRetry={() => {
          void reminders.refetch();
        }}
      />
    );
  const row = (item: Reminder) => (
    <li key={item.id} className="notice-row" data-done={Boolean(item.doneAt)}>
      <Button
        iconOnly
        variant="ghost"
        title={item.doneAt ? 'Mark as not done' : 'Mark as done'}
        aria-label={(item.doneAt ? 'Mark as not done: ' : 'Mark as done: ') + item.title}
        aria-pressed={Boolean(item.doneAt)}
        onClick={() => finishReminder.mutate({ id: item.id, done: !item.doneAt })}
      >
        <Checkmark20Regular aria-hidden="true" />
      </Button>
      <div className="notice-main">
        <strong>{item.title}</strong>
        <span className="notice-meta">
          <time dateTime={item.dueAt}>
            {item.doneAt
              ? 'Done'
              : item.firedAt
                ? 'Was due ' + when(item.dueAt)
                : 'Due ' + when(item.dueAt)}
          </time>
          {item.links?.length ? (
            item.links.map((link) =>
              link.to.startsWith('/') && !link.to.startsWith('//') ? (
                <Link key={link.to} to={link.to}>
                  {link.title}
                </Link>
              ) : null,
            )
          ) : (
            <>
              {item.noteTitle && item.noteId ? (
                <Link to={'/collections/notes/' + item.noteId}>Note: {item.noteTitle}</Link>
              ) : null}
              {item.chatTitle && item.chatId ? (
                <Link
                  to={
                    '/?chat=' +
                    encodeURIComponent(item.chatId) +
                    (item.chatTitle ? '&title=' + encodeURIComponent(item.chatTitle) : '')
                  }
                >
                  Chat: {item.chatTitle}
                </Link>
              ) : null}
              {item.link?.startsWith('/') && !item.link.startsWith('//') ? (
                <Link to={item.link}>Opens: {item.linkTitle ?? 'Link'}</Link>
              ) : null}
            </>
          )}
        </span>
      </div>
      <Button
        iconOnly
        variant="ghost"
        className="destructive-action"
        title="Delete this reminder"
        aria-label={'Delete reminder: ' + item.title}
        onClick={() => removeReminder.mutate(item.id)}
      >
        <Delete20Regular aria-hidden="true" />
      </Button>
    </li>
  );
  return (
    <div className="rem-layout">
      <div className="rem-list page-stack">
        <SearchField label="Search reminders" value={term} onChange={setTerm} />
        {upcoming.length === 0 ? (
          term.trim() && <p className="muted">No reminders match your search.</p>
        ) : (
          <ul className="notice-list" aria-label="Upcoming reminders">
            {upcoming.map(row)}
          </ul>
        )}
        {done.length > 0 && (
          <>
            <h2 className="ax-kicker">Done</h2>
            <ul className="notice-list" aria-label="Done reminders">
              {done.map(row)}
            </ul>
          </>
        )}
      </div>
      <aside className="rem-side" aria-label="Set a reminder">
        <ReminderForm />
      </aside>
    </div>
  );
}

/** The notifications and reminders page: read, filter, clear, and switch desktop notifications on. */
export function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const tab: TabId = tabs.find((item) => item.id === params.get('tab'))?.id ?? 'notifications';
  const { available, list, unread, markRead, remove, clear } = useNotifications();
  const [filter, setFilter] = useState<'all' | AppNotification['kind']>('all');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (item) =>
          (filter === 'all' || item.kind === filter) &&
          matchesSearch(item.title + ' ' + (item.body ?? ''), term),
      ),
    [list.data, filter, term],
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  const shown = rows.slice(current * size, current * size + size);
  if (!available)
    return (
      <div className="page-stack">
        <PageHeader title="Notifications" />
        <p className="muted">Notifications are not connected for this workspace.</p>
      </div>
    );
  return (
    <div className="page-stack notifications-page">
      <PageHeader
        title="Notifications"
        action={
          tab === 'notifications' ? (
            <div className="page-actions">
              <Button
                variant="secondary"
                disabled={unread === 0 || markRead.isPending}
                onClick={() => markRead.mutate(undefined)}
              >
                Mark all as read
              </Button>
              <Button
                variant="secondary"
                className="destructive-action"
                disabled={!list.data?.length}
                busy={clear.isPending}
                onClick={() => clear.mutate(undefined)}
              >
                <Delete20Regular aria-hidden="true" />
                Clear all
              </Button>
            </div>
          ) : undefined
        }
      />
      <Tabs
        label="Notification sections"
        tabs={tabs}
        value={tab}
        onChange={(id) => setParams(id === 'notifications' ? {} : { tab: id }, { replace: true })}
      />
      {tab === 'reminders' ? (
        <RemindersPanel />
      ) : (
        <>
          <div className="history-toolbar">
            <SearchField
              label="Search notifications"
              value={term}
              onChange={(value) => {
                setTerm(value);
                setPage(0);
              }}
            />
            <Select
              compact
              label="Show"
              value={filter}
              options={[
                { value: 'all', label: 'All notifications' },
                { value: 'reminder', label: 'Reminders' },
                { value: 'security', label: 'Security' },
                { value: 'system', label: 'Notices' },
              ]}
              onChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'reminder' ||
                  value === 'security' ||
                  value === 'system'
                ) {
                  setFilter(value);
                  setPage(0);
                }
              }}
            />
          </div>
          {rows.length > 0 && (
            <div className="list-pager list-pager-top">
              <Pager
                total={rows.length}
                page={current}
                size={size}
                onPage={setPage}
                onSize={setSize}
                newer="Newer notifications"
                older="Older notifications"
              />
            </div>
          )}
          {(remove.error ?? clear.error ?? markRead.error) && (
            <ServiceFailure error={(remove.error ?? clear.error ?? markRead.error)!} />
          )}
          {list.isPending ? (
            <LoadingState label="Loading notifications…" />
          ) : list.error ? (
            <ServiceFailure
              error={list.error}
              onRetry={() => {
                void list.refetch();
              }}
            />
          ) : rows.length === 0 ? (
            (list.data?.length ?? 0) > 0 && (
              <p className="muted">Nothing matches your search or filter.</p>
            )
          ) : (
            <ul className="notice-list" aria-label="Notifications">
              {shown.map((item) => (
                <Entry
                  key={item.id}
                  item={item}
                  onClear={() => remove.mutate(item.id)}
                  onOpen={() => {
                    if (!item.readAt) markRead.mutate([item.id]);
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
