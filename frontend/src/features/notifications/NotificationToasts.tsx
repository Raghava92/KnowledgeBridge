import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  askOnFirstGesture,
  doNotDisturb,
  showNewOsNotifications,
  watchDoNotDisturb,
} from './osNotifications';
import { Alert20Filled, ShieldKeyhole20Filled } from '../../components/ui/appIcons';
import type { SecurityProfile } from '../../domain/security';
import type { AppNotification } from '../../services/alertsService';
import { useServices } from '../../services/ServicesProvider';
import { Button } from '../../components/primitives';
import { notificationLink, useNotifications } from './useNotifications';

const labels: Record<SecurityProfile['setupMissing'][number], string> = {
  totp: 'an authenticator app',
  passkey: 'a passkey',
  'recovery-email': 'a recovery email',
  phone: 'a recovery phone number',
  'backup-codes': 'saved backup codes',
};
const MAX_VISIBLE = 3;

/**
 * New notifications (due reminders, the hourly security-setup nudge) arrive bottom left, announced by a small pixel bell. Every one is
 * also kept in the Notifications page with its tag and details until it is cleared. Dismissing a pop-up only marks it as read.
 */
export function NotificationToasts({
  security,
}: {
  security: { missing: SecurityProfile['setupMissing']; due: boolean; dismiss: () => void };
}) {
  const { alerts } = useServices();
  const { list, markRead, addReminder, refresh } = useNotifications(true);
  const navigate = useNavigate();
  const quiet = useSyncExternalStore(watchDoNotDisturb, doNotDisturb);
  const [toasts, setToasts] = useState<Array<AppNotification & { local?: true }>>([]);
  const seen = useRef(new Set<string>());
  const first = useRef(true);
  const raising = useRef(false);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  // A pop-up slides away instead of vanishing.
  const drop = useCallback((id: string) => {
    setLeaving((current) => new Set(current).add(id));
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
      setLeaving((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }, 180);
  }, []);

  // Desktop notifications are on by default; the browser only asks for permission inside a click or key press.
  useEffect(() => askOnFirstGesture(), []);

  // The hourly security reminder becomes a notification (the server keeps one per hour), then arrives like any other.
  useEffect(() => {
    if (!alerts || !security.due || raising.current) return;
    raising.current = true;
    void alerts
      .addNotification({
        kind: 'security',
        title: 'Finish securing your account',
        tag: 'security-setup',
        meta: { link: '/settings?section=security' },
        body:
          'You can still add ' +
          security.missing.map((item) => labels[item]).join(', ') +
          '. They are how you get back in if you lose your password manager or phone.',
      })
      .then(() => {
        security.dismiss();
        return refresh();
      })
      .catch(() => {
        security.dismiss();
      })
      .finally(() => {
        raising.current = false;
      });
  }, [alerts, security, refresh]);

  useEffect(() => {
    const data = list.data;
    if (!data) return;
    showNewOsNotifications(data, (item) => navigate(notificationLink(item)));
    const fresh = data.filter((item) => !seen.current.has(item.id) && !item.readAt);
    for (const item of data) seen.current.add(item.id);
    // Right after sign-in only what arrived in the last quarter hour is shown; later, everything new is.
    const show = first.current
      ? fresh.filter((item) => Date.now() - Date.parse(item.createdAt) < 15 * 60_000)
      : fresh;
    first.current = false;
    if (!doNotDisturb() && show.length)
      setToasts((current) =>
        [...show.sort((a, b) => a.createdAt.localeCompare(b.createdAt)), ...current].slice(
          0,
          MAX_VISIBLE,
        ),
      );
  }, [list.data, navigate]);

  // Short confirmations from elsewhere in the app ("Reminder set for 3:20 PM") use the same pop-up and go away by themselves.
  useEffect(() => {
    const show = (event: Event) => {
      if (doNotDisturb()) return;
      const detail = (event as CustomEvent<{ title: string; body: string }>).detail;
      const id = 'local-' + Date.now() + Math.random().toString(36).slice(2, 6);
      setToasts((current) =>
        [
          {
            id,
            kind: 'system' as const,
            title: detail.title,
            body: detail.body,
            createdAt: new Date().toISOString(),
            local: true as const,
          },
          ...current,
        ].slice(0, MAX_VISIBLE),
      );
      window.setTimeout(() => drop(id), 6000);
    };
    window.addEventListener('kb-announce', show);
    return () => window.removeEventListener('kb-announce', show);
  }, [drop]);
  useEffect(() => {
    if (quiet) {
      setToasts([]);
      setLeaving(new Set());
    }
  }, [quiet]);
  if (quiet || !toasts.length) return null;
  const close = (id: string) => {
    drop(id);
    if (!id.startsWith('local-')) markRead.mutate([id]);
  };
  return (
    <div className="pal-toasts" role="region" aria-label="New notifications">
      {toasts.map((item) => (
        <aside
          key={item.id}
          className="pal-toast"
          data-kind={item.kind}
          data-leaving={leaving.has(item.id) || undefined}
          role="status"
          aria-live="polite"
        >
          <span className="pal-toast-icon" aria-hidden="true">
            {item.kind === 'security' ? <ShieldKeyhole20Filled /> : <Alert20Filled />}
          </span>
          <div className="pal-toast-body">
            <span className="pal-toast-tag">
              {item.local
                ? 'Done'
                : item.kind === 'reminder'
                  ? 'Reminder'
                  : item.kind === 'security'
                    ? 'Security'
                    : 'Notice'}
            </span>
            <strong>{item.title}</strong>
            {item.body && <p>{item.body}</p>}
            <div className="pal-toast-actions">
              {!item.local && (
                <Link
                  className="button button-primary"
                  to={notificationLink(item)}
                  onClick={() => close(item.id)}
                >
                  {item.kind === 'security' ? 'Open security settings' : 'Open'}
                </Link>
              )}
              {item.kind === 'reminder' && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const meta = item.meta ?? {};
                    addReminder.mutate({
                      title: item.title,
                      dueAt: new Date(Date.now() + 10 * 60_000).toISOString(),
                      ...(typeof meta.noteId === 'string' ? { noteId: meta.noteId } : {}),
                      ...(typeof meta.noteTitle === 'string' ? { noteTitle: meta.noteTitle } : {}),
                      ...(typeof meta.chatId === 'string' ? { chatId: meta.chatId } : {}),
                      ...(typeof meta.chatTitle === 'string' ? { chatTitle: meta.chatTitle } : {}),
                    });
                    close(item.id);
                  }}
                >
                  Snooze 10 min
                </Button>
              )}
              <Button variant="ghost" onClick={() => close(item.id)}>
                Dismiss
              </Button>
            </div>
          </div>
        </aside>
      ))}
    </div>
  );
}
