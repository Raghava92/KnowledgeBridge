import { useState } from 'react';
import { useProductivity } from './hooks';
import { SourceReference } from './SourceReference';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
export function ReviewsPage() {
  const data = useProductivity(['reviews']);
  const [filter, setFilter] = useState('attention');
  const [limit, setLimit] = useState(20);
  if (!data.service)
    return <p className="empty-state">Review tracking services are not configured.</p>;
  const visible = data.reviews.data?.filter((entry) =>
    filter === 'all' || filter === 'mine'
      ? filter === 'all' || entry.ownerId === data.user?.id
      : entry.outdated ||
        !entry.lastReviewedAt ||
        Boolean(entry.dueAt && Date.parse(entry.dueAt) < Date.now()),
  );
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Knowledge quality"
        title="Source reviews"
        description="Assign owners and review dates to keep knowledge current."
      />
      <Select
        label="Review filter"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setLimit(20);
        }}
        options={[
          { value: 'attention', label: 'Needs attention' },
          { value: 'mine', label: 'Assigned to me' },
          { value: 'all', label: 'All tracked sources' },
        ]}
      />
      {data.reviews.isPending ? (
        <LoadingState label="Loading review queue…" />
      ) : data.reviews.error ? (
        <ServiceFailure
          error={data.reviews.error}
          onRetry={() => {
            void data.reviews.refetch();
          }}
        />
      ) : (
        <div className="productivity-cards">
          {visible?.slice(0, limit).map((entry) => (
            <article className="productivity-card" key={entry.sourceId}>
              <SourceReference id={entry.sourceId} />
              <p>
                Owner:{' '}
                {data.people.data?.find((person) => person.id === entry.ownerId)?.name ??
                  entry.ownerId}
              </p>
              <p>
                {entry.outdated
                  ? 'Flagged outdated'
                  : !entry.lastReviewedAt
                    ? 'Not reviewed'
                    : 'Last reviewed ' + new Date(entry.lastReviewedAt).toLocaleDateString()}
              </p>
              {entry.dueAt && (
                <p>
                  {Date.parse(entry.dueAt) < Date.now() ? 'Overdue: ' : 'Next review: '}
                  {new Date(entry.dueAt).toLocaleDateString()}
                </p>
              )}
              <p className="muted">Open the source to update its review.</p>
            </article>
          ))}
        </div>
      )}
      {visible && visible.length > limit && (
        <Button variant="secondary" onClick={() => setLimit((value) => value + 20)}>
          Show more reviews
        </Button>
      )}
      {!data.reviews.isPending &&
        !data.reviews.error &&
        !visible?.length &&
        (data.reviews.data?.length ?? 0) > 0 && (
          <p className="muted">No tracked sources match this view.</p>
        )}
    </div>
  );
}
