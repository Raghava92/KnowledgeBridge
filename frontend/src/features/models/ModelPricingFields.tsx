import { Select } from '../../components/ui/Select';
import type { ModelPricing } from '../../domain/modelPricing';

export type PricingDraft = {
  mode: 'unknown' | 'free' | 'manual';
  currency: string;
  input: string;
  output: string;
  cached: string;
  source: string;
  effective: string;
};
export function pricingDraft(pricing?: ModelPricing): PricingDraft {
  return {
    mode: pricing?.mode ?? 'unknown',
    currency: pricing?.mode === 'manual' ? pricing.currency : 'USD',
    input: pricing?.mode === 'manual' ? String(pricing.inputPerMillion) : '',
    output: pricing?.mode === 'manual' ? String(pricing.outputPerMillion) : '',
    cached:
      pricing?.mode === 'manual' && pricing.cachedInputPerMillion !== undefined
        ? String(pricing.cachedInputPerMillion)
        : '',
    source: pricing?.mode !== 'unknown' ? (pricing?.source ?? '') : '',
    effective:
      pricing?.mode !== 'unknown' && pricing?.effectiveAt
        ? new Date(pricing.effectiveAt).toISOString().slice(0, 19)
        : '',
  };
}
export function pricingInput(draft: PricingDraft): unknown {
  if (draft.mode === 'unknown') return { mode: 'unknown' };
  if (draft.mode === 'free')
    return {
      mode: 'free',
      ...(draft.source.trim() ? { source: draft.source.trim() } : {}),
      ...(draft.effective ? { effectiveAt: draft.effective + 'Z' } : {}),
    };
  return {
    mode: 'manual',
    currency: draft.currency.trim().toUpperCase(),
    inputPerMillion: draft.input.trim() ? Number(draft.input) : NaN,
    outputPerMillion: draft.output.trim() ? Number(draft.output) : NaN,
    ...(draft.cached.trim() ? { cachedInputPerMillion: Number(draft.cached) } : {}),
    ...(draft.source.trim() ? { source: draft.source.trim() } : {}),
    ...(draft.effective ? { effectiveAt: draft.effective + 'Z' } : {}),
  };
}
export function ModelPricingFields({
  value,
  onChange,
  disabled,
}: {
  value: PricingDraft;
  onChange: (value: PricingDraft) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="form-fields model-pricing-fields" disabled={disabled}>
      <legend>Inference pricing</legend>
      <div className="control-row">
        <span>Pricing method</span>
        <Select
          compact
          label="Pricing method"
          value={value.mode}
          options={[
            { value: 'unknown', label: 'Not configured' },
            { value: 'free', label: 'Free API (confirmed)' },
            { value: 'manual', label: 'Confirmed provider rates' },
          ]}
          onChange={(mode) => {
            if (mode === 'unknown' || mode === 'free' || mode === 'manual')
              onChange({ ...value, mode });
          }}
        />
      </div>
      {value.mode === 'manual' && (
        <div className="model-field-grid">
          <label className="form-field">
            Currency
            <input
              required
              maxLength={3}
              value={value.currency}
              onChange={(event) =>
                onChange({ ...value, currency: event.target.value.toUpperCase() })
              }
            />
          </label>
          <label className="form-field">
            Input cost per 1M tokens
            <input
              required
              type="number"
              min={0}
              step="any"
              value={value.input}
              onChange={(event) => onChange({ ...value, input: event.target.value })}
            />
          </label>
          <label className="form-field">
            Output cost per 1M tokens
            <input
              required
              type="number"
              min={0}
              step="any"
              value={value.output}
              onChange={(event) => onChange({ ...value, output: event.target.value })}
            />
          </label>
          <label className="form-field">
            Cached input per 1M (optional)
            <input
              type="number"
              min={0}
              step="any"
              value={value.cached}
              onChange={(event) => onChange({ ...value, cached: event.target.value })}
            />
          </label>
        </div>
      )}
      {value.mode !== 'unknown' && (
        <div className="model-field-grid">
          <label className="form-field">
            Pricing page (optional)
            <input
              type="url"
              value={value.source}
              placeholder="https://provider.example/pricing"
              onChange={(event) => onChange({ ...value, source: event.target.value })}
            />
          </label>
          <label className="form-field">
            Rates effective from (optional, UTC)
            <input
              type="datetime-local"
              step={1}
              value={value.effective}
              onChange={(event) => onChange({ ...value, effective: event.target.value })}
            />
          </label>
        </div>
      )}
      <p className="muted setting-help">
        Prices per million tokens. Left as Not configured, OpenRouter models take OpenRouter’s
        published price and local models are free, automatically.
      </p>
    </fieldset>
  );
}
