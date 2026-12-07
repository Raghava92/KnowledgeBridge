import { useId } from 'react';
import { Info20Regular } from './appIcons';

/**
 * A small "i" beside a setting's short name. Pointing at it or focusing it shows one or two plain sentences about what the
 * setting does; screen readers read the same text as the button's description.
 */
export function InfoTip({ text, label = 'More information' }: { text: string; label?: string }) {
  const id = useId();
  return (
    <span className="info-tip">
      <button type="button" className="info-tip-button" aria-label={label} aria-describedby={id}>
        <Info20Regular aria-hidden="true" />
      </button>
      <span role="tooltip" id={id} className="info-tip-text">
        {text}
      </span>
    </span>
  );
}
