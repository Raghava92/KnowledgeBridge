import { useEffect, useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ArrowUpload20Regular, Sparkle20Regular } from './appIcons';
import { MAX_ICON_BYTES, parseIcon } from '../../domain/brands';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { ItemIcon, iconSymbols } from './ItemIcon';

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

/** Reads an uploaded file as a data URL, or explains why it cannot be used. */
function readIcon(file: File): Promise<string> {
  if (!ACCEPTED.includes(file.type))
    return Promise.reject(new Error('Use a PNG, JPEG, WebP or SVG image.'));
  if (file.size > MAX_ICON_BYTES)
    return Promise.reject(new Error('Use an image of 48 KB or less.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('The image could not be read.'));
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Name and icon for a model or plugin (administrators). The icon is Automatic (a brand mark worked out from the name and
 * settings), one of the built-in symbols, or a small uploaded image. A blank name keeps the built-in one.
 */
export function LookDialog({
  open,
  title,
  name,
  defaultName,
  icon,
  clues,
  withName,
  busy,
  error,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  name: string;
  defaultName: string;
  icon: string | null | undefined;
  clues: ReadonlyArray<string | null | undefined>;
  withName: boolean;
  busy: boolean;
  error?: string;
  onSave: (look: { name: string; icon: string }) => void;
  onClose: () => void;
}) {
  const nameId = useId();
  const [draftName, setDraftName] = useState(name);
  const [draftIcon, setDraftIcon] = useState(icon ?? '');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setDraftName(name);
      setDraftIcon(icon ?? '');
      setProblem('');
    }
  }, [open, name, icon]);
  const choice = parseIcon(draftIcon);
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    readIcon(file).then(
      (value) => {
        setDraftIcon(value);
        setProblem('');
      },
      (reason: Error) => setProblem(reason.message),
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({
      name: withName && draftName.trim() !== defaultName ? draftName.trim() : '',
      icon: draftIcon,
    });
  };
  const preview = (withName ? draftName.trim() : '') || defaultName;
  return (
    <Dialog open={open} title={title} busy={busy} onClose={onClose}>
      <form className="look-form" onSubmit={submit}>
        <div className="look-preview">
          <ItemIcon icon={draftIcon} name={preview} clues={clues} size="large" />
          <strong>{preview}</strong>
        </div>
        {withName && (
          <div className="form-field">
            <label htmlFor={nameId}>Name</label>
            <input
              id={nameId}
              maxLength={60}
              value={draftName}
              placeholder={defaultName}
              onChange={(event) => setDraftName(event.target.value)}
            />
          </div>
        )}
        <fieldset className="look-icons">
          <legend>Icon</legend>
          <div className="look-grid" role="radiogroup" aria-label="Icon">
            <button
              type="button"
              role="radio"
              aria-checked={choice.kind === 'auto'}
              className="look-choice look-choice--auto"
              title="Automatic: picked from the name and settings"
              onClick={() => setDraftIcon('')}
            >
              <Sparkle20Regular aria-hidden="true" />
              <span>Auto</span>
            </button>
            {Object.entries(iconSymbols).map(([key, symbol]) => (
              <button
                key={key}
                type="button"
                role="radio"
                className="look-choice"
                aria-checked={choice.kind === 'symbol' && choice.name === key}
                aria-label={symbol.label}
                title={symbol.label}
                onClick={() => setDraftIcon('icon:' + key)}
              >
                <symbol.Icon aria-hidden="true" />
              </button>
            ))}
          </div>
          <label className="button button-secondary look-upload">
            <ArrowUpload20Regular aria-hidden="true" />
            {choice.kind === 'image' ? 'Replace image' : 'Upload image'}
            <input className="sr-only" type="file" accept={ACCEPTED.join(',')} onChange={upload} />
          </label>
          <p className="muted look-hint">
            PNG, JPEG, WebP or SVG, up to 48 KB. Square images look best.
          </p>
        </fieldset>
        {(problem || error) && (
          <p className="field-error" role="alert">
            {problem || error}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
