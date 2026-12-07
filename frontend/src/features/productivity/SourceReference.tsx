import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import type { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
export function SourceReference({ id }: { id: string }) {
  const { productivity } = useServices();
  const { user } = useSession();
  const source = useQuery<
    Awaited<ReturnType<NonNullable<typeof productivity>['sourceInfo']>>,
    ServiceError
  >({
    queryKey: ['productivity', user?.id, 'source', id],
    queryFn: ({ signal }) => productivity!.sourceInfo(id, signal),
    enabled: Boolean(productivity && user),
  });
  if (source.isPending) return <span className="muted">Loading source…</span>;
  if (source.error)
    return (
      <span className="muted">
        {['not-found', 'forbidden', 'validation'].includes(source.error.code) ? (
          'Source unavailable or locked'
        ) : (
          <Button
            variant="ghost"
            onClick={() => {
              void source.refetch();
            }}
          >
            Retry source
          </Button>
        )}
      </span>
    );
  if (!source.data) return <span className="muted">Source unavailable</span>;
  return (
    <Link className="text-link" to={'/sources/' + encodeURIComponent(id)}>
      {source.data.title}
    </Link>
  );
}
