import { useState } from 'react';
import {
  ThumbLike20Regular,
  ThumbLike20Filled,
  ThumbDislike20Regular,
  ThumbDislike20Filled,
} from '../../components/ui/appIcons';
import { csrfToken } from '../../services/queryProgress';
import { Button } from '../../components/primitives';

/** Sends one piece of search feedback; failures are silent because feedback must never get in the way of reading. */
export async function sendSearchFeedback(
  question: string,
  kind: 'helpful' | 'not_helpful' | 'citation_open',
  documentId?: string,
) {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = csrfToken();
    if (token) headers['X-XSRF-TOKEN'] = token;
    await fetch('/api/query/feedback', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ question, kind, documentId }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // offline or demo build: nothing to record
  }
}

/** Helpful / not helpful on one answer. Administrators review the misses (Search quality) and add them to the test set. */
export function AnswerFeedback({ question }: { question: string }) {
  const [sent, setSent] = useState<'helpful' | 'not_helpful' | null>(null);
  const choose = (kind: 'helpful' | 'not_helpful') => {
    if (sent) return;
    setSent(kind);
    void sendSearchFeedback(question, kind);
  };
  return (
    <span className="answer-feedback" role="group" aria-label="Was this answer helpful?">
      {/* The app's Button gives the Fluent tooltip; after a choice the buttons stay as the record of it. */}
      <Button
        iconOnly
        variant="ghost"
        aria-pressed={sent === 'helpful'}
        disabled={sent !== null}
        title="Helpful"
        aria-label="Helpful"
        onClick={() => choose('helpful')}
      >
        {sent === 'helpful' ? (
          <ThumbLike20Filled aria-hidden="true" />
        ) : (
          <ThumbLike20Regular aria-hidden="true" />
        )}
      </Button>
      <Button
        iconOnly
        variant="ghost"
        aria-pressed={sent === 'not_helpful'}
        disabled={sent !== null}
        title="Not helpful"
        aria-label="Not helpful"
        onClick={() => choose('not_helpful')}
      >
        {sent === 'not_helpful' ? (
          <ThumbDislike20Filled aria-hidden="true" />
        ) : (
          <ThumbDislike20Regular aria-hidden="true" />
        )}
      </Button>
      {sent && (
        <span className="muted answer-feedback-thanks" role="status">
          Thanks
        </span>
      )}
    </span>
  );
}
