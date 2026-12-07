import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import { excerptParts } from '../../services/librarySearchService';
import type { LibraryPage } from '../../services/librarySearchService';
import { useServices } from '../../services/ServicesProvider';

const PAGE = 10;

/**
 * Matches inside the documents' text for the words typed in Find knowledge, ranked and paged by the server, each with a
 * short excerpt whose matched words are highlighted. Shown from three characters on, asked once typing pauses; the list
 * above still filters by title and details in the browser.
 */
export function TextMatches({ term }: { term: string }) {
  const { librarySearch } = useServices();
  const words = useDebouncedValue(term.trim());
  const [page, setPage] = useState(0);
  const [forWords, setForWords] = useState(words);
  if (forWords !== words) {
    setForWords(words);
    setPage(0);
  }
  const result = useQuery<LibraryPage, ServiceError>({
    queryKey: ['library-search', words, page],
    enabled: Boolean(librarySearch) && words.length >= 3,
    queryFn: ({ signal }) => librarySearch!.search(words, page, PAGE, signal),
    placeholderData: keepPreviousData,
  });
  if (!librarySearch || words.length < 3) return null;
  const data = result.data;
  const pages = data ? Math.ceil(data.total / PAGE) : 0;
  return (
    <section className="text-matches" aria-labelledby="text-matches-heading">
      <h3 id="text-matches-heading">
        Inside documents{data ? `: ${data.total} ${data.total === 1 ? 'match' : 'matches'}` : ''}
      </h3>
      {result.error && <ServiceFailure error={result.error} />}
      <ol className="text-matches-list">
        {data?.items.map((hit) => (
          <li key={hit.id}>
            <Link className="text-link" to={`/sources/${encodeURIComponent(hit.id)}`}>
              {hit.title}
            </Link>
            {hit.excerpt && (
              <p className="source-meta">
                {excerptParts(hit.excerpt).map((part, index) =>
                  part.match ? (
                    <mark key={index}>{part.text}</mark>
                  ) : (
                    <span key={index}>{part.text}</span>
                  ),
                )}
              </p>
            )}
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <div className="page-actions">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="muted" role="status">
            Page {page + 1} of {pages}
          </span>
          <Button
            variant="secondary"
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
