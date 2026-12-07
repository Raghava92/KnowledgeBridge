import { Presence } from '../../motion/Presence';
import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import { TextAlign } from '@tiptap/extension-text-align';
import { Highlight } from '@tiptap/extension-highlight';
import { Placeholder } from '@tiptap/extension-placeholder';
import {
  ArrowRedo20Regular,
  ArrowUndo20Regular,
  Code20Regular,
  Highlight20Regular,
  Link20Regular,
  Table20Regular,
  TaskListSquareLtr20Regular,
  TextAlignCenter20Regular,
  TextAlignLeft20Regular,
  TextAlignRight20Regular,
  TextBold20Regular,
  TextBulletListLtr20Regular,
  TextItalic20Regular,
  TextNumberListLtr20Regular,
  TextQuote20Regular,
  TextStrikethrough20Regular,
  TextUnderline20Regular,
  LineHorizontal120Regular,
  CodeBlock20Regular,
} from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { noteHtml } from '../../domain/noteHtml';
import { parseReminder } from '../../domain/reminderCommand';
import { MAX_REMINDER_DAYS, resolveMoment } from '../../domain/reminderWhen';
import { LinkCard, TableHandles, TablePicker } from './NoteExtras';

type Tool = {
  title: string;
  icon: ReactNode;
  active?: boolean;
  disabled?: boolean;
  run: () => void;
};

