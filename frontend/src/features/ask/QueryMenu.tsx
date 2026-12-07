import { useEffect, useId, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  BrainCircuit20Regular,
  Checkmark16Filled,
  Settings20Regular,
} from '../../components/ui/appIcons';
import type { QueryInput } from '../../domain/knowledge';
import type { AIModel } from '../../services/modelService';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { matchesSearch } from '../../domain/search';
import { modelLabel } from '../../domain/modelLabel';
import { ItemIcon } from '../../components/ui/ItemIcon';
import { responseToneChoices } from '../../components/ui/ToneSelect';
import type { ResponseTone } from '../../domain/personalization';
import { SearchOptionRows } from './SearchOptions';
import { adjacentColumn } from './columnNavigation';
import type { SearchOptionValues } from './SearchOptions';

/** The tone and search options of the next question, with their setters. */
type ResponseSettings = {
  tone: ResponseTone;
  onTone: (tone: ResponseTone) => void;
  options: SearchOptionValues;
  onOptions: (options: SearchOptionValues) => void;
};

type Props = {
  mode: QueryInput['mode'];
  modelId: string | undefined;
  models: AIModel[];
  busy: boolean;
  loadingModels: boolean;
  modelError?: string | undefined;
  onMode: (mode: QueryInput['mode']) => void;
  onModel: (id: string | undefined) => void;
  response?: ResponseSettings;
  /** Whether the list offers "Free models only". Administrators filter models on the Models page instead. */
  freeFilter?: boolean;
};

const rowSelector = '.query-settings-group button:not(:disabled)';

/**
 * Keyboard moves inside Query settings: from the search box into the list, arrows between rows and between columns, and
 * Home and End. A populated search field consumes Escape to clear its text, so Escape there closes the dialog instead.
 */
function moveInMenu(event: KeyboardEvent<HTMLDivElement>, filtering: boolean, close: () => void) {
  const inSelect = event.target instanceof Element && event.target.closest('.select-control');
  if (event.defaultPrevented || (inSelect && !['ArrowLeft', 'ArrowRight'].includes(event.key)))
    return;
  if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
  if (event.target instanceof HTMLInputElement) {
    if (event.key === 'Escape' && event.target.value) {
      event.preventDefault();
      close();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
      event.preventDefault();
      const matches = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(rowSelector)];
      // While filtering, the arrows go straight to the matching rows, past the mode dropdown and the list toggles.
      const rows = filtering
        ? matches.filter(
            (item) => !item.matches('.query-mode-toggle, .free-model-filter, .select-trigger'),
          )
        : matches;
      (event.key === 'ArrowUp' ? rows.at(-1) : rows[0])?.focus();
    }
    return;
  }
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(rowSelector)];
  if (!items.length) return;
  const index = items.findIndex((item) => item === document.activeElement);
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const columns = [...event.currentTarget.querySelectorAll('.query-settings-group')].map(
      (group) => items.filter((item) => group.contains(item)),
    );
    const target = adjacentColumn(columns, items[index], event.key === 'ArrowRight' ? 1 : -1);
    if (target) {
      event.preventDefault();
      target.focus();
      target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    return;
  }
  const next =
    event.key === 'Home'
      ? items[0]
      : event.key === 'End'
        ? items.at(-1)
        : event.key === 'ArrowDown'
          ? items[(index + 1) % items.length]
          : event.key === 'ArrowUp'
            ? items[(index <= 0 ? items.length : index) - 1]
            : undefined;
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

