import {
  Emoji20Regular,
  DocumentBulletList20Regular,
  Flash20Regular,
  Briefcase20Regular,
  TextAlignLeft20Regular,
} from './appIcons';
import { toneOptions, toneSchema } from '../../domain/personalization';
import type { ResponseTone } from '../../domain/personalization';
import { Select } from './Select';

const icons = {
  balanced: TextAlignLeft20Regular,
  professional: Briefcase20Regular,
  detailed: DocumentBulletList20Regular,
  short: Flash20Regular,
  cheerful: Emoji20Regular,
};
export const responseToneChoices = toneOptions.map((option) => {
  const Icon = icons[option.value];
  return { ...option, icon: <Icon /> };
});
export function ToneSelect({
  label,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  value: ResponseTone;
  disabled?: boolean;
  onChange: (tone: ResponseTone) => void;
}) {
  return (
    <Select
      compact
      searchable={false}
      label={label}
      value={value}
      disabled={disabled}
      options={responseToneChoices}
      onChange={(value) => {
        const tone = toneSchema.safeParse(value);
        if (tone.success) onChange(tone.data);
      }}
    />
  );
}
