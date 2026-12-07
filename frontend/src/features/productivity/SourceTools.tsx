import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useProductivity } from './hooks';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
/** Review tracking for one source: owner, next review date and an outdated flag. */
export function SourceTools({ id }: { id: string }) {
  const data = useProductivity(['reviews']);
  const [editing, setEditing] = useState(false);
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [outdated, setOutdated] = useState(false);
  if (!data.service) return null;
  const service = data.service;
  const review = data.reviews.data?.find((entry) => entry.sourceId === id);
  const mayReview = data.user?.role === 'ADMIN' || review?.ownerId === data.user?.id;
  function openReview() {
    data.change.reset();
    setOwner(review?.ownerId ?? data.user?.id ?? '');
    setDue(review?.dueAt?.slice(0, 10) ?? '');
    setOutdated(review?.outdated ?? false);
    setEditing(true);
  }
  function save(markReviewed: boolean) {
    if (data.change.isPending) return;
    data.change.mutate(async () => {
      await service.saveReview({
        sourceId: id,
        ownerId: owner,
        dueAt: due ? new Date(due + 'T23:59:59Z').toISOString() : null,
        outdated,
        markReviewed,
      });
      setEditing(false);
    });
  }
  const late = Boolean(review?.dueAt && Date.parse(review.dueAt) < Date.now());
  return (
    <section className="source-tools page-stack" aria-label="Review tracking">
      <div className="review-summary">
        <span className="review-flag">
          {data.reviews.isPending
            ? 'Loading review status…'
            : data.reviews.error
              ? 'Review tracking unavailable'
              : review?.outdated
                ? 'Flagged outdated'
                : late
                  ? 'Review overdue'
                  : review?.lastReviewedAt
                    ? 'Reviewed'
                    : 'Not reviewed'}
        </span>
        <span>
          {review
            ? 'Review owner: ' +
              (data.people.data?.find((person) => person.id === review.ownerId)?.name ??
                review.ownerId)
            : 'No review owner assigned'}
        </span>
        {review?.lastReviewedAt && (
          <span>
            Last review: {new Date(review.lastReviewedAt).toLocaleDateString()} by{' '}
            {review.reviewedBy}
          </span>
        )}
        {review?.dueAt && <span>Next review: {new Date(review.dueAt).toLocaleDateString()}</span>}
        {mayReview && (
          <Button
            variant="ghost"
            disabled={data.reviews.isPending || Boolean(data.reviews.error)}
            onClick={openReview}
          >
            Manage review
          </Button>
        )}
        <Link className="text-link" to="/reviews">
          Review queue
        </Link>
      </div>
      {data.change.isSuccess && <p role="status">Saved.</p>}
      {data.reviews.error && (
        <ServiceFailure
          error={data.reviews.error}
          onRetry={() => {
            void data.reviews.refetch();
          }}
        />
      )}
      {data.change.error && <ServiceFailure error={data.change.error} />}
      <Dialog
        open={editing}
        title="Source review"
        description="Set an owner and the next review date, or mark this source outdated."
        busy={data.change.isPending}
        onClose={() => {
          if (!data.change.isPending) setEditing(false);
        }}
      >
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            save(false);
          }}
        >
          <Select
            label="Review owner"
            value={owner}
            onChange={setOwner}
            disabled={data.user?.role !== 'ADMIN' || data.people.isPending}
            options={(data.people.data ?? []).map((person) => ({
              value: person.id,
              label: person.name,
            }))}
          />
          <label className="form-field">
            Next review date (optional)
            <input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
          <label className="setting-row">
            <span>Flag as outdated</span>
            <input
              type="checkbox"
              checked={outdated}
              onChange={(event) => setOutdated(event.target.checked)}
            />
          </label>
          {data.people.error && (
            <ServiceFailure
              error={data.people.error}
              onRetry={() => {
                void data.people.refetch();
              }}
            />
          )}
          {data.change.error && <ServiceFailure error={data.change.error} />}
          <div className="dialog-actions">
            <Button
              variant="secondary"
              disabled={data.change.isPending}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            <Button type="submit" busy={data.change.isPending} disabled={!owner}>
              Save tracking
            </Button>
            <Button disabled={!owner || data.change.isPending} onClick={() => save(true)}>
              Mark reviewed today
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
