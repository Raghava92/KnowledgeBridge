import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BrainCircuit20Regular,
  CheckmarkCircle16Regular,
  ChevronRight16Regular,
} from '../../components/ui/appIcons';
import { AppDrawer } from '../../components/primitives';

export function ThinkingTrace({
  steps,
  live = false,
}: {
  steps: readonly string[];
  live?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  const label = live
    ? 'Thinking · step ' + steps.length
    : 'Thought through ' + steps.length + ' step' + (steps.length === 1 ? '' : 's');
  return (
    <>
      <button
        type="button"
        className="thinking-trace"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <BrainCircuit20Regular aria-hidden="true" />
        <span className="thinking-trace-label">{label}</span>
        <span className="thinking-trace-last">{steps[steps.length - 1]}</span>
        <ChevronRight16Regular aria-hidden="true" />
      </button>
      {createPortal(
        <AppDrawer
          open={open}
          className="thinking-panel"
          title="Thinking steps"
          side="right"
          closeLabel="Close thinking"
          lightDismiss
          focusHeading
          onClose={() => setOpen(false)}
        >
          <ol className="thinking-steps">
            {steps.map((step, index) => (
              <li key={index}>
                <span className="thinking-step-mark" aria-hidden="true">
                  {live && index === steps.length - 1 ? (
                    <span className="thinking-step-dot" />
                  ) : index === steps.length - 1 ? (
                    <CheckmarkCircle16Regular />
                  ) : (
                    <span className="thinking-step-ring" />
                  )}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </AppDrawer>,
        document.body,
      )}
    </>
  );
}
