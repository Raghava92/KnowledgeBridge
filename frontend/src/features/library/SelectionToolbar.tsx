import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Highlight20Regular, NoteAdd20Regular } from '../../components/ui/appIcons';
import type { ConversationTurn } from '../ask/QueryHistory';
import { Button } from '../../components/primitives';
import { useNotebookEntry } from './useNotebook';

type Pick = { text: string; x: number; y: number };

/**
 * Select words inside this block to mark them or copy them into notes. The marked phrases (data-marks) stay highlighted
 * every time the block is shown.
 */
export function SelectableText({
  marks,
  onHighlight,
  onQuote,
  children,
}: {
  marks: readonly string[];
  onHighlight: (text: string) => Promise<void>;
  onQuote: (text: string) => Promise<void>;
  children: ReactNode;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [done, setDone] = useState('');
  useEffect(() => {
    const clear = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) setPick(null);
    };
    document.addEventListener('selectionchange', clear);
    return () => document.removeEventListener('selectionchange', clear);
  }, []);
  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setDone(''), 2200);
    return () => window.clearTimeout(timer);
  }, [done]);
  function choose() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const root = holder.current;
    if (!root || !root.contains(range.commonAncestorContainer)) return;
    const anchor =
      range.commonAncestorContainer instanceof Element
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    if (anchor?.closest('.turn-tools, button, a, textarea, input')) return;
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > 300) return;
    const box = range.getBoundingClientRect();
    setPick({
      text,
      x: Math.min(window.innerWidth - 230, Math.max(8, box.left + box.width / 2 - 105)),
      y: Math.max(8, box.top - 46),
    });
  }
  function run(action: (text: string) => Promise<void>, message: string) {
    if (!pick) return;
    void action(pick.text)
      .then(() => {
        setDone(message);
      })
      .catch(() => {
        setDone('Could not save that. Try again.');
      });
    window.getSelection()?.removeAllRanges();
    setPick(null);
  }
  return (
    <div
      ref={holder}
      className="answer-notes"
      data-marks={JSON.stringify(marks)}
      onMouseUp={choose}
      onKeyUp={choose}
    >
      {children}
      {pick && (
        <div
          className="selection-toolbar"
          role="toolbar"
          aria-label="Selected text"
          style={{ left: pick.x, top: pick.y }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Button
            variant="ghost"
            onClick={() => run(onHighlight, 'Highlighted and saved to your Notebook.')}
          >
            <Highlight20Regular aria-hidden="true" />
            Highlight
          </Button>
          <Button variant="ghost" onClick={() => run(onQuote, 'Added to your notes.')}>
            <NoteAdd20Regular aria-hidden="true" />
            Add to notes
          </Button>
        </div>
      )}
      {done && (
        <p role="status" className="selection-done">
          {done}
        </p>
      )}
    </div>
  );
}

/** An answer in the chat: marking words saves the question and answer to the Notebook the first time. */
export function AnswerNotes({ turn, children }: { turn: ConversationTurn; children: ReactNode }) {
  const entry = useNotebookEntry(turn);
  if (!entry.available) return <>{children}</>;
  return (
    <SelectableText
      marks={entry.saved?.highlights ?? []}
      onHighlight={entry.highlight}
      onQuote={entry.quote}
    >
      {children}
    </SelectableText>
  );
}
