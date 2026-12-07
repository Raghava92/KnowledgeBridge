import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../../components/primitives';
import {
  Checkmark20Regular,
  Copy20Regular,
  PlugDisconnected20Regular,
} from '../../components/ui/appIcons';

/**
 * A calm notice for something that is not set up yet: an icon, a short title and one line on what to do. It uses the same
 * card surface as the rows, not a warning colour, because nothing is wrong.
 */
export function PluginNotice({
  title,
  children,
  icon,
}: {
  title: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="plugin-notice" role="note">
      <span className="plugin-row-icon" aria-hidden="true">
        {icon ?? <PlugDisconnected20Regular />}
      </span>
      <span className="plugin-row-text">
        <strong>{title}</strong>
        <small>{children}</small>
      </span>
    </div>
  );
}

/** One titled card for a group of settings, with an optional action (Add, Download) at the right of its heading. */
export function PluginSection({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="plugin-section" aria-labelledby={id}>
      <header className="plugin-section-header">
        <div className="plugin-section-title">
          <h2 id={id}>{title}</h2>
          {description && <p className="muted">{description}</p>}
        </div>
        {action && <div className="plugin-section-action">{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** The rows of a settings card. */
export function PluginRows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className="plugin-rows" aria-label={label}>
      {children}
    </ul>
  );
}

/**
 * One setting or saved thing: an icon, a short name with one line of help, then its status and controls on the right.
 * Anything that opens under the row (a form, test results) goes in `below`.
 */
export function PluginRow({
  icon,
  title,
  hint,
  status,
  children,
  below,
}: {
  icon: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <li className="plugin-row">
      <span className="plugin-row-icon" aria-hidden="true">
        {icon}
      </span>
      <div className="plugin-row-text">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </div>
      {(status || children) && (
        <div className="plugin-row-control">
          {status}
          {children}
        </div>
      )}
      {below && <div className="plugin-row-below">{below}</div>}
    </li>
  );
}

/** Tones of a state chip: green on or working, neutral, amber limited, red broken. */
export type ChipTone = 'good' | 'neutral' | 'warn' | 'bad';

/** A one-word state, such as On, Off, Linked or Failed. */
export function StateChip({
  tone,
  children,
  title,
}: {
  tone: ChipTone;
  children: ReactNode;
  title?: string | undefined;
}) {
  return (
    <span className="state-chip" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

/** A Copy button that says Copied for a moment once the text is on the clipboard. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };
  return (
    <Button variant="ghost" aria-label={label} onClick={copy}>
      {copied ? <Checkmark20Regular aria-hidden="true" /> : <Copy20Regular aria-hidden="true" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

/** A value to copy, such as an address, shown as code with a Copy button beside it. */
export function CopyValue({ value, label }: { value: string; label: string }) {
  return (
    <span className="copy-value">
      <code>{value}</code>
      <CopyButton text={value} label={'Copy ' + label} />
    </span>
  );
}

/** A code sample with its file or language name and a Copy button. */
export function CodeSample({ label, code }: { label: string; code: string }) {
  return (
    <div className="dev-code">
      <div className="dev-code-head">
        <span>{label}</span>
        <CopyButton text={code} label={'Copy ' + label} />
      </div>
      <pre tabIndex={0} aria-label={label}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
