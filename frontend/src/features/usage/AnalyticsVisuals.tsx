import { Button } from '../../components/primitives';

/** The token split bar and the simple pager used by Reports. */
export function SplitBar({
  title,
  parts,
}: {
  title: string;
  parts: Array<{ label: string; value: number; color: string; text?: string }>;
}) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <figure className="analytics-graphic">
      <figcaption>{title}</figcaption>
      <div
        className="analytics-split"
        role="img"
        aria-label={parts
          .map((part) => `${part.label}: ${part.text ?? part.value.toLocaleString()}`)
          .join(', ')}
      >
        {parts.map((part) => (
          <span
            key={part.label}
            style={{
              width: total ? (part.value / total) * 100 + '%' : '0%',
              background: part.color,
            }}
          />
        ))}
      </div>
      <div className="analytics-legend">
        {parts.map((part) => (
          <span key={part.label}>
            <i style={{ background: part.color }} aria-hidden="true" />
            {part.label} <strong>{part.text ?? part.value.toLocaleString()}</strong>
          </span>
        ))}
      </div>
    </figure>
  );
}
export function Pages({
  page,
  total,
  size = 10,
  onChange,
}: {
  page: number;
  total: number;
  size?: number;
  onChange: (value: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages - 1);
  return total > size ? (
    <nav className="analytics-pagination" aria-label="Record pages">
      <span>
        {current * size + 1}–{Math.min((current + 1) * size, total)} of {total}
      </span>
      <Button variant="ghost" disabled={current === 0} onClick={() => onChange(current - 1)}>
        Previous
      </Button>
      <Button variant="ghost" disabled={current >= pages - 1} onClick={() => onChange(current + 1)}>
        Next
      </Button>
    </nav>
  ) : null;
}
function pageOffset(total: number, page: number, size = 10) {
  return Math.min(page, Math.max(0, Math.ceil(total / size) - 1)) * size;
}
export function pageSlice<T>(rows: T[], page: number, size = 10) {
  const start = pageOffset(rows.length, page, size);
  return rows.slice(start, start + size);
}
