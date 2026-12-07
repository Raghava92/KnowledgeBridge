import { Fragment, useId, useRef, useState } from 'react';
import {
  Edit20Regular,
  ArrowReset20Regular,
  ChevronDown16Regular,
  TextFont20Regular,
  AlignSpaceEvenlyVertical20Regular,
  TextDensity20Regular,
  TextAlignLeft20Regular,
} from '../ui/appIcons';
import { useTheme } from '../../app/ThemeProvider';
import {
  BLUR_STRENGTH_MAX,
  BLUR_STRENGTH_MIN,
  DEFAULT_BLUR_STRENGTH,
  isThemePreference,
  themeOptions,
} from '../../domain/themes';
import {
  appearanceSchema,
  defaultAppearance,
  fontOptions,
  fontTypeOptions,
  spacingSizes,
} from '../../domain/appearance';
import type { AppearanceSection } from '../../domain/appearance';
import { Button } from '../primitives';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { NumberField } from '../ui/NumberField';

type RangeProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
  onChange: (value: number) => void;
  describedBy?: string;
};

function RangeSetting({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  defaultValue,
  onChange,
  describedBy,
}: RangeProps) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const stepper = useRef<HTMLDivElement>(null);
  const adjust = (amount: number) => {
    const next = Math.min(max, Math.max(min, Math.round((value + amount) * 1000) / 1000));
    onChange(next);
    // At a limit its button is disabled; move focus to the other button so focus never drops out of the control
    // (which would also close a panel such as the /iconsize slash command).
    if (next <= min || next >= max)
      stepper.current
        ?.querySelector<HTMLButtonElement>(
          next >= max ? 'button:first-of-type' : 'button:last-of-type',
        )
        ?.focus();
  };
  return (
    <div className="setting-row range-setting" data-setting={label}>
      <span id={id}>{label}</span>
      <div className="range-controls">
        <details
          className="range-disclosure"
          name="appearance-ranges"
          onToggle={(event) => setExpanded(event.currentTarget.open)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.preventDefault();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            } else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault();
              onChange(event.key === 'Home' ? min : max);
            }
          }}
        >
          <summary
            className="select-trigger"
            role="button"
            aria-expanded={expanded}
            // The visible value is part of the name (WCAG 2.5.3), so speech users can say what they see.
            aria-label={'Adjust ' + label + ', ' + value + unit}
          >
            {value}
            {unit}
            <ChevronDown16Regular aria-hidden="true" />
          </summary>
          <div
            ref={stepper}
            className="range-stepper"
            role="group"
            aria-labelledby={id}
            aria-describedby={describedBy}
          >
            <button
              type="button"
              aria-label={'Decrease ' + label.toLowerCase()}
              disabled={value <= min}
              onClick={() => adjust(-step)}
            >
              −
            </button>
            <output aria-live="polite">
              {value}
              {unit}
            </output>
            <button
              type="button"
              aria-label={'Increase ' + label.toLowerCase()}
              disabled={value >= max}
              onClick={() => adjust(step)}
            >
              +
            </button>
          </div>
        </details>
        <Button
          iconOnly
          variant="ghost"
          title={'Reset ' + label.toLowerCase()}
          onClick={() => onChange(defaultValue)}
        >
          <ArrowReset20Regular aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function IconSizeSetting() {
  const { appearance, updateAppearance } = useTheme();
  return (
    <RangeSetting
      label="Icon size"
      value={appearance.iconSize}
      unit=" px"
      min={16}
      max={28}
      defaultValue={defaultAppearance.iconSize}
      onChange={(value) => updateAppearance('iconSize', value)}
    />
  );
}
export function SpacingSetting() {
  const { appearance, setSpacing } = useTheme();
  const [editing, setEditing] = useState(false);
  const options = [
    { value: 'spacious', label: 'Spacious', icon: <AlignSpaceEvenlyVertical20Regular /> },
    { value: 'normal', label: 'Normal', icon: <TextAlignLeft20Regular /> },
    { value: 'concise', label: 'Concise', icon: <TextDensity20Regular /> },
    ...(appearance.spacing === 'custom'
      ? [
          {
            value: 'custom',
            label: 'Custom · ' + appearance.spacingPx + ' px',
            icon: <Edit20Regular className="action-glyph" />,
          },
        ]
      : []),
  ];
  return (
    <div className="spacing-setting">
      <div className="setting-row">
        <span>Element spacing</span>
        <div className="spacing-controls">
          <Select
            compact
            label="Element spacing"
            value={appearance.spacing}
            options={options}
            onChange={(value) => {
              if (value === 'spacious' || value === 'normal' || value === 'concise') {
                setSpacing(value);
                setEditing(false);
              }
            }}
          />
          <Button
            iconOnly
            variant="ghost"
            title="Set custom spacing"
            aria-expanded={editing}
            onClick={() => setEditing((current) => !current)}
          >
            <Edit20Regular className="action-glyph" aria-hidden="true" />
          </Button>
          <Button
            iconOnly
            variant="ghost"
            title="Reset spacing"
            onClick={() => {
              setSpacing('normal', 12);
              setEditing(false);
            }}
          >
            <ArrowReset20Regular aria-hidden="true" />
          </Button>
        </div>
      </div>
      {editing && (
        <NumberField
          label="Custom spacing"
          unit="px"
          value={
            appearance.spacing === 'custom'
              ? appearance.spacingPx
              : spacingSizes[appearance.spacing]
          }
          min={4}
          max={32}
          step={1}
          validate={(value) => appearanceSchema.shape.spacingPx.safeParse(value).success}
          onApply={(value) => setSpacing('custom', value)}
        />
      )}
      <p className="muted setting-help">Space between and around items, 4–32 px.</p>
    </div>
  );
}
export function TextSpacingSettings() {
  const { appearance, setTextSpacing, updateAppearance } = useTheme();
  return (
    <>
      <label className="setting-row">
        <span>Text spacing</span>
        <Select
          compact
          label="Text spacing"
          value={appearance.readingSpacing}
          options={[
            { value: 'standard', label: 'Standard' },
            { value: 'relaxed', label: 'Relaxed' },
            ...(appearance.readingSpacing === 'custom'
              ? [{ value: 'custom', label: 'Custom' }]
              : []),
          ]}
          onChange={(value) => {
            if (value === 'standard' || value === 'relaxed') setTextSpacing(value);
          }}
        />
      </label>
      <RangeSetting
        label="Line height"
        value={appearance.lineHeight}
        unit="×"
        min={1}
        max={2.4}
        step={0.05}
        defaultValue={defaultAppearance.lineHeight}
        onChange={(value) => updateAppearance('lineHeight', value)}
      />
      <RangeSetting
        label="Letter spacing"
        value={appearance.letterSpacing}
        unit=" em"
        min={0}
        max={0.12}
        step={0.005}
        defaultValue={defaultAppearance.letterSpacing}
        onChange={(value) => updateAppearance('letterSpacing', value)}
      />
    </>
  );
}
export function AppearanceSettings() {
  const {
    preference,
    defaultTheme,
    setPreference,
    setDefaultTheme,
    blur,
    setBlur,
    blurStrength,
    setBlurStrength,
    appearance,
    setFontSize,
    setFontType,
    updateAppearance,
    resetAppearance,
    resetSection,
  } = useTheme();
  const [resets, setResets] = useState({ theme: 0, typography: 0, layout: 0 });
  function reset(section: AppearanceSection) {
    resetSection(section);
    if (section === 'theme') {
      setBlurStrength('light', DEFAULT_BLUR_STRENGTH);
      setBlurStrength('dark', DEFAULT_BLUR_STRENGTH);
    }
    // Also discard unapplied numeric drafts in this section, even when saved values already match defaults.
    setResets((current) => ({ ...current, [section]: current[section] + 1 }));
  }
  function resetAll() {
    resetAppearance();
    setBlurStrength('light', DEFAULT_BLUR_STRENGTH);
    setBlurStrength('dark', DEFAULT_BLUR_STRENGTH);
    setResets((current) => ({
      theme: current.theme + 1,
      typography: current.typography + 1,
      layout: current.layout + 1,
    }));
  }
  return (
    <section className="appearance-settings" aria-labelledby="appearance-heading">
      <div className="settings-section-heading">
        <h2 id="appearance-heading">Appearance</h2>
        <Button iconOnly variant="ghost" title="Reset appearance" onClick={resetAll}>
          <ArrowReset20Regular aria-hidden="true" />
        </Button>
      </div>
      <div className="appearance-grid">
        <section className="settings-card" aria-labelledby="palette-heading">
          <div className="settings-section-heading">
            <h3 id="palette-heading">Theme & contrast</h3>
            <Button
              iconOnly
              variant="ghost"
              title="Reset Theme & contrast"
              onClick={() => reset('theme')}
            >
              <ArrowReset20Regular aria-hidden="true" />
            </Button>
          </div>
          <Fragment key={resets.theme}>
            <label className="setting-row">
              <span>Current theme</span>
              <Select
                compact
                label="Appearance"
                value={preference}
                onChange={(value) => {
                  if (isThemePreference(value)) setPreference(value);
                }}
                options={themeOptions}
              />
            </label>
            <label className="setting-row">
              <span>Default theme</span>
              <Select
                compact
                label="Default theme"
                value={defaultTheme}
                options={[{ value: 'last-used', label: 'Last used' }, ...themeOptions]}
                onChange={(value) => {
                  if (value === 'last-used' || isThemePreference(value)) setDefaultTheme(value);
                }}
              />
            </label>
            <div className="setting-row">
              <span>Blur effects</span>
              <Switch label="Blur effects" checked={blur} onChange={setBlur} />
            </div>
            {(['light', 'dark'] as const).map((mode) => (
              <RangeSetting
                key={mode}
                label={mode === 'light' ? 'Light blur strength' : 'Dark blur strength'}
                value={blurStrength[mode]}
                min={BLUR_STRENGTH_MIN}
                max={BLUR_STRENGTH_MAX}
                step={5}
                unit="%"
                defaultValue={DEFAULT_BLUR_STRENGTH}
                describedBy="blur-strength-help"
                onChange={(value) => setBlurStrength(mode, value)}
              />
            ))}
            <p className="muted setting-help" id="blur-strength-help">
              Lower values make glass more opaque.
            </p>
            <div className="setting-row">
              <span>Higher text contrast</span>
              <Switch
                label="Higher text contrast"
                checked={appearance.highContrast}
                onChange={(value) => updateAppearance('highContrast', value)}
              />
            </div>
          </Fragment>
        </section>
        <section className="settings-card" aria-labelledby="typography-heading">
          <div className="settings-section-heading">
            <h3 id="typography-heading">Typography</h3>
            <Button
              iconOnly
              variant="ghost"
              title="Reset Typography"
              onClick={() => reset('typography')}
            >
              <ArrowReset20Regular aria-hidden="true" />
            </Button>
          </div>
          <Fragment key={resets.typography}>
            <label className="setting-row">
              <span>Font type</span>
              <Select
                compact
                label="Font type"
                value={appearance.fontType}
                options={fontTypeOptions}
                onChange={(value) => {
                  const parsed = appearanceSchema.shape.fontType.safeParse(value);
                  if (parsed.success) setFontType(parsed.data);
                }}
              />
            </label>
            <label className="setting-row">
              <span>Font</span>
              <Select
                compact
                searchable={false}
                label="Font family"
                value={appearance.fontFamily}
                options={fontOptions
                  .filter((option) => option.type === appearance.fontType)
                  .map((option) => ({ ...option, icon: <TextFont20Regular /> }))}
                onChange={(value) => {
                  const parsed = appearanceSchema.shape.fontFamily.safeParse(value);
                  if (parsed.success) updateAppearance('fontFamily', parsed.data);
                }}
              />
            </label>
            <RangeSetting
              label="Font size"
              value={appearance.fontSize}
              unit=" px"
              min={Math.min(10, appearance.fontSize)}
              max={Math.max(32, Math.ceil(appearance.fontSize))}
              step={0.5}
              defaultValue={defaultAppearance.fontSize}
              onChange={setFontSize}
            />
            <RangeSetting
              label="Font weight"
              value={appearance.fontWeight}
              min={100}
              max={900}
              step={25}
              defaultValue={defaultAppearance.fontWeight}
              onChange={(value) => updateAppearance('fontWeight', value)}
            />
          </Fragment>
        </section>
        <section className="settings-card" aria-labelledby="layout-heading">
          <div className="settings-section-heading">
            <h3 id="layout-heading">Layout & reading</h3>
            <Button
              iconOnly
              variant="ghost"
              title="Reset Layout & reading"
              onClick={() => reset('layout')}
            >
              <ArrowReset20Regular aria-hidden="true" />
            </Button>
          </div>
          <Fragment key={resets.layout}>
            <div className="setting-row" data-setting="Icon set">
              <span>Icon set</span>
              <Select
                compact
                label="Icon set"
                value={appearance.iconFamily}
                options={[
                  { value: 'fluent', label: 'Fluent' },
                  { value: 'phosphor', label: 'Phosphor' },
                ]}
                onChange={(value) => {
                  const parsed = appearanceSchema.shape.iconFamily.safeParse(value);
                  if (parsed.success) updateAppearance('iconFamily', parsed.data);
                }}
              />
            </div>
            <IconSizeSetting />
            <RangeSetting
              label="Icon weight"
              value={appearance.iconWeight}
              min={0}
              max={12}
              defaultValue={defaultAppearance.iconWeight}
              onChange={(value) => updateAppearance('iconWeight', value)}
            />
            <SpacingSetting />
            <TextSpacingSettings />
          </Fragment>
        </section>
      </div>
    </section>
  );
}
