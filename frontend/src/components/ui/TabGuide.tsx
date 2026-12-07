import { useId, useState } from 'react';
import type { ReactNode } from 'react';

/** One step of an interactive demo: what to do next, and the sample screen with the one control that moves it on. */
export type GuideStep = { hint: string; screen: (next: () => void) => ReactNode };
/** A tab's explanation: one summary sentence, optional key facts, and a demo that ends with the `done` line. */
export type Guide = {
  title: string;
  summary: string;
  points?: string[];
  steps: GuideStep[];
  done: string;
};

/** The highlighted control of a demo step: the only thing that advances it. */
export function DemoTarget({
  children,
  onClick,
  danger = false,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={'demo-target' + (danger ? ' demo-target-danger' : '')}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A sample list row: title, detail line, a status pill and an optional action. */
export function DemoRow({
  title,
  meta,
  status,
  action,
}: {
  title: string;
  meta: string;
  status: string;
  action?: ReactNode;
}) {
  const tone = status.toLowerCase().replace(/\s+/g, '-');
  return (
    <li className="demo-row">
      <span className="demo-row-main">
        <strong>{title}</strong>
        <small>{meta}</small>
      </span>
      <span className="demo-status" data-status={tone}>
        {status}
      </span>
      {action ?? <span className="demo-spacer" />}
    </li>
  );
}

/** "What's this?" beside a tab: a short explanation, the key facts, and an interactive demo with sample data. */
export function TabGuide({ guide }: { guide: Guide | undefined }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const id = useId();
  if (!guide) return null;
  const last = guide.steps.length - 1;
  const current = step === null ? null : guide.steps[step]!;
  return (
    <div className="tab-guide">
      <button
        type="button"
        className="tab-guide-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((value) => !value);
          setStep(null);
        }}
      >
        <span aria-hidden="true">?</span>What&apos;s this?
      </button>
      {open && (
        <section id={id} className="tab-guide-panel" aria-label={'About ' + guide.title}>
          <p>{guide.summary}</p>
          {guide.points && guide.points.length > 0 && (
            <ul className="tab-guide-points">
              {guide.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
          {current === null ? (
            <div>
              <button
                type="button"
                className="button button-secondary tab-guide-start"
                onClick={() => setStep(0)}
              >
                Try the demo
              </button>
            </div>
          ) : (
            <div className="demo" aria-live="polite">
              <div className="demo-head">
                <span className="demo-step">
                  Step {Math.min(step! + 1, last + 1)} of {last + 1}
                </span>
                <span className="demo-badge">Sample data</span>
              </div>
              <p className="demo-hint">{step === last ? guide.done : current.hint}</p>
              <div className="demo-screen">
                {current.screen(() => setStep((value) => Math.min(last, (value ?? 0) + 1)))}
              </div>
              <div className="demo-foot">
                <button type="button" className="demo-link" onClick={() => setStep(0)}>
                  Restart
                </button>
                <button type="button" className="demo-link" onClick={() => setStep(null)}>
                  End demo
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