/** The model rows: the free filter (for people who are not administrators), loading and error lines, then each model. */
function ModelRows({
  models,
  shown,
  selectedId,
  freeFilter,
  freeOnly,
  onFreeOnly,
  loading,
  error,
  unavailable,
  onPick,
}: {
  models: AIModel[];
  shown: AIModel[];
  selectedId: string | undefined;
  freeFilter: boolean;
  freeOnly: boolean;
  onFreeOnly: (value: boolean) => void;
  loading: boolean;
  error: string | undefined;
  unavailable: boolean;
  onPick: (model: AIModel) => void;
}) {
  return (
    <>
      {freeFilter && models.length > 0 && (
        <button
          className="menu-row free-model-filter"
          type="button"
          role="menuitemcheckbox"
          aria-checked={freeOnly}
          title="Filter the list. Your selection stays the same."
          onClick={() => onFreeOnly(!freeOnly)}
        >
          Free models only
          <span className="menu-check">{freeOnly && <Checkmark16Filled aria-hidden="true" />}</span>
        </button>
      )}
      {error && (
        <p className="field-error menu-caption" role="alert">
          {error}
        </p>
      )}
      {unavailable && !loading && (
        <p className="menu-caption" role="status">
          Choose an available model.
        </p>
      )}
      {loading && !models.length ? (
        <p className="menu-caption" role="status">
          Loading models…
        </p>
      ) : (
        <div className="query-model-list">
          {shown.map((model) => (
            <button
              key={model.id}
              className="menu-row model-row"
              type="button"
              role="menuitemradio"
              aria-checked={selectedId === model.id}
              onClick={() => onPick(model)}
            >
              <ItemIcon icon={model.icon} name={model.name} clues={[model.provider]} size="small" />
              <span className="model-name">
                <span className="model-title" title={model.name}>
                  {modelLabel(model).name}
                </span>
                <small className="model-provider">
                  {modelLabel(model).provider}
                  {model.isDefault && ' · Default'}
                </small>
              </span>
              {selectedId === model.id && <Checkmark16Filled aria-hidden="true" />}
            </button>
          ))}
          {!shown.length && !error && (
            <p className="menu-caption" role="status">
              <BrainCircuit20Regular aria-hidden="true" />{' '}
              {models.length ? 'No models match.' : 'No models available.'}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** The Tone and Options columns. Tone applies to AI answers only. */
function ResponseGroups({
  response,
  ai,
  filter,
  close,
}: {
  response: ResponseSettings;
  ai: boolean;
  filter: string;
  close: () => void;
}) {
  const toneChoices = responseToneChoices.filter((choice) =>
    matchesSearch(choice.label, filter.trim()),
  );
  return (
    <>
      <div className="query-settings-group" role="group" aria-label="Response tone">
        <p className="query-settings-label" aria-hidden="true">
          Tone
        </p>
        {toneChoices.map((choice) => (
          <button
            className="menu-row"
            key={choice.value}
            type="button"
            role="menuitemradio"
            aria-checked={response.tone === choice.value}
            disabled={!ai}
            onClick={() => {
              response.onTone(choice.value);
              close();
            }}
          >
            {choice.icon}
            <span>{choice.label}</span>
            {response.tone === choice.value && <Checkmark16Filled aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="query-settings-group query-options" role="group" aria-label="Search options">
        <p className="query-settings-label" aria-hidden="true">
          Options
        </p>
        <SearchOptionRows
          value={response.options}
          onChange={response.onOptions}
          aiMode={ai}
          filter={filter}
        />
      </div>
    </>
  );
}

/** Ctrl + Q opens Query settings. The Control key is used on a Mac too, because the browser keeps Command + Q (quit). */
function useOpenShortcut(busy: boolean, open: () => void) {
  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      const plainCtrl = event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (event.defaultPrevented || event.repeat || !plainCtrl || event.key.toLowerCase() !== 'q')
        return;
      event.preventDefault();
      if (busy || document.querySelector('dialog[open]')) return;
      open();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [busy, open]);
}

/** The chat box's Query settings: AI or search, the model, the tone and the search options, in one dialog. */
export function QueryMenu({
  mode,
  modelId,
  models,
  busy,
  loadingModels,
  modelError,
  onMode,
  onModel,
  response,
  freeFilter = true,
}: Props) {
  const [open, setOpen] = useState(false);
  const present = open && !busy;
  const [filter, setFilter] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const id = useId();
  const ai = mode === 'synthesis';
  function close() {
    setOpen(false);
  }
  function show() {
    setFilter('');
    setOpen(true);
  }
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);
  useOpenShortcut(
    busy,
    useMemo(
      () => () => {
        setFilter('');
        setOpen(true);
      },
      [],
    ),
  );
  const defaultModel = models.find((model) => model.isDefault);
  const selectedId = modelId ?? defaultModel?.id;
  const unavailableModel = modelId !== undefined && !models.some((model) => model.id === modelId);
  const filteredModels = useMemo(() => {
    if (!present || !ai) return [];
    const term = filter.trim();
    const free = freeFilter && freeOnly;
    return models.filter(
      (model) =>
        (!free || model.pricing?.mode === 'free') &&
        (!term || matchesSearch(model.name + ' ' + modelLabel(model).provider, term)),
    );
  }, [models, filter, freeOnly, freeFilter, present, ai]);
  const activeOptions = response
    ? Number(response.options.regex) +
      Number(response.options.ocr) +
      Number(ai && response.options.deep)
    : 0;
  return (
    <div className="query-menu">
      <Button
        iconOnly
        variant="ghost"
        className="query-menu-trigger"
        title="Query settings"
        aria-describedby={id + '-selection'}
        aria-haspopup="dialog"
        aria-expanded={open && !busy}
        disabled={busy}
        onClick={show}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show();
          }
        }}
      >
        <Settings20Regular aria-hidden="true" />
        <span className="sr-only" id={id + '-selection'}>
          {ai ? 'AI' : 'Search'}
          {ai &&
            response &&
            ' · ' + responseToneChoices.find((choice) => choice.value === response.tone)?.label}
          {activeOptions > 0 && ' · ' + activeOptions + ' on'}
        </span>
      </Button>
      <Dialog
        open={present}
        title="Query settings"
        onClose={close}
        lightDismiss
        className="composer-panel query-settings-dialog"
      >
        <div
          className="composer-panel-content"
          onKeyDown={(event) => {
            if (open && !busy) moveInMenu(event, Boolean(filter.trim()), close);
          }}
        >
          <SearchField
            label="Search query settings"
            placeholder="Search models, tones and options"
            autoFocus
            value={filter}
            onChange={setFilter}
          />
          <div
            className="query-settings-groups"
            data-dialog-scroll
            role="menu"
            aria-label="Query settings"
          >
            <div className="query-settings-group" role="group" aria-label="Models">
              <div className="query-model-heading">
                <span className="query-settings-label">Models</span>
                <Select
                  compact
                  searchable={false}
                  label="Query mode"
                  value={mode}
                  options={[
                    { value: 'synthesis', label: 'AI' },
                    { value: 'search', label: 'Search' },
                  ]}
                  onChange={(value) => {
                    if (value === 'synthesis' || value === 'search') onMode(value);
                  }}
                />
              </div>
              {ai && (
                <ModelRows
                  models={models}
                  shown={filteredModels}
                  selectedId={selectedId}
                  freeFilter={freeFilter}
                  freeOnly={freeOnly}
                  onFreeOnly={setFreeOnly}
                  loading={loadingModels}
                  error={modelError}
                  unavailable={unavailableModel}
                  onPick={(model) => {
                    onModel(model.isDefault ? undefined : model.id);
                    close();
                  }}
                />
              )}
            </div>
            {response && (
              <ResponseGroups response={response} ai={ai} filter={filter} close={close} />
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
