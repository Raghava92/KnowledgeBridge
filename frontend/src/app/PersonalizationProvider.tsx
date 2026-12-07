import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { defaultPersonalization, personalizationSchema } from '../domain/personalization';
import type { Personalization } from '../domain/personalization';

type Value = {
  defaults: Personalization;
  error: string;
  update: (patch: Partial<Personalization>) => void;
  reset: () => void;
};
const Context = createContext<Value | null>(null);
function UserPreferences({ userId, children }: { userId: string; children: ReactNode }) {
  const key = 'knowledgebridge.personalization.v1.' + encodeURIComponent(userId);
  const [state, setState] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      const legacyEntity = localStorage.getItem('knowledgebridge.entity-search') !== 'false';
      if (!stored)
        return { defaults: { ...defaultPersonalization, entitySearch: legacyEntity }, error: '' };
      const raw: unknown = JSON.parse(stored);
      const migrated =
        raw && typeof raw === 'object' && !Array.isArray(raw) && !('entitySearch' in raw)
          ? { ...raw, entitySearch: legacyEntity }
          : raw;
      const parsed = personalizationSchema.safeParse(migrated);
      return parsed.success
        ? { defaults: parsed.data, error: '' }
        : {
            defaults: defaultPersonalization,
            error: 'Saved defaults were invalid. Choose your defaults again.',
          };
    } catch {
      return {
        defaults: defaultPersonalization,
        error: 'Device preferences could not be read. Defaults are available for this session.',
      };
    }
  });
  const value = useMemo<Value>(() => {
    const save = (defaults: Personalization) => {
      let error = '';
      try {
        localStorage.setItem(key, JSON.stringify(defaults));
      } catch {
        error = 'Device storage is unavailable. These defaults will last only for this session.';
      }
      setState({ defaults, error });
    };
    return {
      ...state,
      update: (patch) => save(personalizationSchema.parse({ ...state.defaults, ...patch })),
      reset: () => save(defaultPersonalization),
    };
  }, [state, key]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function PersonalizationProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  return (
    <UserPreferences key={userId} userId={userId}>
      {children}
    </UserPreferences>
  );
}
export function usePersonalization() {
  const value = useContext(Context);
  if (!value) throw new Error('Personalization requires a signed-in workspace.');
  return value;
}
