import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SecurityProfile } from '../../domain/security';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';

const HOUR_MS = 60 * 60 * 1000;
const CHECK_MS = 60 * 1000;

function remembered(key: string): number {
  try {
    return Number(window.localStorage.getItem(key) ?? 0) || 0;
  } catch {
    return 0;
  }
}
function remember(key: string, value: number) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* the reminder simply shows again next hour */
  }
}

/**
 * Keeps people reminded to finish their security setup (authenticator, passkey, recovery email, recovery number, backup
 * codes) until it is done. {@code attention} stays true the whole time (for the marker on Settings); {@code due} turns true
 * at most once an hour (for the pop-up). Nothing is shown once setup is complete or the person switched reminders off.
 */
export function useSecurityReminder() {
  const { security } = useServices();
  const { user } = useSession();
  const profile = useQuery<SecurityProfile>({
    queryKey: ['security-reminder', user?.id],
    enabled: Boolean(security && user && !user.restriction),
    retry: false,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => security!.profile(signal),
  });
  const data = profile.data;
  const missing = data && data.remindersEnabled && !data.setupComplete ? data.setupMissing : [];
  const storageKey = 'kb-security-reminder-' + (user?.id ?? 'anonymous');
  const [due, setDue] = useState(false);
  const count = missing.length;
  useEffect(() => {
    const check = () => setDue(count > 0 && Date.now() - remembered(storageKey) >= HOUR_MS);
    check();
    const timer = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [count, storageKey]);
  const dismiss = useCallback(() => {
    remember(storageKey, Date.now());
    setDue(false);
  }, [storageKey]);
  return { attention: count > 0, missing, due, dismiss };
}
