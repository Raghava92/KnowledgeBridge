/**
 * Long-running work the person started in this tab (file uploads, folder uploads), published here and shown by the
 * activity panel at the top of the page next to server-side work such as transcription. Each task has a stable id;
 * {@code total} absent means the length is unknown (an indeterminate bar).
 */
export type ActivityTask = {
  id: string;
  kind: 'upload' | 'folder';
  label: string;
  detail?: string;
  done: number;
  total?: number;
  /** Bytes for uploads, items for folders: decides how the numbers read. */
  unit: 'bytes' | 'items';
  failed?: number;
};

type Listener = () => void;
const listeners = new Set<Listener>();
let tasks: readonly ActivityTask[] = [];

/** The current tasks, newest first; the same array until something changes (safe for useSyncExternalStore). */
export function activityTasks(): readonly ActivityTask[] {
  return tasks;
}

/** Calls {@code listener} on every change; returns the unsubscribe function. */
export function subscribeActivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: readonly ActivityTask[]): void {
  tasks = next;
  for (const listener of listeners) listener();
}

/** Adds or replaces the task with this id. */
export function putActivity(task: ActivityTask): void {
  publish([task, ...tasks.filter((item) => item.id !== task.id)]);
}

/** Removes the task with this id; unknown ids are ignored. */
export function endActivity(id: string): void {
  if (tasks.some((item) => item.id === id)) publish(tasks.filter((item) => item.id !== id));
}

let uploads = 0;
/** Files whose row the caller keeps open after the last byte, until the server's own status for the item takes over. */
const held = new WeakMap<File, string>();

/**
 * Shows {@code file} under Work in progress at once (before the first byte is sent) and keeps the row through the
 * server's save after the last byte, so the panel never empties between the upload and the item's own status. The caller
 * ends the row with {@link endActivity} and the returned id.
 */
export function holdUpload(file: File): string {
  const id = 'upload-' + ++uploads;
  held.set(file, id);
  putActivity({
    id,
    kind: 'upload',
    label: file.name,
    detail: 'Starting the upload',
    done: 0,
    unit: 'bytes',
  });
  return id;
}

/**
 * An axios onUploadProgress handler for {@code file}: publishes its byte progress as an upload task. The task ends when
 * the last byte is sent (the server's processing then shows as that item's own status), unless {@link holdUpload} keeps
 * it: then it reads "Saving on the server" until the caller ends it.
 */
export function trackUpload(file: File) {
  const kept = held.get(file);
  const id = kept ?? 'upload-' + ++uploads;
  return {
    onUploadProgress: (event: { loaded: number; total?: number }) => {
      const total = event.total ?? file.size;
      if (event.loaded < total)
        putActivity({
          id,
          kind: 'upload',
          label: file.name,
          done: event.loaded,
          total,
          unit: 'bytes',
        });
      else if (kept)
        putActivity({
          id,
          kind: 'upload',
          label: file.name,
          detail: 'Saving on the server',
          done: total,
          unit: 'bytes',
        });
      else endActivity(id);
    },
  };
}
