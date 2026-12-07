import { Edit20Regular } from '../../components/ui/appIcons';
import { ActionLink } from '../../components/ui/ActionLink';
import { WorkspaceFiles } from './WorkspaceFiles';
import { DocumentOpen } from './DocumentOpen';
import { SourceTools } from '../productivity/SourceTools';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { knowledgeTypeLabels } from '../../domain/knowledge';
import { Link, useParams, useLocation } from 'react-router-dom';
import { Surface } from '../../components/ui/Surface';
import { LoadingState } from '../../components/ui/Feedback';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useSession } from '../auth/SessionProvider';
import { useKnowledgeItem } from './queries';
import { SourceEntities } from '../entities/SourceEntities';
import { CitedText } from './CitedText';
import { findQuoteRanges } from '../../domain/cited';
import { isMediaType } from '../../domain/media';
import { MediaSource } from '../media/MediaSource';

export function SourcePage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const state: unknown = location.state;
  const requested =
    state && typeof state === 'object' && 'returnTo' in state && typeof state.returnTo === 'string'
      ? state.returnTo
      : '';
  const cited =
    state && typeof state === 'object' && 'cited' in state && Array.isArray(state.cited)
      ? state.cited.filter((quote: unknown): quote is string => typeof quote === 'string')
      : [];
  const returnTo =
    /^\/(?:\?[^#]*)?$/.test(requested) || /^\/(?:history|library)(?:\?[^#]*)?$/.test(requested)
      ? requested
      : null;
  const source = useKnowledgeItem(id);
  const { user } = useSession();
  const backLink = (
    <Link className="text-link" to={returnTo ?? (user?.role === 'ADMIN' ? '/knowledge' : '/')}>
      ←{' '}
      {returnTo?.startsWith('/history') || returnTo?.startsWith('/collections')
        ? 'Back to Collections'
        : returnTo
          ? 'Back to conversation'
          : 'Back to workspace'}
    </Link>
  );
  if (source.isPending)
    return (
      <div className="page-stack source-page">
        {backLink}
        <LoadingState label="Opening the original source…" />
      </div>
    );
  if (source.error)
    return (
      <div className="page-stack source-page">
        {backLink}
        <ServiceFailure
          error={source.error}
          onRetry={() => {
            void source.refetch();
          }}
        />
      </div>
    );
  const item = source.data;
  const highlighted =
    !item.hidden &&
    cited.length > 0 &&
    Boolean(item.content) &&
    findQuoteRanges(item.content, cited).length > 0;
  return (
    <div className="page-stack source-page">
      {backLink}
      <PageHeader
        eyebrow={item.attachments?.length ? 'Knowledge workspace' : 'Original source'}
        title={item.title}
        description={`${item.attachments?.length ? `Workspace · ${item.attachments.length} files` : knowledgeTypeLabels[item.type]} · ${item.owner} · ${new Date(item.createdAt).toLocaleDateString()}`}
        action={
          <div className="page-actions">
            <ExportMenu
              title={item.title}
              filename="source"
              text={[item.description, item.content].filter(Boolean).join('\n\n')}
            />
            {user?.role === 'ADMIN' ? (
              <ActionLink
                to={`/knowledge/${encodeURIComponent(item.id)}/edit`}
                title="Edit knowledge"
              >
                <Edit20Regular className="action-glyph" aria-hidden="true" />
              </ActionLink>
            ) : null}
          </div>
        }
      />
      <div className="source-state">
        <StatusBadge status={item.status} />
        {item.hidden && <span className="muted">Retrieval locked</span>}
      </div>
      {!item.hidden && item.status === 'completed' && <SourceTools id={item.id} />}
      {item.description && <p className="page-description">{item.description}</p>}
      {isMediaType(item.type) ? (
        <MediaSource item={item} cited={cited} />
      ) : (
        <>
          {highlighted && <CitedText text={item.content} quotes={cited} />}
          {item.attachments?.length ? (
            <WorkspaceFiles item={item} />
          ) : item.fileName ? (
            <DocumentOpen
              id={item.id}
              name={item.fileName}
              downloadAllowed={item.downloadAllowed ?? false}
            />
          ) : highlighted ? null : (
            <Surface className="document-surface">
              <p className="document-content">{item.content}</p>
            </Surface>
          )}
        </>
      )}
      <p className="source-meta">Source identifier: {item.id}</p>
      {!item.hidden && item.status === 'completed' ? (
        <SourceEntities id={item.id} tags={item.entities} />
      ) : (
        <p className="muted">
          Related entities become available for unlocked, completed knowledge.
        </p>
      )}
    </div>
  );
}
