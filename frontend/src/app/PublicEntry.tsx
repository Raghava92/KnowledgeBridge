import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../features/auth/SessionProvider';
import { HomePage } from '../features/home/HomePage';

export function PublicEntry() {
  const { user, signedOut, clearSignOutRedirect } = useSession();
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname === '/' && signedOut) clearSignOutRedirect();
  }, [pathname, signedOut, clearSignOutRedirect]);
  return pathname === '/' && !user ? <HomePage /> : <Outlet />;
}
