import { ChevronLeft20Regular, ChevronRight20Regular } from './appIcons';
import { Button } from './Button';
import { Select } from './Select';

export const pageSizes = [10, 25, 50, 100];

/**
 * Where you are and the newer/older arrows first, then rows per page. Ten rows load by default so a long list never floods
 * the page.
 */
export function Pager({
  total,
  page,
  size,
  onPage,
  onSize,
  newer,
  older,
}: {
  total: number;
  page: number;
  size: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
  newer: string;
  older: string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages - 1);
  const shown = Math.min(size, Math.max(0, total - current * size));
  return (
    <div className="pager">
      <span className="pager-count muted" role="status">
        {total === 0 ? 'None' : `${current * size + 1}–${current * size + shown} of ${total}`}
      </span>
      <Button
        iconOnly
        variant="ghost"
        title={newer}
        aria-label={newer}
        disabled={current === 0}
        onClick={() => onPage(current - 1)}
      >
        <ChevronLeft20Regular aria-hidden="true" />
      </Button>
      <Button
        iconOnly
        variant="ghost"
        title={older}
        aria-label={older}
        disabled={current >= pages - 1}
        onClick={() => onPage(current + 1)}
      >
        <ChevronRight20Regular aria-hidden="true" />
      </Button>
      {/* A size outside the standard choices is still listed, so the menu never falls back to "Choose an option". */}
      <Select
        compact
        label="Rows per page"
        value={String(size)}
        options={(pageSizes.includes(size)
          ? pageSizes
          : [...pageSizes, size].sort((a, b) => a - b)
        ).map((value) => ({ value: String(value), label: value + ' per page' }))}
        onChange={(value) => {
          onSize(Number(value));
          onPage(0);
        }}
      />
    </div>
  );
}
