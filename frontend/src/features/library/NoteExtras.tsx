import { MotionPopup } from '../../motion/MotionPopup';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { findParentNode } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import { Button } from '../../components/primitives';

/** Moves one row of the table around the cursor to a new place. */
export function moveTableRow(editor: Editor, from: number, to: number): boolean {
  const { state, view } = editor;
  const found = findParentNode((node) => node.type.name === 'table')(state.selection);
  if (!found || from === to) return false;
  const rows: PMNode[] = [];
  found.node.forEach((row) => rows.push(row));
  if (from < 0 || to < 0 || from >= rows.length || to >= rows.length) return false;
  const [moved] = rows.splice(from, 1);
  rows.splice(to, 0, moved!);
  const table = found.node.type.create(found.node.attrs, rows, found.node.marks);
  view.dispatch(state.tr.replaceWith(found.pos, found.pos + found.node.nodeSize, table));
  return true;
}

/** Moves one column of the table around the cursor to a new place. */
export function moveTableColumn(editor: Editor, from: number, to: number): boolean {
  const { state, view } = editor;
  const found = findParentNode((node) => node.type.name === 'table')(state.selection);
  if (!found || from === to) return false;
  const rows: PMNode[] = [];
  found.node.forEach((row) => {
    const cells: PMNode[] = [];
    row.forEach((cell) => cells.push(cell));
    if (from < cells.length && to < cells.length) {
      const [moved] = cells.splice(from, 1);
      cells.splice(to, 0, moved!);
    }
    rows.push(row.type.create(row.attrs, cells, row.marks));
  });
  const table = found.node.type.create(found.node.attrs, rows, found.node.marks);
  view.dispatch(state.tr.replaceWith(found.pos, found.pos + found.node.nodeSize, table));
  return true;
}

/** Moves the whole table one block up or down among the paragraphs, lists and tables around it. */
export function moveTableBlock(editor: Editor, direction: -1 | 1): boolean {
  const { state, view } = editor;
  const found = findParentNode((node) => node.type.name === 'table')(state.selection);
  if (!found) return false;
  const $pos = state.doc.resolve(found.pos);
  const parent = $pos.parent;
  const target = $pos.index() + direction;
  if (target < 0 || target >= parent.childCount) return false;
  const sibling = parent.child(target);
  const start = direction < 0 ? found.pos - sibling.nodeSize : found.pos;
  const end =
    direction < 0
      ? found.pos + found.node.nodeSize
      : found.pos + found.node.nodeSize + sibling.nodeSize;
  const swapped = direction < 0 ? [found.node, sibling] : [sibling, found.node];
  const tr = state.tr.replaceWith(start, end, swapped);
  // keep the cursor inside the table, so it can be moved again
  const moved = direction < 0 ? start : start + sibling.nodeSize;
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(moved + 1, tr.doc.content.size))));
  view.dispatch(tr);
  return true;
}

/** The index of the row and the column the cursor is in. */
export function tablePosition(editor: Editor): { row: number; column: number } | null {
  const { $from } = editor.state.selection;
  let row = -1;
  let column = -1;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'tableCell' || name === 'tableHeader') column = $from.index(depth - 1);
    if (name === 'tableRow') row = $from.index(depth - 1);
  }
  return row >= 0 && column >= 0 ? { row, column } : null;
}

/** Choose how big the new table is by pointing at a grid. */
export function TablePicker({
  onPick,
  onClose,
}: {
  onPick: (rows: number, columns: number) => void;
  onClose: () => void;
}) {
  const [hover, setHover] = useState({ rows: 3, columns: 3 });
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      if (event.target instanceof Node && !holder.current?.contains(event.target)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  return (
    <MotionPopup
      className="table-picker"
      ref={holder}
      role="dialog"
      aria-label="Insert a table"
      style={{ left: 12, top: 56 }}
    >
      <div className="table-picker-grid">
        {Array.from({ length: 64 }, (_, index) => {
          const row = Math.floor(index / 8) + 1;
          const column = (index % 8) + 1;
          return (
            <button
              key={index}
              type="button"
              aria-label={row + ' rows by ' + column + ' columns'}
              data-on={row <= hover.rows && column <= hover.columns}
              onMouseEnter={() => setHover({ rows: row, columns: column })}
              onFocus={() => setHover({ rows: row, columns: column })}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(row, column)}
            />
          );
        })}
      </div>
      <small>
        {hover.rows} × {hover.columns} table
      </small>
    </MotionPopup>
  );
}

type Layout = {
  left: number;
  top: number;
  width: number;
  height: number;
  rows: Array<{ top: number; height: number }>;
  columns: Array<{ left: number; width: number }>;
};

