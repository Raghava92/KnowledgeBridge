import { Presence } from '../../motion/Presence';
import { useEffect, useRef, useState } from 'react';
import { ArrowUndo20Regular, Delete20Regular } from './appIcons';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';

/** Which rows of a list are ticked. Rows that leave the list (restored, deleted, filtered out of the whole list) drop out of the selection by themselves. */
export function useSelection(ids: readonly string[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = ids.filter((id) => picked.has(id));
  return {
    selected,
    has: (id: string) => picked.has(id),
    toggle: (id: string) =>
      setPicked((previous) => {
        const next = new Set(previous);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    setAll: (on: boolean) => setPicked(on ? new Set(ids) : new Set()),
    clear: () => setPicked(new Set()),
  };
}
export type Selection = ReturnType<typeof useSelection>;

/** The tick box in front of a Trash row. */
export function RowCheck({
  selection,
  id,
  label,
}: {
  selection: Selection;
  id: string;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      className="row-check"
      aria-label={'Select ' + label}
      checked={selection.has(id)}
      onChange={() => selection.toggle(id)}
    />
  );
}

/**
 * What every Trash offers: tick several rows (or all), then restore or delete them together, or clear the whole Trash.
 * Where permanent deletion requires a typed word, the dialog keeps that safeguard.
 */
export function BulkBar({
  allIds,
  visible,
  selection,
  noun,
  onRestore,
  onDelete,
  busy = false,
  clearAll = true,
  requireWord = true,
}: {
  /** Everything in this Trash (what Clear all removes). */ allIds: readonly string[];
  /** How many rows the list shows now, when a search narrows it (what Select all ticks). */ visible?: number;
  selection: Selection;
  noun: string;
  onRestore?: (ids: string[]) => Promise<unknown>;
  onDelete: (ids: string[]) => Promise<unknown>;
  busy?: boolean;
  /** False where the page already has its own Empty Trash button. */ clearAll?: boolean;
  requireWord?: boolean;
}) {
  const [asking, setAsking] = useState<{ kind: 'selected' | 'all'; ids: string[] } | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const master = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const count = selection.selected.length;
  const shown = visible ?? allIds.length;
  const everything = shown > 0 && count === shown;
  useEffect(() => {
    if (master.current) master.current.indeterminate = count > 0 && !everything;
  }, [count, everything]);
  const plural = (amount: number) => amount + ' ' + noun + (amount === 1 ? '' : 's');
  async function run(task: () => Promise<unknown>) {
    if (running.current) return;
    running.current = true;
    setWorking(true);
    setProblem('');
    try {
      await task();
      selection.clear();
      setAsking(null);
    } catch (error) {
      setProblem(
        error instanceof Error && error.message ? error.message : 'That did not finish. Try again.',
      );
    } finally {
      running.current = false;
      setWorking(false);
    }
  }
  const idle = busy || working;
  return (
    <div className="bulk">
      <div className="bulk-bar" role="group" aria-label="Actions for several items">
        <label className="bulk-all">
          <input
            ref={master}
            type="checkbox"
            aria-label="Select all in Trash"
            disabled={!shown || idle}
            checked={everything}
            onChange={(event) => selection.setAll(event.target.checked)}
          />
          <span>{count > 0 ? count + ' selected' : 'Select all'}</span>
        </label>
        <div className="bulk-actions">
          {onRestore && (
            <Button
              iconOnly
              variant="ghost"
              title="Restore selected"
              disabled={!count || idle}
              busy={working && asking === null}
              onClick={() => {
                void run(() => onRestore(selection.selected));
              }}
            >
              <ArrowUndo20Regular aria-hidden="true" />
            </Button>
          )}
          <Button
            iconOnly
            variant="ghost"
            className="destructive-action"
            title="Delete selected"
            disabled={!count || idle}
            onClick={() => {
              setProblem('');
              setAsking({ kind: 'selected', ids: [...selection.selected] });
            }}
          >
            <Delete20Regular aria-hidden="true" />
          </Button>
          {clearAll && (
            <Button
              variant="danger"
              disabled={!allIds.length || idle}
              onClick={() => {
                setProblem('');
                setAsking({ kind: 'all', ids: [...allIds] });
              }}
            >
              Clear all
            </Button>
          )}
        </div>
      </div>
      <Presence>
        {asking && (
          <ConfirmDialog
            key="bulk-confirm"
            title={asking.kind === 'all' ? 'Empty Trash?' : 'Delete selected items?'}
            description={plural(asking.ids.length) + ' will be deleted permanently.'}
            busy={idle}
            {...(requireWord ? { requireWord: 'DELETE' } : {})}
            onClose={() => {
              setAsking(null);
              setProblem('');
            }}
            onConfirm={() => {
              void run(() => onDelete(asking.ids));
            }}
          >
            {problem && (
              <p className="field-error" role="alert">
                {problem}
              </p>
            )}
          </ConfirmDialog>
        )}
      </Presence>
      {!asking && problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
