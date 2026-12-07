import { z } from 'zod';

export const deviceSchema = z.object({
  id: z.string().min(1),
  userAgent: z.string().max(400),
  address: z.string().max(80),
  createdAt: z.string().min(1),
  lastSeenAt: z.string().min(1),
  current: z.boolean(),
});
export const devicesSchema = z.array(deviceSchema).max(100);
/** `typed`: the person confirms with their password. `sign-in`: they have no password, so a fresh sign-in is the proof. */
export const stepUpStateSchema = z.object({
  active: z.boolean(),
  secondsLeft: z.number().int().min(0),
  method: z.enum(['typed', 'sign-in']).default('typed'),
});

export type Device = z.infer<typeof deviceSchema>;
export type StepUpState = z.infer<typeof stepUpStateSchema>;

export type DeviceKind = 'phone' | 'tablet' | 'computer';

/** A short name for a browser session: "Chrome on Windows". The raw user-agent text is only ever shown as a tooltip. */
export function describeDevice(userAgent: string): { label: string; kind: DeviceKind } {
  const agent = userAgent;
  const system = /iPhone/.test(agent)
    ? 'iPhone'
    : /iPad/.test(agent)
      ? 'iPad'
      : /Android/.test(agent)
        ? 'Android'
        : /Windows/.test(agent)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(agent)
            ? 'macOS'
            : /CrOS/.test(agent)
              ? 'ChromeOS'
              : /Linux/.test(agent)
                ? 'Linux'
                : '';
  // Order matters: Edge and Opera also say Chrome, and Chrome also says Safari.
  const browser = /Edg(e|A|iOS)?\//.test(agent)
    ? 'Edge'
    : /OPR\/|Opera/.test(agent)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(agent)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(agent)
          ? 'Chrome'
          : /Safari\//.test(agent)
            ? 'Safari'
            : '';
  const kind: DeviceKind =
    system === 'iPad'
      ? 'tablet'
      : system === 'iPhone' || (system === 'Android' && /Mobile/.test(agent))
        ? 'phone'
        : system === 'Android'
          ? 'tablet'
          : 'computer';
  const label =
    browser && system ? browser + ' on ' + system : browser || system || 'Unknown device';
  return { label, kind };
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago" - measured against {@link now}. */
export function sinceLabel(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return 'unknown';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? ' day ago' : ' days ago');
}
