import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import type { ServiceError } from '../../services/errors';
import { useSession } from '../../features/auth/SessionProvider';
import { ErrorNotice } from './Feedback';

/** {@code newerServer} names a feature that needs a newer backend: a 404 for it means the running backend predates the page. */
export function ServiceFailure({
  error,
  onRetry,
  newerServer,
}: {
  error: ServiceError;
  onRetry?: () => void;
  newerServer?: string;
}) {
  const { expireSession } = useSession();
  useEffect(() => {
    if (error.code === 'unauthenticated') expireSession();
  }, [error.code, expireSession]);
  if (error.code === 'unauthenticated' || error.code === 'forbidden') {
    return (
      <div className="page-stack">
        <ErrorNotice message={error.message} />
        <Link className="text-link" to={error.code === 'unauthenticated' ? '/login' : '/'}>
          {error.code === 'unauthenticated' ? 'Sign in again' : 'Return to Ask'}
        </Link>
      </div>
    );
  }
  if (error.code === 'not-found' && newerServer) {
    return (
      <ErrorNotice
        message={
          newerServer +
          ' is not available on the running backend. Restart the backend so it picks up the latest version and applies its database updates, then reload this page.'
        }
      />
    );
  }
  return onRetry ? (
    <ErrorNotice message={error.message} onRetry={onRetry} />
  ) : (
    <ErrorNotice message={error.message} />
  );
}
