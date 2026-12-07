import { createContext, useCallback, useContext, useState } from 'react';
import { clearAllChats, clearAllUnsent } from '../../domain/unsentQuestion';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginInput, SessionUser } from '../../domain/session';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';

const sessionKey = ['session'] as const;

type SessionContextValue = {
  user: SessionUser | null;
  loading: boolean;
  error: ServiceError | null;
  retrySession: () => void;
  signIn: (input: LoginInput) => void;
  confirmServerSession: () => Promise<void>;
  signingIn: boolean;
  loginError: ServiceError | null;
  resetLoginError: () => void;
  signOut: () => void;
  signingOut: boolean;
  signedOut: boolean;
  clearSignOutRedirect: () => void;
  logoutError: ServiceError | null;
  expireSession: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { session } = useServices();
  const client = useQueryClient();
  const [signedOut, setSignedOut] = useState(false);
  const clearSignOutRedirect = useCallback(() => setSignedOut(false), []);
  const expireSession = useCallback(() => {
    setSignedOut(false);
    void client.cancelQueries();
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
    client.getMutationCache().clear();
    client.setQueryData(sessionKey, null);
  }, [client]);
  const sessionQuery = useQuery<SessionUser | null, ServiceError>({
    queryKey: sessionKey,
    queryFn: ({ signal }) => session.getSession(signal),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const confirmServerSession = useCallback(async () => {
    const authenticated = await session.getSession();
    if (!authenticated) throw new ServiceError('unauthenticated');
    await client.cancelQueries();
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
    client.getMutationCache().clear();
    setSignedOut(false);
    client.setQueryData(sessionKey, authenticated);
  }, [client, session]);

  const signIn = useMutation<SessionUser, ServiceError, LoginInput>({
    mutationFn: (input) => session.signIn(input),
    onMutate: async () => {
      await client.cancelQueries();
    },
    onSuccess: (user) => {
      setSignedOut(false);
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
      client.setQueryData(sessionKey, user);
      signIn.reset();
    },
    gcTime: 0,
    retry: false,
  });

  const signOut = useMutation<void, ServiceError>({
    mutationFn: () => session.signOut(),
    onMutate: async () => {
      await client.cancelQueries();
    },
    onSuccess: () => {
      setSignedOut(true);
      clearAllUnsent();
      clearAllChats();
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
      client.getMutationCache().clear();
      client.setQueryData(sessionKey, null);
      signIn.reset();
      signOut.reset();
    },
    retry: false,
  });

  return (
    <SessionContext.Provider
      value={{
        user: sessionQuery.isError ? null : (sessionQuery.data ?? null),
        loading: sessionQuery.isPending,
        error: sessionQuery.error,
        retrySession: () => {
          void sessionQuery.refetch();
        },
        signIn: (input) => {
          if (!signIn.isPending && !signOut.isPending) signIn.mutate(input);
        },
        confirmServerSession,
        signingIn: signIn.isPending,
        loginError: signIn.error,
        resetLoginError: signIn.reset,
        signOut: () => {
          if (!signOut.isPending && !signIn.isPending) signOut.mutate();
        },
        signingOut: signOut.isPending,
        signedOut,
        clearSignOutRedirect,
        logoutError: signOut.error,
        expireSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used within SessionProvider.');
  return session;
}