/** Grips along the table's edges: drag a row or a column to move it, and + at the end to add one. */
export function TableHandles({
  editor,
  shell,
}: {
  editor: Editor;
  shell: RefObject<HTMLDivElement | null>;
}) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [drag, setDrag] = useState<{ kind: 'row' | 'column'; from: number; over: number } | null>(
    null,
  );
  useEffect(() => {
    const measure = () => {
      const holder = shell.current;
      if (!holder || !editor.isActive('table')) {
        setLayout(null);
        return;
      }
      let node: Node | null = editor.view.domAtPos(editor.state.selection.from).node;
      while (node && !(node instanceof HTMLTableElement)) node = node.parentNode;
      if (!(node instanceof HTMLTableElement)) {
        setLayout(null);
        return;
      }
      const base = holder.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const rows = [...node.rows].map((row) => {
        const rect = row.getBoundingClientRect();
        return { top: rect.top - base.top, height: rect.height };
      });
      const columns = [...(node.rows[0]?.cells ?? [])].map((cell) => {
        const rect = cell.getBoundingClientRect();
        return { left: rect.left - base.left, width: rect.width };
      });
      setLayout({
        left: box.left - base.left,
        top: box.top - base.top,
        width: box.width,
        height: box.height,
        rows,
        columns,
      });
    };
    measure();
    editor.on('transaction', measure);
    editor.on('selectionUpdate', measure);
    window.addEventListener('resize', measure);
    return () => {
      editor.off('transaction', measure);
      editor.off('selectionUpdate', measure);
      window.removeEventListener('resize', measure);
    };
  }, [editor, shell]);
  if (!layout) return null;
  const drop = () => {
    if (drag) {
      if (drag.kind === 'row') moveTableRow(editor, drag.from, drag.over);
      else moveTableColumn(editor, drag.from, drag.over);
    }
    setDrag(null);
  };
  return (
    <>
      {layout.rows.map((row, index) => (
        <button
          key={'r' + index}
          type="button"
          className="table-grip"
          draggable
          data-over={drag?.kind === 'row' && drag.over === index}
          aria-label={'Move row ' + (index + 1) + ' (drag, or use the arrows in the toolbar)'}
          title="Drag to move this row"
          style={{ left: Math.max(2, layout.left - 24), top: row.top + row.height / 2 - 10 }}
          onMouseDown={(event) => event.preventDefault()}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', 'row');
            setDrag({ kind: 'row', from: index, over: index });
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (drag?.kind === 'row') setDrag({ ...drag, over: index });
          }}
          onDrop={(event) => {
            event.preventDefault();
            drop();
          }}
          onDragEnd={() => setDrag(null)}
        >
          ⋮
        </button>
      ))}
      {layout.columns.map((column, index) => (
        <button
          key={'c' + index}
          type="button"
          className="table-grip"
          draggable
          data-over={drag?.kind === 'column' && drag.over === index}
          aria-label={'Move column ' + (index + 1) + ' (drag, or use the arrows in the toolbar)'}
          title="Drag to move this column"
          style={{ left: column.left + column.width / 2 - 10, top: Math.max(2, layout.top - 24) }}
          onMouseDown={(event) => event.preventDefault()}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', 'column');
            setDrag({ kind: 'column', from: index, over: index });
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (drag?.kind === 'column') setDrag({ ...drag, over: index });
          }}
          onDrop={(event) => {
            event.preventDefault();
            drop();
          }}
          onDragEnd={() => setDrag(null)}
        >
          ⋯
        </button>
      ))}
      <button
        type="button"
        className="table-add"
        title="Add a row"
        aria-label="Add a row at the end"
        style={{ left: layout.left, top: layout.top + layout.height + 4 }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          editor.chain().focus().addRowAfter().run();
        }}
      >
        +
      </button>
      <span
        className="table-bar"
        role="group"
        aria-label="Table"
        style={{ left: layout.left + 30, top: layout.top + layout.height + 4 }}
      >
        <button
          type="button"
          title="Move the table up"
          aria-label="Move the table up"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            moveTableBlock(editor, -1);
          }}
        >
          ▲
        </button>
        <button
          type="button"
          title="Move the table down"
          aria-label="Move the table down"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            moveTableBlock(editor, 1);
          }}
        >
          ▼
        </button>
        <button
          type="button"
          title="Delete the table"
          aria-label="Delete the table"
          className="table-bar-delete"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            editor.chain().focus().deleteTable().run();
          }}
        >
          ✕
        </button>
      </span>
      <button
        type="button"
        className="table-add"
        title="Add a column"
        aria-label="Add a column at the end"
        style={{ left: layout.left + layout.width + 4, top: layout.top }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          editor.chain().focus().addColumnAfter().run();
        }}
      >
        +
      </button>
    </>
  );
}

/** Shown while the pointer rests on a link: its text and address, with Open, Copy, Edit and Remove. */
export function LinkCard({
  editor,
  target,
  onEnter,
  onLeave,
}: {
  editor: Editor;
  target: { element: HTMLAnchorElement; x: number; y: number };
  onEnter: () => void;
  onLeave: () => void;
}) {
  const href = target.element.getAttribute('href') ?? '';
  const text = (target.element.textContent ?? '').trim();
  let host = '';
  try {
    host = new URL(href, window.location.href).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  const select = () => {
    const at = editor.view.posAtDOM(target.element, 0);
    editor
      .chain()
      .focus()
      .setTextSelection(at + 1)
      .extendMarkRange('link');
  };
  const edit = () => {
    const next = window.prompt('Link address', href);
    if (next === null) return;
    select();
    if (next.trim() === '') editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({
          href: /^(https?:|mailto:|tel:|#|\/)/i.test(next.trim())
            ? next.trim()
            : 'https://' + next.trim(),
        })
        .run();
    onLeave();
  };
  return (
    <div
      className="link-card"
      role="group"
      aria-label="Link"
      style={{ left: Math.min(target.x, window.innerWidth - 360), top: target.y }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <strong>{text || href}</strong>
      {host && <span className="link-host">{host}</span>}
      <span className="link-url">{href}</span>
      <div className="link-card-actions">
        <a className="button button-primary" href={href} target="_blank" rel="noopener noreferrer">
          Open link
        </a>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(href);
          }}
        >
          Copy
        </Button>
        <Button variant="secondary" onClick={edit}>
          Edit
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            select();
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
            onLeave();
          }}
        >
          Remove
        </Button>
      </div>
    </div>
  );
}
