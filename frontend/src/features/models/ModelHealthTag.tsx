import type { ModelHealthRow } from '../../services/modelAdminService';

/**
 * A warning tag for a model whose provider has been failing: "Skipped until 14:05" while answers go to the next model
 * (automatic fallback), or the count of recent failures. Nothing for a healthy model.
 */
export function ModelHealthTag({ row }: { row: ModelHealthRow | undefined }) {
  if (!row) return null;
  const { consecutiveFailures, skippedUntil, lastError } = row.health;
  const reason = lastError ? 'Last error: ' + lastError : undefined;
  if (skippedUntil) {
    const until = new Date(skippedUntil).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
    return (
      <li className="mdl-tag-warn" title={reason}>
        Failing: answers use the next model until {until}
      </li>
    );
  }
  if (consecutiveFailures > 0)
    return (
      <li className="mdl-tag-warn" title={reason}>
        {consecutiveFailures} recent {consecutiveFailures === 1 ? 'failure' : 'failures'}
      </li>
    );
  return null;
}
