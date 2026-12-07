import type { ReactNode } from 'react';

/** One line of the security page: icon, a short title with one line of help, a status chip and the actions. */
export function SecurityRow({
  icon,
  title,
  hint,
  status,
  children,
}: {
  icon: ReactNode;
  title: string;
  hint?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="sec-row">
      <span className="sec-icon" aria-hidden="true">
        {icon}
      </span>
      <div className="sec-text">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </div>
      <div className="sec-control">
        {status}
        {children}
      </div>
    </div>
  );
}

export function Chip({ tone, children }: { tone: 'ok' | 'todo' | 'muted'; children: ReactNode }) {
  return (
    <span className="sec-chip" data-tone={tone}>
      {children}
    </span>
  );
}
