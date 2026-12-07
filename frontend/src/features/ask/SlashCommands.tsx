import { Presence } from '../../motion/Presence';
import { MotionPopup } from '../../motion/MotionPopup';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert20Regular,
  Color20Regular,
  TextFont20Regular,
  Sparkle20Regular,
  BrainCircuit20Regular,
  Keyboard20Regular,
  Chat20Regular,
  ChartMultiple20Regular,
  QuestionCircle20Regular,
  ArrowLeft20Regular,
  ArrowReset20Regular,
  Checkmark16Filled,
  Search20Regular,
  Resize20Regular,
} from '../../components/ui/appIcons';
import { matchingCommands } from '../../domain/slashCommands';
import type { SlashCommand } from '../../domain/slashCommands';
import { fontOptions, fontTypeOptions, appearanceSchema } from '../../domain/appearance';
import type { AppearanceSection } from '../../domain/appearance';
import { NumberField } from '../../components/ui/NumberField';
import {
  IconSizeSetting,
  SpacingSetting,
  TextSpacingSettings,
} from '../../components/layout/AppearanceSettings';
import { Button } from '../../components/primitives';
import { toneOptions, toneSchema } from '../../domain/personalization';
import type { QueryInput } from '../../domain/knowledge';
import type { AIModel } from '../../services/modelService';
import { themeOptions, isThemePreference } from '../../domain/themes';
import { useTheme } from '../../app/ThemeProvider';

const icons = {
  rem: Alert20Regular,
  theme: Color20Regular,
  fonts: TextFont20Regular,
  fonttype: TextFont20Regular,
  fontsize: TextFont20Regular,
  iconsize: Resize20Regular,
  weight: TextFont20Regular,
  textspacing: TextFont20Regular,
  elementspacing: Keyboard20Regular,
  mode: Sparkle20Regular,
  models: BrainCircuit20Regular,
  shortcuts: Keyboard20Regular,
  tone: Chat20Regular,
  usage: ChartMultiple20Regular,
  help: QuestionCircle20Regular,
};
const resetSections: Partial<Record<SlashCommand, { section: AppearanceSection; label: string }>> =
  {
    theme: { section: 'theme', label: 'Theme & contrast' },
    fonts: { section: 'typography', label: 'Typography' },
    fonttype: { section: 'typography', label: 'Typography' },
    fontsize: { section: 'typography', label: 'Typography' },
    weight: { section: 'typography', label: 'Typography' },
    iconsize: { section: 'layout', label: 'Layout & reading' },
    textspacing: { section: 'layout', label: 'Layout & reading' },
    elementspacing: { section: 'layout', label: 'Layout & reading' },
  };
