import { useId, useState } from 'react';
import {
  ArrowRight20Regular,
  BookAdd20Regular,
  DocumentSearch20Regular,
  Search20Regular,
  Sparkle20Regular,
} from '../../components/ui/appIcons';

const stages = [
  {
    label: 'Add',
    title: 'Source upload',
    icon: BookAdd20Regular,
    text: 'Add a file and choose who can read it. KnowledgeBridge indexes its text for search.',
  },
  {
    label: 'Ask',
    title: 'Natural-language query',
    icon: Search20Regular,
    text: 'Search your permitted sources directly or ask an approved AI model for a written answer.',
  },
  {
    label: 'Answer',
    title: 'Cited answer',
    icon: Sparkle20Regular,
    text: 'The answer cites passages from your workspace. If it finds too little evidence, KnowledgeBridge says so.',
  },
  {
    label: 'Verify',
    title: 'Passage verification',
    icon: DocumentSearch20Regular,
    text: 'Open the citation to see the supporting words beside the answer, then follow the link to the full source.',
  },
] as const;

export function ProductWalkthrough() {
  const id = useId();
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<'search' | 'answer'>('answer');
  const stage = stages[step]!;
  const Icon = stage.icon;
  return (
    <section className="home-walkthrough" id="home-walkthrough" aria-label="Product walkthrough">
      <div className="walkthrough-header">
        <h2>Product walkthrough</h2>
        <span>Sample workspace</span>
      </div>
      <div className="walkthrough-stages" role="group" aria-label="Walkthrough steps">
        {stages.map(({ label, icon: StageIcon }, index) => (
          <button
            type="button"
            key={label}
            aria-pressed={step === index}
            aria-controls={id}
            onClick={() => setStep(index)}
          >
            <StageIcon aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div id={id} className="walkthrough-frame" aria-live="polite">
        <div key={step} className="walkthrough-scene">
          <div className="walkthrough-object">
            <Icon aria-hidden="true" />
            <span>{step === 2 && mode === 'search' ? 'Find a matching passage' : stage.title}</span>
          </div>
          {step === 0 && (
            <div className="walkthrough-sample">
              <strong>New hire guide</strong>
              <span>People team · Indexed</span>
            </div>
          )}
          {step === 1 && (
            <div className="walkthrough-sample">
              <strong>When should new hires set up two-factor authentication?</strong>
              <div className="walkthrough-modes" role="group" aria-label="Try a query mode">
                <button
                  type="button"
                  aria-pressed={mode === 'search'}
                  onClick={() => setMode('search')}
                >
                  Search results
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'answer'}
                  onClick={() => setMode('answer')}
                >
                  AI answer
                </button>
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="walkthrough-sample">
              <strong>
                {mode === 'answer'
                  ? 'Set up two-factor authentication on your first day.'
                  : 'New hire guide · First-day checklist'}
              </strong>
              <span>
                {mode === 'answer'
                  ? 'Source 1 · New hire guide'
                  : 'Matching passage · “Set up two-factor authentication on your first day.”'}
              </span>
              <button type="button" className="walkthrough-source" onClick={() => setStep(3)}>
                <DocumentSearch20Regular aria-hidden="true" /> Read the cited passage
              </button>
            </div>
          )}
          {step === 3 && (
            <div className="walkthrough-sample">
              <strong>New hire guide · First-day checklist</strong>
              <span>
                All new hires must <mark>set up two-factor authentication on their first day</mark>{' '}
                before accessing company tools.
              </span>
            </div>
          )}
        </div>
      </div>
      <footer className="walkthrough-footer">
        <p>
          {step === 2 && mode === 'search'
            ? 'Search shows the relevant words from the source so you can check the context yourself.'
            : stage.text}
        </p>
        <button
          type="button"
          className="walkthrough-next"
          onClick={() => setStep((step + 1) % stages.length)}
        >
          {step + 1 === stages.length ? 'Restart' : 'Next'}
          <ArrowRight20Regular aria-hidden="true" />
        </button>
      </footer>
    </section>
  );
}
