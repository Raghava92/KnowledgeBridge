/**
 * Fluent 2 progress bar: a thin rounded track with an accent fill. With {@code value} it is determinate (0 to max);
 * without, it shows the moving indeterminate segment, which stops when the person prefers reduced motion.
 */
export function ProgressBar({
  label,
  value,
  max = 100,
  tone = 'brand',
}: {
  label: string;
  value?: number | undefined;
  max?: number;
  tone?: 'brand' | 'error';
}) {
  const known = value !== undefined && max > 0;
  const percent = known ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      className="fluent-progress"
      data-indeterminate={!known || undefined}
      data-tone={tone}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(percent) : undefined}
    >
      <span className="fluent-progress-fill" style={known ? { width: percent + '%' } : undefined} />
    </div>
  );
}
