import { useMemo, useState } from 'react';
import { ArrowUpRight16Regular } from '../../components/ui/appIcons';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '../../components/primitives';
import { AppDrawer } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { findQuoteRanges } from '../../domain/cited';
import { useKnowledgeItem } from '../knowledge/queries';

export type CitationQuote = { snippet: string; locator?: string };

export function CitationPane({
  sourceId,
  title,
  quotes,
  onClose,
}: {
  sourceId: string;
  title: string;
  quotes: CitationQuote[];
  onClose: () => void;
}) {
  const location = useLocation();
  const source = useKnowledgeItem(sourceId, true);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const quote = quotes[quoteIndex];
  const item =
    source.isSuccess &&
    !source.isFetching &&
    !source.data.hidden &&
    source.data.status === 'completed'
      ? source.data
      : undefined;
  const range = useMemo(
    () => (item && quote ? findQuoteRanges(item.content, [quote.snippet], true)[0] : undefined),
    [item, quote],
  );

  return (
    <AppDrawer
      open
      title="Source"
      description={title}
      className="thinking-panel source-drawer"
      side="right"
      lightDismiss
      focusHeading
      onClose={onClose}
    >
      <div className="source-drawer-body">
        {source.isPending || source.isFetching ? (
          <LoadingState label="Checking source access…" />
        ) : source.error ? (
          <ServiceFailure
            error={source.error}
            onRetry={() => {
              void source.refetch();
            }}
          />
        ) : !item ? (
          <p role="status">The source is unavailable for passage preview.</p>
        ) : (
          <>
            {quotes.length > 1 && (
              <>
                <h3 className="citation-quote-label">Cited passages</h3>
                <div className="citation-quote-picker" role="group" aria-label="Cited passages">
                  {quotes.map((_, index) => (
                    <Button
                      key={index}
                      variant="ghost"
                      aria-pressed={quoteIndex === index}
                      onClick={() => setQuoteIndex(index)}
                    >
                      {index + 1}
                    </Button>
                  ))}
                </div>
              </>
            )}
            {quote?.locator && <p className="source-meta">{quote.locator}</p>}
            {range ? (
              <div className="citation-passage" tabIndex={0} aria-label="Source excerpt">
                {item.content.slice(Math.max(0, range.start - 180), range.start)}
                <mark>{item.content.slice(range.start, range.end)}</mark>
                {item.content.slice(range.end, range.end + 180)}
              </div>
            ) : (
              <p role="status">
                This quote could not be matched exactly in the available text. Open the source to
                check the context.
              </p>
            )}
          </>
        )}
      </div>
      {item && (
        <Link
          className="text-link citation-source-link"
          to={'/sources/' + encodeURIComponent(sourceId)}
          state={{
            returnTo: location.pathname + location.search,
            cited: quote ? [quote.snippet] : [],
          }}
        >
          Open full source <ArrowUpRight16Regular aria-hidden="true" />
        </Link>
      )}
    </AppDrawer>
  );
}
