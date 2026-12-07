import type { ReactElement } from 'react';
import { matchesSearch } from '../../domain/search';
import { RollingThumb } from '../../components/ui/Switch';
import {
  BrainCircuit20Regular,
  Braces20Regular,
  DocumentSearch20Regular,
} from '../../components/ui/appIcons';

/** The search options a chat can switch on for its questions. */
export interface SearchOptionValues {
  deep: boolean;
  regex: boolean;
  ocr: boolean;
}
type Key = keyof SearchOptionValues;

const options: ReadonlyArray<{
  key: Key;
  label: string;
  hint: string;
  icon: ReactElement;
  aiOnly?: boolean;
}> = [
  {
    key: 'deep',
    label: 'Deep thinking',
    hint: 'Plans and checks each claim. Slower; uses more tokens.',
    icon: <BrainCircuit20Regular aria-hidden="true" />,
    aiOnly: true,
  },
  {
    key: 'regex',
    label: 'Regex',
    hint: 'Matches patterns such as INV-\\d{6}.',
    icon: <Braces20Regular aria-hidden="true" />,
  },
  {
    key: 'ocr',
    label: 'OCR',
    hint: 'Searches text in scans and images.',
    icon: <DocumentSearch20Regular aria-hidden="true" />,
  },
];

export function SearchOptionRows({
  value,
  onChange,
  aiMode,
  filter = '',
}: {
  value: SearchOptionValues;
  onChange: (value: SearchOptionValues) => void;
  aiMode: boolean;
  filter?: string;
}) {
  return options
    .filter((option) => matchesSearch(option.label + ' ' + option.hint, filter.trim()))
    .map((option) => {
      const unavailable = Boolean(option.aiOnly && !aiMode);
      const checked = value[option.key] && !unavailable;
      return (
        <button
          key={option.key}
          type="button"
          role="menuitemcheckbox"
          aria-checked={checked}
          disabled={unavailable}
          title={unavailable ? 'Only for AI answers' : undefined}
          onClick={() => onChange({ ...value, [option.key]: !value[option.key] })}
        >
          <span className="search-options-icon">{option.icon}</span>
          <span className="search-options-text">
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </span>
          <span className="search-options-switch" aria-hidden="true">
            <RollingThumb checked={checked} />
          </span>
        </button>
      );
    });
}
