/* global process */
// Builds the demo notes as a Word file with the docx library this project already has. Usage: node scripts/demo-notes.mjs out.docx
import { writeFile } from 'node:fs/promises';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const out = process.argv[2];
if (!out) throw new Error('Give the output file name as the first argument.');

const FONT = 'Calibri';
const BLUE = '1F4E79';
const GREY = '595959';

/** A bullet. `lead` is a short bold label (Show, Say, Click); `text` is plain. level 1 is a sub-bullet. */
function bullet(lead, text, level = 0) {
  const runs = [];
  if (lead)
    runs.push(
      new TextRun({ text: lead + ' ', bold: true, color: lead === 'Say:' ? '2E7D32' : BLUE }),
    );
  runs.push(new TextRun({ text }));
  return new Paragraph({
    numbering: { reference: 'bullets', level },
    spacing: { after: 70 },
    children: runs,
  });
}
const say = (text) => bullet('Say:', text);
const show = (text) => bullet('Show:', text);
const click = (text) => bullet('Click:', text);
const tip = (text) => bullet('Tip:', text);
const plain = (text) => bullet('', text);
const sub = (text) => bullet('', text, 1);

function heading(text, level = HeadingLevel.HEADING_1) {
  return new Paragraph({
    heading: level,
    spacing: { before: level === HeadingLevel.HEADING_1 ? 280 : 160, after: 100 },
    children: [new TextRun({ text })],
  });
}
function note(text) {
  return new Paragraph({
    spacing: { after: 100 },
    children: [new TextRun({ text, italics: true, color: GREY })],
  });
}

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(text, width, header = false) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders,
    shading: header ? { fill: 'DCE6F1', type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    children: [new Paragraph({ children: [new TextRun({ text, bold: header })] })],
  });
}
function table(widths, rows) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map(
      (row, index) =>
        new TableRow({
          tableHeader: index === 0,
          children: row.map((text, column) => cell(text, widths[column], index === 0)),
        }),
    ),
  });
}

