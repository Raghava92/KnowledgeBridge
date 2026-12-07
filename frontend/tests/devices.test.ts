import { describe, expect, it } from 'vitest';
import { describeDevice, devicesSchema, sinceLabel } from '../src/domain/devices';

const chromeWindows =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const edgeWindows = chromeWindows + ' Edg/126.0.0.0';
const safariIphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const chromeAndroid =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const firefoxLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0';

describe('describeDevice', () => {
  it('names the browser and system', () => {
    expect(describeDevice(chromeWindows)).toEqual({ label: 'Chrome on Windows', kind: 'computer' });
    expect(describeDevice(firefoxLinux)).toEqual({ label: 'Firefox on Linux', kind: 'computer' });
  });
  it('tells Edge from Chrome and Chrome from Safari', () => {
    expect(describeDevice(edgeWindows).label).toBe('Edge on Windows');
    expect(describeDevice(safariIphone).label).toBe('Safari on iPhone');
  });
  it('knows phones', () => {
    expect(describeDevice(safariIphone).kind).toBe('phone');
    expect(describeDevice(chromeAndroid)).toEqual({ label: 'Chrome on Android', kind: 'phone' });
  });
  it('falls back without guessing', () => {
    expect(describeDevice('')).toEqual({ label: 'Unknown device', kind: 'computer' });
    expect(describeDevice('curl/8.0').label).toBe('Unknown device');
  });
});

describe('sinceLabel', () => {
  const now = Date.parse('2026-11-03T12:00:00Z');
  it('speaks in whole units', () => {
    expect(sinceLabel('2026-11-03T11:59:40Z', now)).toBe('just now');
    expect(sinceLabel('2026-11-03T11:55:00Z', now)).toBe('5 minutes ago');
    expect(sinceLabel('2026-11-03T11:00:00Z', now)).toBe('1 hour ago');
    expect(sinceLabel('2026-11-01T12:00:00Z', now)).toBe('2 days ago');
  });
  it('does not invent a time', () => {
    expect(sinceLabel('not a date', now)).toBe('unknown');
  });
});

describe('devicesSchema', () => {
  it('accepts the server list and rejects a row with no id', () => {
    const row = {
      id: 'a',
      userAgent: chromeWindows,
      address: '127.0.0.1',
      createdAt: '2026-11-03T10:00:00Z',
      lastSeenAt: '2026-11-03T11:00:00Z',
      current: true,
    };
    expect(devicesSchema.safeParse([row]).success).toBe(true);
    expect(devicesSchema.safeParse([{ ...row, id: '' }]).success).toBe(false);
  });
});
