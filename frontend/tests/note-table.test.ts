import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import {
  moveTableBlock,
  moveTableColumn,
  moveTableRow,
  tablePosition,
} from '../src/features/library/NoteExtras';
import { htmlToMarkdown, noteText } from '../src/domain/noteText';

const html =
  '<p>Intro</p><table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr><tr><td><p>3</p></td><td><p>4</p></td></tr></tbody></table><p>Outro</p>';
function make() {
  const editor = new Editor({
    extensions: [StarterKit, Table, TableRow, TableHeader, TableCell],
    content: html,
  });
  // put the cursor in the cell that holds "1"
  let at = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === '1') at = pos;
  });
  editor.commands.setTextSelection(at);
  return editor;
}
const rows = (editor: Editor) =>
  [...new DOMParser().parseFromString(editor.getHTML(), 'text/html').querySelectorAll('tr')].map(
    (row) => [...row.children].map((cell) => cell.textContent).join(','),
  );

describe('tables in notes', () => {
  it('knows where the cursor is and moves rows', () => {
    const editor = make();
    expect(tablePosition(editor)).toEqual({ row: 1, column: 0 });
    expect(moveTableRow(editor, 1, 2)).toBe(true);
    expect(rows(editor)).toEqual(['A,B', '3,4', '1,2']);
    expect(moveTableRow(editor, 1, 5)).toBe(false);
  });
  it('moves columns', () => {
    const editor = make();
    expect(moveTableColumn(editor, 0, 1)).toBe(true);
    expect(rows(editor)).toEqual(['B,A', '2,1', '4,3']);
  });
  it('moves the whole table up and down among the other blocks', () => {
    const editor = make();
    expect(moveTableBlock(editor, 1)).toBe(true);
    expect(editor.getHTML().indexOf('Outro')).toBeLessThan(editor.getHTML().indexOf('<table'));
    expect(moveTableBlock(editor, -1)).toBe(true);
    expect(editor.getHTML().indexOf('Intro')).toBeLessThan(editor.getHTML().indexOf('<table'));
    expect(moveTableBlock(editor, -1)).toBe(true);
    expect(editor.getHTML().indexOf('<table')).toBeLessThan(editor.getHTML().indexOf('Intro'));
    expect(moveTableBlock(editor, -1)).toBe(false);
  });
  it('exports a table as Markdown and plain text', () => {
    const editor = make();
    expect(htmlToMarkdown(editor.getHTML())).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(noteText(editor.getHTML())).toContain('Intro');
  });
});
