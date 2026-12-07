import { Navigate, useLocation, useSearchParams } from 'react-router-dom';

type TabId = 'requests' | 'reviews';

/** Requests and Reviews now live in Collections; the old Workspace address opens the matching tab there. */
export function WorkspacePage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const tab: TabId = params.get('tab') === 'reviews' ? 'reviews' : 'requests';
  return <Navigate to={'/collections?tab=' + tab} replace state={location.state} />;
}

/** The old addresses keep working: they open the matching tab, and a question sent with a request is kept. */
export function WorkspaceRedirect({ tab }: { tab: TabId }) {
  const location = useLocation();
  return <Navigate to={'/collections?tab=' + tab} replace state={location.state} />;
}

/** An address that was renamed: the same page under its new path, with the rest of the path, query and state kept. */
export function MovedPath({ from, to }: { from: string; to: string }) {
  const location = useLocation();
  const rest = location.pathname.startsWith(from) ? location.pathname.slice(from.length) : '';
  return (
    <Navigate to={to + rest + location.search + location.hash} replace state={location.state} />
  );
}