function Group({ label, tools }: { label: string; tools: Tool[] }) {
  return (
    <div className="note-tools-group" role="group" aria-label={label}>
      {tools.map((tool) => (
        <Button
          key={tool.title}
          type="button"
          iconOnly
          variant="ghost"
          className="note-tool"
          title={tool.title}
          aria-pressed={tool.active ?? false}
          disabled={tool.disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={tool.run}
        >
          {tool.icon}
        </Button>
      ))}
    </div>
  );
}

function Toolbar({
  editor,
  extra,
  onTable,
}: {
  editor: Editor;
  extra?: ReactNode;
  onTable: () => void;
}) {
  const chain = () => editor.chain().focus();
  const heading = editor.isActive('heading', { level: 1 })
    ? 'h1'
    : editor.isActive('heading', { level: 2 })
      ? 'h2'
      : editor.isActive('heading', { level: 3 })
        ? 'h3'
        : 'p';
  const inTable = editor.isActive('table');
  const link = () => {
    const previous = (editor.getAttributes('link') as { href?: string }).href ?? '';
    const url = window.prompt('Link address (leave empty to remove the link)', previous);
    if (url === null) return;
    if (url.trim() === '') chain().extendMarkRange('link').unsetLink().run();
    else
      chain()
        .extendMarkRange('link')
        .setLink({
          href: /^(https?:|mailto:|tel:|#|\/)/i.test(url.trim())
            ? url.trim()
            : 'https://' + url.trim(),
        })
        .run();
  };
  return (
    <div className="note-toolbar" role="toolbar" aria-label="Formatting">
      <Select
        compact
        label="Text style"
        value={heading}
        options={[
          { value: 'p', label: 'Text' },
          { value: 'h1', label: 'Heading 1' },
          { value: 'h2', label: 'Heading 2' },
          { value: 'h3', label: 'Heading 3' },
        ]}
        onChange={(value) => {
          if (value === 'p') chain().setParagraph().run();
          else
            chain()
              .toggleHeading({ level: value === 'h1' ? 1 : value === 'h2' ? 2 : 3 })
              .run();
        }}
      />
      <Group
        label="Text"
        tools={[
          {
            title: 'Bold (Ctrl+B)',
            icon: <TextBold20Regular aria-hidden="true" />,
            active: editor.isActive('bold'),
            run: () => chain().toggleBold().run(),
          },
          {
            title: 'Italic (Ctrl+I)',
            icon: <TextItalic20Regular aria-hidden="true" />,
            active: editor.isActive('italic'),
            run: () => chain().toggleItalic().run(),
          },
          {
            title: 'Underline (Ctrl+U)',
            icon: <TextUnderline20Regular aria-hidden="true" />,
            active: editor.isActive('underline'),
            run: () => chain().toggleUnderline().run(),
          },
          {
            title: 'Strikethrough',
            icon: <TextStrikethrough20Regular aria-hidden="true" />,
            active: editor.isActive('strike'),
            run: () => chain().toggleStrike().run(),
          },
          {
            title: 'Highlight',
            icon: <Highlight20Regular aria-hidden="true" />,
            active: editor.isActive('highlight'),
            run: () => chain().toggleHighlight().run(),
          },
          {
            title: 'Code',
            icon: <Code20Regular aria-hidden="true" />,
            active: editor.isActive('code'),
            run: () => chain().toggleCode().run(),
          },
          {
            title: 'Link',
            icon: <Link20Regular aria-hidden="true" />,
            active: editor.isActive('link'),
            run: link,
          },
        ]}
      />
      <Group
        label="Lists"
        tools={[
          {
            title: 'Bulleted list',
            icon: <TextBulletListLtr20Regular aria-hidden="true" />,
            active: editor.isActive('bulletList'),
            run: () => chain().toggleBulletList().run(),
          },
          {
            title: 'Numbered list',
            icon: <TextNumberListLtr20Regular aria-hidden="true" />,
            active: editor.isActive('orderedList'),
            run: () => chain().toggleOrderedList().run(),
          },
          {
            title: 'To-do list',
            icon: <TaskListSquareLtr20Regular aria-hidden="true" />,
            active: editor.isActive('taskList'),
            run: () => chain().toggleTaskList().run(),
          },
        ]}
      />
      <Group
        label="Alignment"
        tools={[
          {
            title: 'Align left',
            icon: <TextAlignLeft20Regular aria-hidden="true" />,
            active: editor.isActive({ textAlign: 'left' }),
            run: () => chain().setTextAlign('left').run(),
          },
          {
            title: 'Align centre',
            icon: <TextAlignCenter20Regular aria-hidden="true" />,
            active: editor.isActive({ textAlign: 'center' }),
            run: () => chain().setTextAlign('center').run(),
          },
          {
            title: 'Align right',
            icon: <TextAlignRight20Regular aria-hidden="true" />,
            active: editor.isActive({ textAlign: 'right' }),
            run: () => chain().setTextAlign('right').run(),
          },
        ]}
      />
      <Group
        label="Insert"
        tools={[
          {
            title: 'Table (choose its size)',
            icon: <Table20Regular aria-hidden="true" />,
            active: inTable,
            disabled: inTable,
            run: onTable,
          },
          {
            title: 'Quote',
            icon: <TextQuote20Regular aria-hidden="true" />,
            active: editor.isActive('blockquote'),
            run: () => chain().toggleBlockquote().run(),
          },
          {
            title: 'Code block',
            icon: <CodeBlock20Regular aria-hidden="true" />,
            active: editor.isActive('codeBlock'),
            run: () => chain().toggleCodeBlock().run(),
          },
          {
            title: 'Divider',
            icon: <LineHorizontal120Regular aria-hidden="true" />,
            run: () => chain().setHorizontalRule().run(),
          },
        ]}
      />
      <Group
        label="History"
        tools={[
          {
            title: 'Undo (Ctrl+Z)',
            icon: <ArrowUndo20Regular aria-hidden="true" />,
            disabled: !editor.can().undo(),
            run: () => chain().undo().run(),
          },
          {
            title: 'Redo (Ctrl+Shift+Z)',
            icon: <ArrowRedo20Regular aria-hidden="true" />,
            disabled: !editor.can().redo(),
            run: () => chain().redo().run(),
          },
        ]}
      />
      {extra}
    </div>
  );
}

/**
 * A note you write the way you read it: a toolbar with tooltips for headings, bold, lists, to-dos, alignment, tables, quotes and
 * code. Nothing has to be typed as code; typing "- " or "# " still works as a shortcut. The note is kept as HTML.
 */
export function NoteEditor({
  content,
  onChange,
  editorRef,
  extra,
  onRemindText,
}: {
  content: string;
  onChange: (html: string) => void;
  editorRef?: MutableRefObject<Editor | null>;
  extra?: ReactNode;
  onRemindText?: (message: string, seconds: number) => void;
}) {
  const remindText = useRef(onRemindText);
  remindText.current = onRemindText;
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, protocols: ['mailto', 'tel'] },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: 'Start writing, or use the toolbar above…' }),
    ],
    content: noteHtml(content),
    editorProps: {
      attributes: {
        class: 'rich-document note-body',
        'aria-label': 'Note',
        role: 'textbox',
        'aria-multiline': 'true',
      },
      // Typing /rem "task" 5 min and pressing Enter sets a reminder for this note and removes the line.
      handleKeyDown: (view, event) => {
        if (event.key !== 'Enter' || event.shiftKey || !remindText.current) return false;
        const { $from } = view.state.selection;
        const command = parseReminder($from.parent.textContent);
        if (!command || !command.message || command.open) return false;
        // A typed date means that day at 9:00; the bell menu has the calendar for other times.
        const moment = resolveMoment(command);
        const seconds = moment === null ? null : Math.round((moment - Date.now()) / 1000);
        if (seconds === null || seconds < 5 || seconds > MAX_REMINDER_DAYS * 86_400) return false;
        const message = command.message;
        const from = $from.start();
        view.dispatch(view.state.tr.delete(from, $from.end()));
        remindText.current(message, seconds);
        return true;
      },
    },
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor: current }) => {
      onChange(current.isEmpty ? '' : current.getHTML());
    },
  });
  useEffect(() => {
    if (editorRef) editorRef.current = editor;
    return () => {
      if (editorRef) editorRef.current = null;
    };
  }, [editor, editorRef]);
  const shell = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState(false);
  const [hovered, setHovered] = useState<{
    element: HTMLAnchorElement;
    x: number;
    y: number;
  } | null>(null);
  const leave = useRef(0);
  const holdCard = () => window.clearTimeout(leave.current);
  const dropCard = () => {
    window.clearTimeout(leave.current);
    leave.current = window.setTimeout(() => setHovered(null), 320);
  };
  if (!editor) return <div className="note-editor-shell" aria-busy="true" />;
  return (
    <div
      className="note-editor-shell"
      ref={shell}
      onMouseOver={(event) => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (!(link instanceof HTMLAnchorElement) || !link.closest('.note-body')) return;
        holdCard();
        const box = link.getBoundingClientRect();
        setHovered({ element: link, x: box.left, y: box.bottom + 6 });
      }}
      onMouseOut={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) dropCard();
      }}
      onClick={(event) => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (link instanceof HTMLAnchorElement && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          window.open(link.href, '_blank', 'noopener,noreferrer');
        }
      }}
    >
      <Toolbar editor={editor} extra={extra} onTable={() => setPicker((value) => !value)} />
      <Presence>
        {picker && (
          <TablePicker
            key="table"
            onClose={() => setPicker(false)}
            onPick={(rows, columns) => {
              setPicker(false);
              // A table always goes between top-level blocks, never inside a list item or a quote.
              const { $from } = editor.state.selection;
              const emptyLine =
                $from.depth === 1 &&
                $from.parent.type.name === 'paragraph' &&
                $from.parent.content.size === 0;
              if (emptyLine)
                editor
                  .chain()
                  .focus()
                  .insertTable({ rows, cols: columns, withHeaderRow: true })
                  .run();
              else {
                const at = $from.after(1);
                editor
                  .chain()
                  .focus()
                  .insertContentAt(at, { type: 'paragraph' })
                  .setTextSelection(at + 1)
                  .insertTable({ rows, cols: columns, withHeaderRow: true })
                  .run();
              }
            }}
          />
        )}
      </Presence>
      <EditorContent editor={editor} />
      <TableHandles editor={editor} shell={shell} />
      {hovered && (
        <LinkCard editor={editor} target={hovered} onEnter={holdCard} onLeave={dropCard} />
      )}
    </div>
  );
}
