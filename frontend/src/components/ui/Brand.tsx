/**
 * The KnowledgeBridge mark (drawn on a 40 × 40 grid, shown cropped to the layers): four layers of knowledge rising together into one span. Every layer is drawn in the
 * text colour, the upper ones more transparent, so the mark adapts to light, dark and both blur themes on its own.
 */
const LAYERS = [
  'M2.5 19H7C11.5 19 13.5 10 20 10S28.5 19 33 19H37.5',
  'M2.5 23.2H7C11.5 23.2 13.5 14.2 20 14.2S28.5 23.2 33 23.2H37.5',
  'M2.5 27.4H7C11.5 27.4 13.5 18.4 20 18.4S28.5 27.4 33 27.4H37.5',
  'M2.5 31.6H7C11.5 31.6 13.5 22.6 20 22.6S28.5 31.6 33 31.6H37.5',
];

/** The KnowledgeBridge mark and two-line wordmark used in the sidebar, on the sign-in page, on Home and on Ask. */
export function Brand({ className = '' }: { className?: string }) {
  return (
    <span className={`brand ${className}`}>
      <svg
        className="brand-mark"
        width="48"
        height="34"
        viewBox="1 7.5 38 26.8"
        fill="none"
        strokeWidth="2.4"
        strokeLinecap="round"
        aria-hidden="true"
        focusable="false"
      >
        {LAYERS.map((d, index) => (
          <path key={d} className={`brand-layer-${index + 1}`} d={d} />
        ))}
      </svg>
      <span className="brand-wordmark" aria-hidden="true">
        <span>Knowledge</span>
        <span>Bridge</span>
      </span>
      <span className="sr-only">KnowledgeBridge</span>
    </span>
  );
}
