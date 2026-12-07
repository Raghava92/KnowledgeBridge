import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';

export const reminderSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(300),
  dueAt: z.string().min(1),
  noteId: z.string().max(100).nullish(),
  noteTitle: z.string().max(200).nullish(),
  chatId: z.string().max(100).nullish(),
  chatTitle: z.string().max(200).nullish(),
  firedAt: z.string().nullish(),
  doneAt: z.string().nullish(),
  createdAt: z.string().nullish(),
  link: z.string().max(300).nullish(),
  linkTitle: z.string().max(200).nullish(),
  /** Everything the reminder opens, in the order it was picked. */
  links: z
    .array(z.object({ to: z.string().max(300), title: z.string().max(200) }))
    .max(10)
    .nullish(),
});
export type Reminder = z.infer<typeof reminderSchema>;
export const reminderInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  dueAt: z.string().datetime({ offset: true }),
  noteId: z.string().max(100).optional(),
  noteTitle: z.string().trim().max(200).optional(),
  chatId: z.string().max(100).optional(),
  chatTitle: z.string().trim().max(200).optional(),
  /** Any page or feature of the app the reminder opens (an in-app path), with the name that was picked. */
  link: z
    .string()
    .regex(/^\/(?!\/)[^\\]{0,299}$/)
    .optional(),
  linkTitle: z.string().trim().max(200).optional(),
  /** Everything the reminder opens (up to ten in-app paths with their names). */
  links: z
    .array(
      z.object({
        to: z.string().regex(/^\/(?!\/)[^\\]{0,299}$/),
        title: z.string().trim().min(1).max(200),
      }),
    )
    .max(10)
    .optional(),
});
export type ReminderInput = z.infer<typeof reminderInputSchema>;

export const notificationKindSchema = z.enum(['reminder', 'security', 'system']);
export const notificationSchema = z.object({
  id: z.string().min(1).max(100),
  kind: notificationKindSchema,
  title: z.string().min(1).max(200),
  body: z.string().max(1000).nullish(),
  tag: z.string().max(60).nullish(),
  meta: z.record(z.string(), z.unknown()).nullish(),
  createdAt: z.string().min(1),
  readAt: z.string().nullish(),
});
export type AppNotification = z.infer<typeof notificationSchema>;
export const notificationInputSchema = z.object({
  kind: z.enum(['security', 'system']),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(1000).optional(),
  tag: z.string().trim().max(60).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});
export type NotificationInput = z.infer<typeof notificationInputSchema>;

/** A person's own reminders and notifications. A reminder that comes due turns into a notification. */
export interface AlertsService {
  reminders(signal?: AbortSignal): Promise<Reminder[]>;
  addReminder(input: ReminderInput): Promise<Reminder>;
  completeReminder(id: string, done: boolean): Promise<Reminder>;
  removeReminder(id: string): Promise<void>;
  notifications(signal?: AbortSignal): Promise<AppNotification[]>;
  addNotification(input: NotificationInput): Promise<AppNotification>;
  markRead(ids?: string[]): Promise<void>;
  removeNotification(id: string): Promise<void>;
  clearNotifications(): Promise<void>;
}
export type AlertsTransport = {
  [K in keyof AlertsService]: (...args: Parameters<AlertsService[K]>) => Promise<unknown>;
};

const idSchema = z.string().min(1).max(100);
function valid<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ServiceError('validation');
  return parsed.data;
}
async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new ServiceError(normalizeServiceError(error).code);
  }
}

export function createAlertsService(transport: AlertsTransport): AlertsService {
  return {
    reminders: (signal) =>
      boundary(async () =>
        parseResponse(z.array(reminderSchema).max(500), await transport.reminders(signal)),
      ),
    addReminder: (input) =>
      boundary(async () =>
        parseResponse(
          reminderSchema,
          await transport.addReminder(valid(reminderInputSchema, input)),
        ),
      ),
    completeReminder: (id, done) =>
      boundary(async () =>
        parseResponse(reminderSchema, await transport.completeReminder(valid(idSchema, id), done)),
      ),
    removeReminder: (id) =>
      boundary(async () => {
        await transport.removeReminder(valid(idSchema, id));
      }),
    notifications: (signal) =>
      boundary(async () =>
        parseResponse(z.array(notificationSchema).max(500), await transport.notifications(signal)),
      ),
    addNotification: (input) =>
      boundary(async () =>
        parseResponse(
          notificationSchema,
          await transport.addNotification(valid(notificationInputSchema, input)),
        ),
      ),
    markRead: (ids) =>
      boundary(async () => {
        await transport.markRead(ids?.map((id) => valid(idSchema, id)));
      }),
    removeNotification: (id) =>
      boundary(async () => {
        await transport.removeNotification(valid(idSchema, id));
      }),
    clearNotifications: () =>
      boundary(async () => {
        await transport.clearNotifications();
      }),
  };
}