type Choice = {
  id: string;
  label: string;
  selected?: boolean;
  disabled?: boolean;
  choose: () => void;
};
export function SlashCommands({
  question,
  textarea,
  busy,
  models,
  loading,
  modelError,
  loadModels,
  mode,
  modelId,
  tone,
  onMode,
  onModel,
  onTone,
  onDone,
  onInsert,
}: {
  question: string;
  textarea: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  models: AIModel[];
  loading: boolean;
  modelError?: string | undefined;
  loadModels: () => void;
  mode: QueryInput['mode'];
  modelId?: string | undefined;
  tone: NonNullable<QueryInput['tone']>;
  onMode: (mode: QueryInput['mode']) => void;
  onModel: (id: string) => void;
  onTone: (tone: NonNullable<QueryInput['tone']>) => void;
  onDone: () => void;
  onInsert: (text: string, caret?: number) => void;
}) {
  const theme = useTheme();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<SlashCommand | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState({ above: true, height: 260 });
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const commands = matchingCommands(question);
  const open = !busy && commands.length > 0 && dismissed !== question;
  function finish(action: () => void) {
    action();
    onDone();
    textarea.current?.focus({ preventScroll: true });
  }
  let choices: Choice[];
  if (panel === 'theme')
    choices = themeOptions.map((option) => ({
      id: option.value,
      label: option.label,
      selected: theme.preference === option.value,
      choose: () =>
        finish(() => {
          if (isThemePreference(option.value)) theme.setPreference(option.value);
        }),
    }));
  else if (panel === 'fonts')
    choices = fontOptions.map((option) => ({
      id: option.value,
      label: option.label,
      selected: theme.appearance.fontFamily === option.value,
      choose: () =>
        finish(() => {
          const value = appearanceSchema.shape.fontFamily.parse(option.value);
          theme.updateAppearance('fontFamily', value);
        }),
    }));
  else if (panel === 'fonttype')
    choices = fontTypeOptions.map((option) => ({
      id: option.value,
      label: option.label,
      selected: theme.appearance.fontType === option.value,
      choose: () => finish(() => theme.setFontType(option.value)),
    }));
  else if (panel === 'weight')
    choices = ([300, 400, 500] as const).map((weight, index) => ({
      id: String(weight),
      label: ['Light', 'Normal', 'Medium'][index] ?? String(weight),
      selected: theme.appearance.fontWeight === weight,
      choose: () => finish(() => theme.updateAppearance('fontWeight', weight)),
    }));
  else if (
    panel === 'fontsize' ||
    panel === 'iconsize' ||
    panel === 'textspacing' ||
    panel === 'elementspacing'
  )
    choices = [];
  else if (panel === 'mode')
    choices = [
      { id: 'synthesis', label: 'AI' },
      { id: 'search', label: 'Search' },
    ].map((option) => ({
      ...option,
      selected: mode === option.id,
      choose: () => finish(() => onMode(option.id === 'search' ? 'search' : 'synthesis')),
    }));
  else if (panel === 'models')
    choices = models.map((model) => ({
      id: model.id,
      label: model.name + (model.isDefault ? ' (default)' : ''),
      selected: (modelId ?? models.find((value) => value.isDefault)?.id) === model.id,
      disabled: loading || Boolean(modelError),
      choose: () => finish(() => onModel(model.isDefault ? '' : model.id)),
    }));
  else if (panel === 'tone')
    choices = toneOptions.map((option) => ({
      id: option.value,
      label: option.label,
      selected: tone === option.value,
      choose: () => finish(() => onTone(toneSchema.parse(option.value))),
    }));
  else
    choices = commands.map((command) => ({
      id: command.id,
      label: '/' + command.id,
      disabled: false,
      choose: () => {
        if (command.id === 'rem') onInsert('/rem ""', 6);
        else if (command.id === 'usage' || command.id === 'help' || command.id === 'shortcuts')
          finish(() =>
            navigate(
              command.id === 'shortcuts'
                ? '/settings?section=shortcuts'
                : command.id === 'help'
                  ? '/settings?section=guide'
                  : '/' + command.id,
            ),
          );
        else {
          onInsert('/' + command.id);
          setPanel(command.id);
          setActive(0);
          if (command.id === 'models') loadModels();
        }
      },
    }));
  const currentChoices = useRef(choices);
  currentChoices.current = choices;
  // A chosen command is written into the chat box (/theme), so that text keeps its panel open; any other edit starts over.
  useEffect(() => {
    if (panel && question === '/' + panel) return;
    setPanel(null);
    setActive(0);
    setDismissed(null);
  }, [question]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const position = () => {
      const composer = root.current?.closest('.query-composer');
      if (!composer) return;
      const rect = composer.getBoundingClientRect();
      const bounds = composer.closest('main')?.getBoundingClientRect();
      const above = Math.max(0, rect.top - (bounds?.top ?? 0) - 8);
      const below = Math.max(
        0,
        Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) - rect.bottom - 8,
      );
      setPlacement({ above: above >= below, height: Math.min(280, Math.max(above, below)) });
    };
    position();
    if (
      panel === 'fontsize' ||
      panel === 'iconsize' ||
      panel === 'textspacing' ||
      panel === 'elementspacing'
    )
      root.current
        .querySelector<HTMLElement>(
          '.slash-numeric input, .slash-numeric [role=combobox], .slash-numeric summary',
        )
        ?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [open, panel]);
  useEffect(() => {
    if (!open) return;
    const input = textarea.current;
    const key = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        event.altKey ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setDismissed(question);
        return;
      }
      if (event.key === 'Enter') {
        const choice = currentChoices.current[active];
        if (choice && !choice.disabled) choice.choose();
        else if (!currentChoices.current.length)
          root.current?.querySelector<HTMLInputElement>('input')?.focus();
        return;
      }
      if (!currentChoices.current.length) return;
      setActive((index) =>
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? currentChoices.current.length - 1
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + currentChoices.current.length) %
              currentChoices.current.length,
      );
    };
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target) &&
        event.target !== input
      )
        setDismissed(question);
    };
    input?.addEventListener('keydown', key);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      input?.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open, active, question, textarea]);
  useEffect(() => {
    const input = textarea.current;
    if (!open || !input) return;
    input.setAttribute('aria-controls', choices.length ? listId : listId + '-panel');
    if (choices.length) input.setAttribute('aria-haspopup', 'menu');
    else input.removeAttribute('aria-haspopup');
    if (choices.length) input.setAttribute('aria-activedescendant', listId + '-' + active);
    else input.removeAttribute('aria-activedescendant');
    // The rows scroll inside the popup's content box, so the browser finds the right scroller for the highlighted row.
    root.current
      ?.querySelector<HTMLElement>('[data-active=true]')
      ?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      input.removeAttribute('aria-controls');
      input.removeAttribute('aria-haspopup');
      input.removeAttribute('aria-activedescendant');
    };
  }, [active, open, panel, listId, textarea, choices.length]);
  const Icon = panel ? icons[panel] : null;
  const reset = panel ? resetSections[panel] : undefined;
  return (
    <Presence>
      {open && (
        <MotionPopup
          key="commands"
          id={listId + '-panel'}
          ref={root}
          className="slash-menu"
          data-above={placement.above}
          style={{ maxHeight: placement.height }}
          role="region"
          aria-label="Slash commands"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setDismissed(question);
              textarea.current?.focus();
            }
          }}
        >
          {panel && (
            <div className="slash-panel-heading">
              <button
                type="button"
                className="slash-back"
                onClick={() => {
                  onInsert('/');
                  setPanel(null);
                  setActive(0);
                }}
              >
                <ArrowLeft20Regular aria-hidden="true" />
                Commands
              </button>
              {reset && (
                <Button
                  iconOnly
                  variant="ghost"
                  title={'Reset ' + reset.label}
                  onClick={() => finish(() => theme.resetSection(reset.section))}
                >
                  <ArrowReset20Regular aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
          {panel === 'models' && (
            <p className="slash-notice" role="status">
              {loading
                ? 'Loading approved models…'
                : (modelError ??
                  (!models.length
                    ? 'No approved model is available.'
                    : 'Uses approved workspace models.'))}
            </p>
          )}
          {(panel === 'fontsize' ||
            panel === 'iconsize' ||
            panel === 'textspacing' ||
            panel === 'elementspacing') && (
            <div className="slash-numeric">
              {panel === 'fontsize' && (
                <NumberField
                  label="Font size"
                  value={theme.appearance.fontSize}
                  unit="px"
                  validate={(value) => appearanceSchema.shape.fontSize.safeParse(value).success}
                  onApply={theme.setFontSize}
                />
              )}
              {panel === 'iconsize' && <IconSizeSetting />}
              {panel === 'textspacing' && <TextSpacingSettings />}
              {panel === 'elementspacing' && <SpacingSetting />}
              <Button
                variant="secondary"
                onClick={() => {
                  if (!root.current?.querySelector('[aria-invalid=true]')) {
                    onDone();
                    textarea.current?.focus({ preventScroll: true });
                  }
                }}
              >
                Done
              </Button>
            </div>
          )}
          <p className="sr-only" role="status">
            {choices.length
              ? `${choices.length} ${panel ?? 'slash command'} options. Use arrow keys and Enter to choose.`
              : 'Use the fields to set appearance. Enter applies a number; Done closes the command.'}
          </p>
          {choices.length > 0 && (
            <div
              id={listId}
              role="menu"
              aria-label={panel ? panel + ' options' : 'Available commands'}
            >
              {choices.map((choice, index) => {
                const RowIcon = Icon ?? icons[choice.id as SlashCommand];
                const description = !panel
                  ? commands.find((command) => command.id === choice.id)?.description
                  : undefined;
                return (
                  <button
                    id={listId + '-' + index}
                    key={choice.id}
                    type="button"
                    role="menuitem"
                    disabled={choice.disabled}
                    className="slash-choice"
                    data-active={active === index}
                    onFocus={() => setActive(index)}
                    aria-label={choice.label}
                    onPointerMove={() => setActive(index)}
                    onClick={choice.choose}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        const buttons = root.current?.querySelectorAll<HTMLButtonElement>(
                          '[role=menuitem]:not(:disabled)',
                        );
                        if (!buttons?.length) return;
                        const position = Array.from(buttons).indexOf(event.currentTarget);
                        buttons[
                          (position + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
                            buttons.length
                        ]?.focus();
                      }
                    }}
                  >
                    {choice.id === 'search' ? (
                      <Search20Regular aria-hidden="true" />
                    ) : (
                      RowIcon && <RowIcon aria-hidden="true" />
                    )}
                    <span>
                      {choice.label}
                      {description && (
                        <small>
                          {description}
                          {choice.disabled ? ' Admin only.' : ''}
                        </small>
                      )}
                    </span>
                    {choice.selected && <Checkmark16Filled aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </MotionPopup>
      )}
    </Presence>
  );
}
