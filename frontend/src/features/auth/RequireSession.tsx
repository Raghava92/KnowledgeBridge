import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Surface } from '../../components/ui/Surface';
import { ErrorNotice, LoadingState } from '../../components/ui/Feedback';
import { useSession } from './SessionProvider';

export function SessionGate() {
  const { loading, error, retrySession } = useSession();
  if (loading)
    return (
      <Surface className="session-screen">
        <LoadingState label="Checking your session…" />
      </Surface>
    );
  if (error && error.code !== 'unauthenticated') {
    return (
      <Surface className="session-screen">
        <ErrorNotice message={error.message} onRetry={retrySession} />
      </Surface>
    );
  }
  return <Outlet />;
}

export function RequireSession({ admin = false }: { admin?: boolean }) {
  const { user, signingOut, signedOut } = useSession();
  const location = useLocation();
  if (signingOut)
    return (
      <Surface className="session-screen">
        <LoadingState label="Signing out…" />
      </Surface>
    );
  if (!user)
    return signedOut ? (
      <Navigate to="/" replace />
    ) : (
      <Navigate to="/login" replace state={{ returnTo: location.pathname }} />
    );
  // A session that may only set up (or repair) sign-in methods is kept on the security screen.
  const onSecurityScreen =
    location.pathname === '/settings' &&
    new URLSearchParams(location.search).get('section') === 'security';
  if (user.restriction && !onSecurityScreen)
    return <Navigate to="/settings?section=security" replace />;
  if (admin && user.role !== 'ADMIN') return <Navigate to="/forbidden" replace />;
  return <Outlet />;
}