/** Demo mode keeps reminders and notifications in this browser only, per signed-in person. */
export function createDemoAlerts(currentUserId: () => string | null): AlertsService {
  const key = (name: string) => 'kb-' + name + '-' + (currentUserId() ?? 'anonymous');
  const read = <T>(name: string, schema: z.ZodType<T>): T[] => {
    try {
      const parsed = z
        .array(schema)
        .safeParse(JSON.parse(window.localStorage.getItem(key(name)) ?? '[]'));
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  };
  const write = (name: string, items: unknown[]) => {
    try {
      window.localStorage.setItem(key(name), JSON.stringify(items.slice(0, 500)));
    } catch {
      /* storage unavailable: items last for this page only */
    }
  };
  const memory: {
    reminders: Reminder[] | null;
    notifications: AppNotification[] | null;
    user: string | null;
  } = { reminders: null, notifications: null, user: null };
  const sync = () => {
    const user = currentUserId();
    if (memory.user !== user) {
      memory.user = user;
      memory.reminders = null;
      memory.notifications = null;
    }
  };
  const reminders = () => {
    sync();
    return memory.reminders ?? (memory.reminders = read('reminders', reminderSchema));
  };
  const notifications = () => {
    sync();
    return (
      memory.notifications ?? (memory.notifications = read('notifications', notificationSchema))
    );
  };
  const saveReminders = (items: Reminder[]) => {
    memory.reminders = items;
    write('reminders', items);
  };
  const saveNotifications = (items: AppNotification[]) => {
    memory.notifications = items;
    write('notifications', items);
  };
  return {
    reminders: async () =>
      [...reminders()].sort(
        (a, b) =>
          Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || a.dueAt.localeCompare(b.dueAt),
      ),
    addReminder: async (raw) => {
      const input = valid(reminderInputSchema, raw);
      if (Date.parse(input.dueAt) < Date.now() - 120_000) throw new ServiceError('validation');
      const created: Reminder = {
        id: crypto.randomUUID(),
        title: input.title,
        dueAt: input.dueAt,
        noteId: input.noteId ?? null,
        noteTitle: input.noteTitle ?? null,
        chatId: input.chatId ?? null,
        chatTitle: input.chatTitle ?? null,
        firedAt: null,
        doneAt: null,
        createdAt: new Date().toISOString(),
        link: input.link ?? null,
        linkTitle: input.linkTitle ?? null,
        links: input.links ?? [],
      };
      saveReminders([...reminders(), created]);
      return created;
    },
    completeReminder: async (id, done) => {
      const found = reminders().find((item) => item.id === id);
      if (!found) throw new ServiceError('not-found');
      const updated = {
        ...found,
        doneAt: done ? (found.doneAt ?? new Date().toISOString()) : null,
      };
      saveReminders(reminders().map((item) => (item.id === id ? updated : item)));
      return updated;
    },
    removeReminder: async (id) => {
      saveReminders(reminders().filter((item) => item.id !== id));
    },
    notifications: async () => {
      const now = Date.now();
      const due = reminders().filter(
        (item) => !item.firedAt && !item.doneAt && Date.parse(item.dueAt) <= now,
      );
      if (due.length) {
        saveReminders(
          reminders().map((item) =>
            due.includes(item) ? { ...item, firedAt: new Date(now).toISOString() } : item,
          ),
        );
        saveNotifications([
          ...due.map((item): AppNotification => ({
            id: crypto.randomUUID(),
            kind: 'reminder',
            title: item.title,
            body: item.noteTitle ?? item.chatTitle ?? null,
            tag: 'reminder',
            meta: {
              reminderId: item.id,
              ...(item.noteId ? { noteId: item.noteId } : {}),
              ...(item.noteTitle ? { noteTitle: item.noteTitle } : {}),
              ...(item.chatId ? { chatId: item.chatId } : {}),
              ...(item.chatTitle ? { chatTitle: item.chatTitle } : {}),
              dueAt: item.dueAt,
            },
            createdAt: new Date(now).toISOString(),
            readAt: null,
          })),
          ...notifications(),
        ]);
      }
      return [...notifications()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    addNotification: async (raw) => {
      const input = valid(notificationInputSchema, raw);
      const recent = input.tag
        ? notifications().find(
            (item) =>
              item.tag === input.tag && Date.now() - Date.parse(item.createdAt) < 55 * 60_000,
          )
        : undefined;
      if (recent) return recent;
      const created: AppNotification = {
        id: crypto.randomUUID(),
        kind: input.kind,
        title: input.title,
        body: input.body ?? null,
        tag: input.tag ?? null,
        meta: input.meta ?? null,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      saveNotifications([created, ...notifications()]);
      return created;
    },
    markRead: async (ids) => {
      const stamp = new Date().toISOString();
      saveNotifications(
        notifications().map((item) =>
          !item.readAt && (!ids || ids.includes(item.id)) ? { ...item, readAt: stamp } : item,
        ),
      );
    },
    removeNotification: async (id) => {
      saveNotifications(notifications().filter((item) => item.id !== id));
    },
    clearNotifications: async () => {
      saveNotifications([]);
    },
  };
}
