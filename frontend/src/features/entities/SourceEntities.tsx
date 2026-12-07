import { associatedEntities } from '../../domain/associatedEntities';
import {
  Person20Regular,
  Folder20Regular,
  People20Regular,
  Tag20Regular,
  ArrowUpRight20Regular,
} from '../../components/ui/appIcons';
import type { KnowledgeItem } from '../../domain/knowledge';
import { useQueryHistory } from '../ask/QueryHistory';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { entityName } from '../../domain/entities';
import type { Entity } from '../../domain/entities';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

export function SourceEntities({ id, tags }: { id: string; tags?: KnowledgeItem['entities'] }) {
  const history = useQueryHistory();
  const { entities } = useServices();
  const { user } = useSession();
  const result = useQuery<Entity[], ServiceError>({
    queryKey: ['entities', user?.id, 'source', id],
    queryFn: ({ signal }) => entities.forSource(id, signal),
    staleTime: 0,
  });
  const combined = new Map<string, Entity>();
  for (const entity of [...(result.data ?? []), ...associatedEntities(tags)])
    combined.set(entity.kind + ':' + entityName(entity).toLowerCase(), entity);
  const groups = ['person', 'project', 'team', 'unknown'] as const;
  const icons = {
    person: Person20Regular,
    project: Folder20Regular,
    team: People20Regular,
    unknown: Tag20Regular,
  };
  return (
    <section aria-label="Related entities">
      <h2>Related entities</h2>
      {result.isPending ? (
        <LoadingState label="Loading related entities…" />
      ) : result.error ? (
        <ServiceFailure
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : combined.size ? (
        <div className="source-entity-groups">
          {groups.map((kind) => {
            const entries = [...combined.values()].filter((entity) => entity.kind === kind);
            const Icon = icons[kind];
            return entries.length ? (
              <section key={kind}>
                <h3>
                  <Icon aria-hidden="true" />
                  {kind === 'person'
                    ? 'People'
                    : kind === 'project'
                      ? 'Projects'
                      : kind === 'team'
                        ? 'Teams'
                        : 'Other entities'}{' '}
                  <span>{entries.length}</span>
                </h3>
                <ul className="entity-links">
                  {entries.map((entity) => (
                    <li key={entity.id}>
                      <Link
                        className="source-entity-link"
                        to="/"
                        state={{ entityQuery: entityName(entity) }}
                        onClick={(event) => {
                          if (
                            event.button === 0 &&
                            !event.ctrlKey &&
                            !event.metaKey &&
                            !event.shiftKey &&
                            !event.altKey
                          )
                            history.startNew();
                        }}
                      >
                        {entityName(entity)}
                        <ArrowUpRight20Regular aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null;
          })}
        </div>
      ) : (
        <p className="muted">No entities detected in this source.</p>
      )}
    </section>
  );
}
