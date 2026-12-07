import { useEffect, useId, useState } from 'react';

export function NumberField({
  label,
  value,
  unit,
  validate,
  onApply,
  min,
  max,
  step = 'any',
}: {
  label: string;
  value: number;
  unit: string;
  validate: (value: number) => boolean;
  onApply: (value: number) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState(false);
  useEffect(() => {
    setDraft(String(value));
    setError(false);
  }, [value]);
  function apply() {
    const next = Number(draft);
    if (!draft.trim() || !Number.isFinite(next) || !validate(next)) {
      setError(true);
      return;
    }
    setError(false);
    if (next !== value) onApply(next);
  }
  return (
    <div className="numeric-setting">
      <label className="setting-row" htmlFor={id}>
        <span>{label}</span>
        <span className="number-field">
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            value={draft}
            aria-invalid={error}
            aria-describedby={error ? id + '-error' : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(false);
            }}
            onBlur={apply}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                apply();
              }
            }}
          />
          <span aria-hidden="true">{unit}</span>
        </span>
      </label>
      {error && (
        <p id={id + '-error'} role="alert" className="field-error">
          {min !== undefined && max !== undefined
            ? `Enter a value from ${min} to ${max}${step === 1 ? ' using whole numbers' : ''}.`
            : 'Enter a valid positive size.'}
        </p>
      )}
    </div>
  );
}
