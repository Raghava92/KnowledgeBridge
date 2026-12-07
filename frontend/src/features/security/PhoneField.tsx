import { useMemo, useState } from 'react';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/primitives';
import { countries, defaultCountry, splitInternational, toInternational } from './countries';

/**
 * Two separate fields and the send button: Country code (a searchable list shown as "GB +44" once chosen) and Phone
 * number. Pasting a full international number into Phone number picks the country by itself. The server still receives
 * the international form (+ then digits) it already validates.
 */
export function PhoneField({
  disabled,
  submitLabel,
  onSubmit,
}: {
  disabled: boolean;
  submitLabel: string;
  onSubmit: (international: string) => void;
}) {
  const [iso, setIso] = useState(defaultCountry);
  const [national, setNational] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const options = useMemo(
    () =>
      countries.map((country) => ({
        value: country.iso,
        label: `${country.name} (+${country.dial})`,
        short: `${country.iso} +${country.dial}`,
      })),
    [],
  );
  return (
    <form
      className="phone-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!national.trim()) {
          setProblem('Enter a phone number.');
          return;
        }
        const value = toInternational(iso, national);
        if (!value) {
          setProblem('Enter the phone number without the country code, using digits only.');
          return;
        }
        setProblem(null);
        setNational('');
        onSubmit(value);
      }}
    >
      <div className="phone-fields">
        <div className="form-field phone-country">
          <span aria-hidden="true">Country code</span>
          <Select
            id="security-phone-country"
            label="Country code"
            value={iso}
            disabled={disabled}
            onChange={setIso}
            options={options}
          />
        </div>
        <label className="form-field phone-number">
          Phone number
          <input
            id="security-phone"
            name="contact"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            maxLength={20}
            required
            disabled={disabled}
            value={national}
            placeholder="555 123 4567"
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? 'security-phone-problem' : undefined}
            onChange={(event) => {
              const split = splitInternational(event.target.value);
              if (split) {
                setIso(split.iso);
                setNational(split.national);
              } else setNational(event.target.value.replace(/[^\d\s()-]/g, ''));
              setProblem(null);
            }}
          />
        </label>
      </div>
      <Button type="submit" variant="secondary" disabled={disabled}>
        {submitLabel}
      </Button>
      {problem && (
        <p id="security-phone-problem" role="alert" className="field-error">
          {problem}
        </p>
      )}
    </form>
  );
}
