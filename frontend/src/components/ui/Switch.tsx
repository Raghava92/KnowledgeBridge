import { Button } from './Button';

/** The thumb slides with a CSS transform transition, so the movement runs on the compositor. */
export function RollingThumb({ checked }: { checked: boolean }) {
  return <span className="motion-switch-thumb" data-checked={checked || undefined} />;
}

export function Switch({
  label,
  checked,
  disabled = false,
  onChange,
  onHint = 'Disable',
  offHint = 'Enable',
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  onHint?: string;
  offHint?: string;
}) {
  return (
    <Button
      className="switch-control"
      variant="ghost"
      title={checked ? onHint : offHint}
      aria-label={label}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden="true">
        <RollingThumb checked={checked} />
      </span>
    </Button>
  );
}
