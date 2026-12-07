import { useEffect, useRef } from 'react';
import { findQuoteRanges, splitByRanges } from '../../domain/cited';

/** The document's text with the passages the answer quoted highlighted; renders nothing when none can be found. */
export function CitedText({ text, quotes }: { text: string; quotes: string[] }) {
  const first = useRef<HTMLElement | null>(null);
  const ranges = findQuoteRanges(text, quotes);
  const signature = quotes.join('|');
  useEffect(() => {
    first.current?.scrollIntoView?.({ block: 'nearest' });
  }, [text, signature]);
  if (!ranges.length) return null;
  const pieces = splitByRanges(text, ranges);
  let marked = false;
  return (
    <section className="cited-text" aria-label="Where the answer came from">
      <h2>Where the answer came from</h2>
      <p className="muted">The highlighted text is what the answer was based on.</p>
      <div className="cited-text-body" tabIndex={0}>
        {pieces.map((piece, index) => {
          if (!piece.mark) return <span key={index}>{piece.text}</span>;
          const ref = marked
            ? undefined
            : (node: HTMLElement | null) => {
                first.current = node;
              };
          marked = true;
          return (
            <mark key={index} ref={ref}>
              {piece.text}
            </mark>
          );
        })}
      </div>
    </section>
  );
}