const children = [
  new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { after: 60 },
    children: [
      new TextRun({ text: 'KnowledgeBridge: Demo Notes', bold: true, size: 44, color: BLUE }),
    ],
  }),
  new Paragraph({
    spacing: { after: 160 },
    children: [
      new TextRun({
        text: 'For the demo person. 5 minutes. Simple words, short lines. You can do this!',
        size: 24,
        color: GREY,
      }),
    ],
  }),

  heading('1. The big picture (say this in 30 seconds)'),
  bullet(
    'What it is:',
    'KnowledgeBridge is a safe helper for company knowledge. You ask a question. It reads your own documents. It gives you an answer and shows where the answer came from.',
  ),
  bullet(
    'Why it matters:',
    'People lose hours looking for information. Normal AI chat can guess and be wrong. Ours answers from your documents and shows the proof.',
  ),
  bullet(
    'Why it is safe:',
    'Each person sees only what their group is allowed to see. Admins can lock a document, mark it as secret, and check every important action.',
  ),
  bullet(
    'How it fits the team:',
    'I show the screens people use every day. My teammates explain the parts behind the screens.',
  ),
  bullet(
    'Proof it works:',
    'More than 900 automatic checks pass: 441 on the server side and 493 on the screen side.',
  ),
  note(
    'Tip for the intro: the course brief wants each person to explain the part, why it matters, and how it fits. Do not say "I worked on". Say what the part does.',
  ),

  heading('2. Your 5-minute plan'),
  table(
    [1300, 3300, 4760],
    [
      ['Time', 'Part', 'Where you are'],
      ['0:00', 'Home page, then sign in', 'Home page, Sign in as Admin'],
      ['0:20', 'Chat page, first look', 'New Chat (the main page after login)'],
      [
        '0:40',
        'Knowledge: add, duplicate, lock, privacy',
        'Knowledge, Add knowledge, Duplicates, Privacy, Trash, Maintenance',
      ],
      ['2:20', 'Chat demo', 'Back to New Chat: ask, sources, no answer, tone'],
      [
        '3:30',
        'Quick tour, 8 seconds each',
        'Library, Notifications, Workspace, Access, AI models, Plugins, Analytics',
      ],
      ['4:30', 'Settings and the end', 'Appearance, Security, Preferences, Guide'],
    ],
  ),
  note(
    'If you are running late, skip Trash, Maintenance and Workspace first. Never skip the chat demo. It is the star.',
  ),

  heading('3. Before the meeting (2-minute check)'),
  plain('Start WSL and keep one WSL window open. The database and the search engine live there.'),
  plain(
    'Start the app the same way as your last demo. Open Analytics, then System health. Everything should look green.',
  ),
  plain('Sign in as Admin. When you add files, choose the default group that everyone can read.'),
  plain(
    'Do not add files to the engineering-only group today. Its search setup has a known problem.',
  ),
  plain(
    'Have 3 files ready (you pick the names): one PDF or Word file, one short text or Markdown note, and one copy of a file you already added.',
  ),
  plain(
    'Pick 3 questions: one a file can answer, one no file can answer, and one about the file you will lock.',
  ),
  plain('Make the browser bigger (zoom 125 percent) so everyone can read. Camera on, clear voice.'),
  plain('Close any window that shows keys, passwords or config files. Never show them.'),
  plain(
    'Practice once today. Four things are new and nobody has tried them by hand yet: the Devices tab, Duplicates, Privacy, and the extra password box.',
  ),
  tip(
    'Extra password box: some admin actions ask for your password again (changing a document level, erasing data, deleting for good). It is a safety check. Say "extra safety check" and type your password.',
  ),

  heading('4. The demo script, step by step'),

  heading('A. Home page and sign in (0:00 to 0:20)', HeadingLevel.HEADING_2),
  show('The home page, then click Sign in and enter as Admin.'),
  say('This is KnowledgeBridge. One safe place to ask questions about our company documents.'),

  heading('B. Chat page, first look (0:20 to 0:40)', HeadingLevel.HEADING_2),
  show('The big question box. Point to the AI and Search switch, the tone, and the model choice.'),
  say(
    'This is where staff ask questions. We will use it in a minute. First, how does knowledge get in?',
  ),
  click('Knowledge in the left menu.'),

  heading('C. Knowledge page (0:40 to 2:20)', HeadingLevel.HEADING_2),
  bullet(
    '1. The list.',
    'Point to title, owner and status. Point to the three filters: Find knowledge, Ingestion status, Retrieval access.',
  ),
  say('Every document is here. Status tells us if it is ready for questions.'),
  bullet(
    '2. Add knowledge.',
    'Click Add knowledge. Drop in your PDF or Word file. Choose who can read it. Save.',
  ),
  say(
    'One file in, ready in seconds. It takes TXT, PDF, Word, Markdown, JSON and CSV. We check the real file type, not only the name.',
  ),
  tip('You can also type a note instead of a file. Notes work the same way.'),
  bullet(
    '3. Duplicate warning.',
    'Add the copy of a file you already added. A box appears: "This looks like knowledge you already have".',
  ),
  say('No messy copies. We can Cancel, Keep both, or Replace the old one.'),
  sub('Click Cancel for the demo.'),
  bullet(
    '4. Lock retrieval.',
    'In the list, click Lock retrieval on one file. The label changes to Locked.',
  ),
  say(
    'Locked means the file stays here, but the AI cannot use it in answers. Like a document in a drawer.',
  ),
  bullet('5. Duplicates button.', 'Click Duplicates (top of the page).'),
  say(
    'Here we see documents with the same text, and ones that are nearly the same. It shows how alike they are, in percent.',
  ),
  sub('Click Compare. Red lines are only in the first file. Green lines are only in the second.'),
  sub(
    'Keep this one moves the other to Trash. These are fine hides the pair. Nothing is deleted without a person deciding.',
  ),
  bullet('6. Privacy button.', 'Click Privacy. Walk through the four tabs, about 10 seconds each.'),
  sub(
    'Sensitivity: mark a document Public, Internal, Confidential or Restricted. Restricted knowledge never goes to an outside AI.',
  ),
  sub('Models: say which outside AI keeps nothing it is sent.'),
  sub("People: export one person's data, or erase it."),
  sub('Audit log: check that nobody changed the history, and download it.'),
  say('Privacy is built in. Admins control which AI may see which document.'),
  bullet('7. Trash.', 'Deleted items wait here. You can restore them, or delete them for good.'),
  bullet(
    '8. Maintenance tab.',
    'Click Maintenance. One button: Re-index all documents. It rebuilds the search if something looks wrong.',
  ),
  click('New Chat in the left menu.'),

  heading('D. Chat demo (2:20 to 3:30)', HeadingLevel.HEADING_2),
  bullet('1. Ask your first question', '(one a file can answer).'),
  show('The answer, then the sources under it. Click a source to open the document.'),
  say('Every answer shows its proof. If it cannot prove it, it does not say it.'),
  bullet('2. Ask the question no file can answer.', ''),
  say('See? It says it does not know. It does not make things up.'),
  bullet('3. Ask about the locked file.', ''),
  say('The file is locked, so the AI cannot use it. The lock works.'),
  bullet('4. Quick extras (pick one or two).', ''),
  sub(
    'Switch between AI and Search. Search shows the matching passages without AI. It is also your backup if the AI is slow.',
  ),
  sub('Change the tone, or the model.'),
  sub('Type / to see the command menu: Theme, Fonts, Models, Tone, Analytics, Remind me, Help.'),
  tip(
    'If the answer is slow, talk while you wait: "It is searching our documents and checking the quotes."',
  ),

  heading('E. Quick tour of the menu (3:30 to 4:30), about 8 seconds each', HeadingLevel.HEADING_2),
  bullet(
    'Library.',
    'History, Notebook, Prompts, Sources, Collections. "Your saved chats, notes and favourite questions."',
  ),
  bullet('Notifications.', 'Notifications and Reminders. "We remind you, right in the app."'),
  bullet(
    'Workspace.',
    'Requests and Reviews. "Staff can ask for missing knowledge. Reviewers keep documents fresh."',
  ),
  bullet('Access.', 'People, Groups, Activity. "Who is in which group, and what happened."'),
  bullet(
    'AI models.',
    'Models, and Defaults and pricing. "Add an AI model. Its key is stored encrypted and never shown again."',
  ),
  bullet(
    'Plugins.',
    'GitHub, Slack, Confluence, Google Drive, Teams. "Bring knowledge from the tools people already use." Say honestly: built, and still to be tested with real company accounts.',
  ),
  bullet(
    'Analytics.',
    'Overview, Activity, Models, Employees, Chat reports, System health. "Usage, cost, problems, and a health check."',
  ),

  heading('F. Settings and the end (4:30 to 5:00)', HeadingLevel.HEADING_2),
  click('Settings at the bottom of the left menu.'),
  bullet(
    'Appearance.',
    'Eight colour themes, fonts and sizes. Click a dark theme for a fun moment.',
  ),
  bullet(
    'Security.',
    'Tabs: Overview, Sign-in, 2FA, Recovery, Devices. "Passkeys, authenticator codes and backup codes. Devices shows where you are signed in, and you can sign out any of them."',
  ),
  bullet('Preferences and Guide.', 'One sentence each.'),
  say('To finish: ask, get proof, stay safe. Thank you! Happy to answer questions.'),

  heading('5. Easy answers to likely questions'),
  bullet(
    'Does the AI make things up?',
    'It must quote your documents. If it cannot, it says it does not know.',
  ),
  bullet(
    'Who can see my document?',
    'Only the groups you choose. Locked files are hidden from the AI. Restricted files never go to an outside AI.',
  ),
  bullet(
    'What if the AI service is down?',
    'Switch to Search mode. It still finds the right passages.',
  ),
  bullet(
    'Is it finished?',
    'No. It is a working prototype. Next: a mobile app, notifications everywhere, and even better search.',
  ),
  bullet(
    'What is not proven yet?',
    'Plugins with real accounts, the live search-quality test, and a full practice run of the Windows install guide.',
  ),

  heading('6. If something goes wrong'),
  bullet('A red error box.', 'Say "let me try that again", refresh the page, continue.'),
  bullet('The AI is slow or not answering.', 'Switch to Search mode and keep going.'),
  bullet(
    'A file stays on "Processing".',
    'Skip it, use another file. Later use Maintenance, then Re-index all documents.',
  ),
  bullet(
    'The extra password box appears.',
    'It is the safety check. Type your password and continue.',
  ),
  bullet('You forgot where something is.', 'Use the left menu. Every page has the same layout.'),

  heading('7. Words to keep simple'),
  bullet('Knowledge', 'means your documents and notes.'),
  bullet('Group', 'means a team of people who can read the same documents.'),
  bullet('Lock retrieval', 'means hide a file from the AI, but keep it editable.'),
  bullet('Source or citation', 'means the proof under an answer.'),
  bullet('Index', 'means making a document searchable.'),
  bullet(
    'Restricted',
    'means the most secret level. Only a model that runs inside our own system can see it.',
  ),
];

const doc = new Document({
  creator: 'KnowledgeBridge team',
  title: 'KnowledgeBridge Demo Notes',
  styles: {
    default: { document: { run: { font: FONT, size: 24 } } },
    paragraphStyles: [
      {
        id: 'Heading1',
        name: 'Heading 1',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: FONT, size: 32, bold: true, color: BLUE },
        paragraph: { outlineLevel: 0 },
      },
      {
        id: 'Heading2',
        name: 'Heading 2',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: FONT, size: 27, bold: true, color: '2E75B6' },
        paragraph: { outlineLevel: 1 },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'bullets',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '•',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 540, hanging: 270 } } },
          },
          {
            level: 1,
            format: LevelFormat.BULLET,
            text: '–',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 1080, hanging: 270 } } },
          },
        ],
      },
    ],
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
        },
      },
      children,
    },
  ],
});

await writeFile(out, await Packer.toBuffer(doc));
process.stdout.write(`Saved ${out}\n`);
