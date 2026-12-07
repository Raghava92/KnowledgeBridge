import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServiceError } from '../../services/errors';
import { ServiceError as Failure } from '../../services/errors';
import type { AppNotification, Reminder, ReminderInput } from '../../services/alertsService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';

/** Where a notification leads: the note a reminder came from, the security settings, or the notification list. */
export function notificationLink(item: AppNotification): string {
  const meta = item.meta ?? {};
  if (typeof meta.noteId === 'string' && meta.noteId) return '/collections/notes/' + meta.noteId;
  if (typeof meta.chatId === 'string' && meta.chatId)
    return (
      '/?chat=' +
      encodeURIComponent(meta.chatId) +
      (typeof meta.chatTitle === 'string' && meta.chatTitle
        ? '&title=' + encodeURIComponent(meta.chatTitle)
        : '')
    );
  if (typeof meta.link === 'string' && meta.link.startsWith('/')) return meta.link;
  return item.kind === 'security' ? '/settings?section=security' : '/notifications';
}

/** The signed-in person's notifications and reminders. The list is read every 20 seconds, which also turns due reminders into notifications. */
export function useNotifications(poll = false) {
  const { alerts } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const enabled = Boolean(alerts && user);
  const list = useQuery<AppNotification[], ServiceError>({
    queryKey: ['notifications', user?.id],
    enabled,
    staleTime: 10_000,
    // Keeps polling while the tab is in the background, so due reminders reach the desktop notification.
    ...(poll ? { refetchInterval: 20_000, refetchIntervalInBackground: true } : {}),
    queryFn: ({ signal }) => (alerts ? alerts.notifications(signal) : Promise.resolve([])),
  });
  const reminders = useQuery<Reminder[], ServiceError>({
    queryKey: ['reminders', user?.id],
    enabled,
    staleTime: 10_000,
    queryFn: ({ signal }) => (alerts ? alerts.reminders(signal) : Promise.resolve([])),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['notifications'] }),
      client.invalidateQueries({ queryKey: ['reminders'] }),
    ]);
  };
  const fail = () => Promise.reject(new Failure('unavailable'));
  const markRead = useMutation<void, ServiceError, string[] | undefined>({
    mutationFn: (ids) => (alerts ? alerts.markRead(ids) : fail()),
    onSuccess: refresh,
  });
  const remove = useMutation<void, ServiceError, string>({
    mutationFn: (id) => (alerts ? alerts.removeNotification(id) : fail()),
    onSuccess: refresh,
  });
  const clear = useMutation<void, ServiceError, void>({
    mutationFn: () => (alerts ? alerts.clearNotifications() : fail()),
    onSuccess: refresh,
  });
  const addReminder = useMutation<Reminder, ServiceError, ReminderInput>({
    mutationFn: (input) => (alerts ? alerts.addReminder(input) : fail()),
    onSuccess: refresh,
  });
  const finishReminder = useMutation<Reminder, ServiceError, { id: string; done: boolean }>({
    mutationFn: ({ id, done }) => (alerts ? alerts.completeReminder(id, done) : fail()),
    onSuccess: refresh,
  });
  const removeReminder = useMutation<void, ServiceError, string>({
    mutationFn: (id) => (alerts ? alerts.removeReminder(id) : fail()),
    onSuccess: refresh,
  });
  // A reminder turns into a notification when the list is read, so read it exactly when the next one falls due instead of waiting for the next 20-second poll.
  const dueSoon =
    poll && enabled
      ? (reminders.data ?? [])
          .filter((item) => !item.doneAt && !item.firedAt)
          .map((item) => Date.parse(item.dueAt))
          .filter((time) => Number.isFinite(time) && time > Date.now() - 2000)
          .sort((x, y) => x - y)[0]
      : undefined;
  const readList = list.refetch;
  const readReminders = reminders.refetch;
  useEffect(() => {
    if (dueSoon === undefined) return undefined;
    const timer = window.setTimeout(
      () => {
        void readList();
        void readReminders();
      },
      Math.min(Math.max(dueSoon - Date.now() + 600, 0), 2_000_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [dueSoon, readList, readReminders]);
  const unread = (list.data ?? []).filter((item) => !item.readAt).length;
  return {
    available: Boolean(alerts),
    list,
    reminders,
    unread,
    markRead,
    remove,
    clear,
    addReminder,
    finishReminder,
    removeReminder,
    refresh,
  };
}
