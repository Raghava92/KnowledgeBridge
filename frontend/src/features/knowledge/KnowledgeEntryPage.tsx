import { useParams, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { KnowledgeEntry } from './KnowledgeEntry';
import { KnowledgePage } from './KnowledgePage';
import { useKnowledgeItem } from './queries';

/** Add knowledge: notes, files or whole folders; {@code ?folder=} preselects where they are filed. */
export function KnowledgeCreatePage() {
  const [params] = useSearchParams();
  const folderId = params.get('folder');
  return (
    <>
      <KnowledgePage folderId={folderId} />
      <KnowledgeEntry item={null} defaultFolderId={folderId} />
    </>
  );
}
export function KnowledgeEditPage() {
  const { id = '' } = useParams();
  const query = useKnowledgeItem(id);
  if (query.isPending) return <LoadingState label="Loading knowledge to edit…" />;
  if (query.error)
    return (
      <ServiceFailure
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  return (
    <div className="page-stack knowledge-entry-page">
      <PageHeader
        eyebrow="Admin · knowledge"
        title="Edit knowledge"
        description="Changes restart ingestion. Retrieval locks stay in place."
      />
      <KnowledgeEntry key={query.data.id} item={query.data} />
    </div>
  );
}
