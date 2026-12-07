// Builds the Word versions of the two guides from their Markdown sources, so the Markdown stays the one place to edit:
//   docs/SETUP.md       -> docs/KnowledgeBridge_Setup_Guide.docx
//   docs/USER_MANUAL.md -> docs/KnowledgeBridge_Complete_User_Manual.docx
// The layout is plain on purpose: black text in Calibri, numbered headings, commands in grey code boxes (never in
// tables), and tables only with thin grey lines.
// Run from the repository root: node tools/docs/build-guides.mjs
// The Word files in docs/ are edited by hand and are the approved versions, so an existing file is never replaced:
// the build stops and names it. Add --force to replace them, or --out <folder> to write fresh copies elsewhere.
// Screenshots are embedded at full sharpness. Each Mermaid flowchart is drawn as a picture by tools/docs/diagram.html in
// a headless browser (no download needed) and saved to docs/screenshots/diagrams/. Links inside a guide become working
// links to its headings; links to other files keep their text.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const docsDir = join(root, 'docs');
const diagramDir = join(docsDir, 'screenshots', 'diagrams');
const require = createRequire(join(root, 'frontend', 'package.json'));
const { marked } = require('marked');
const { chromium } = require('@playwright/test');
const d = require('docx');

const INK = '000000';
const LINE = 'A6A6A6';
const SOFT = 'F2F2F2';
const FONT = 'Calibri';
const CODE_FONT = 'Consolas';
const MAX_IMAGE_WIDTH = 620;
const MAX_IMAGE_HEIGHT = 760;
const args = process.argv.slice(2);
const force = args.includes('--force');
const outIndex = args.indexOf('--out');
const outDir = outIndex >= 0 && args[outIndex + 1] ? resolve(args[outIndex + 1]) : docsDir;
const GUIDES = [
  { source: 'SETUP.md', target: 'KnowledgeBridge_Setup_Guide.docx', short: 'Setup Guide', slug: 'setup' },
  { source: 'USER_MANUAL.md', target: 'KnowledgeBridge_Complete_User_Manual.docx', short: 'User Manual', slug: 'manual' },
];

/** The anchor GitHub gives a heading, so "#a-choose-your-path" links keep working in Word. */
function slugOf(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** A Word bookmark name for a GitHub anchor (letters, digits and underscores, starting with a letter, at most 40). */
function bookmarkOf(slug) {
  return ('h_' + slug.replace(/[^A-Za-z0-9]/g, '_')).slice(0, 40);
}

/** Width and height of a PNG, read from its header. */
function pngSize(bytes) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Plain text of a heading or cell, without Markdown marks. */
function plainText(tokens) {
  return (tokens ?? []).map((t) => (t.tokens ? plainText(t.tokens) : (t.text ?? ''))).join('');
}

/** Turns the inline tokens of one paragraph or cell into Word runs and links. */
function runsOf(tokens, style = {}) {
  const out = [];
  for (const t of tokens ?? []) {
    if (t.type === 'strong') out.push(...runsOf(t.tokens, { ...style, bold: true }));
    else if (t.type === 'em') out.push(...runsOf(t.tokens, { ...style, italics: true }));
    else if (t.type === 'del') out.push(...runsOf(t.tokens, { ...style, strike: true }));
    else if (t.type === 'codespan')
      out.push(new d.TextRun({ ...style, text: decode(t.text), font: CODE_FONT, shading: codeShade() }));
    else if (t.type === 'br') out.push(new d.TextRun({ break: 1 }));
    else if (t.type === 'link') out.push(linkOf(t, style));
    else if (t.type === 'image') continue;
    else if (t.tokens) out.push(...runsOf(t.tokens, style));
    else out.push(new d.TextRun({ ...style, text: decode(t.text ?? t.raw ?? '') }));
  }
  return out;
}

/** Light grey behind inline code. */
function codeShade() {
  return { type: d.ShadingType.CLEAR, color: 'auto', fill: SOFT };
}

/** Undoes the HTML escaping marked applies to text. */
function decode(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** A link, in black and underlined: a heading in this guide, a web page, or (for another file) just its text. */
function linkOf(token, style) {
  const children = runsOf(token.tokens, { ...style, underline: {} });
  if (token.href.startsWith('#')) return new d.InternalHyperlink({ anchor: bookmarkOf(token.href.slice(1)), children });
  if (/^https?:/.test(token.href)) return new d.ExternalHyperlink({ link: token.href, children });
  return new d.TextRun({ ...style, bold: true, text: plainText(token.tokens) });
}

/** A heading with a bookmark, so the contents and cross-references can jump to it. Parts start on a new page. */
function headingOf(token) {
  const text = decode(plainText(token.tokens));
  const levels = [
    d.HeadingLevel.HEADING_1,
    d.HeadingLevel.HEADING_2,
    d.HeadingLevel.HEADING_3,
    d.HeadingLevel.HEADING_4,
  ];
  return new d.Paragraph({
    heading: levels[Math.min(token.depth, 4) - 1],
    pageBreakBefore: token.depth === 1,
    keepNext: true,
    children: [new d.Bookmark({ id: bookmarkOf(slugOf(text)), children: [new d.TextRun(text)] })],
  });
}

/** Smaller JPEG copies of large screenshots, by file path, made by shrinkImages. */
const smaller = new Map();
const PRINT_WIDTH = 1950;

/**
 * Makes a copy of every screenshot wider than PRINT_WIDTH pixels at that width (about 300 dots per inch across the
 * page) as a 92% JPEG, so the Word files stay small while text stays sharp. The browser's high-quality scaling does
 * the work; the blurred backgrounds of the screens compress far better as JPEG than as PNG.
 */
async function shrinkImages(browser, tokens) {
  const files = [];
  marked.walkTokens(tokens, (t) => {
    if (t.type === 'image') files.push(join(docsDir, decodeURI(t.href)));
  });
  const page = await browser.newPage();
  for (const file of files) {
    const bytes = readFileSync(file);
    if (smaller.has(file) || pngSize(bytes).width <= PRINT_WIDTH) continue;
    const url = 'data:image/png;base64,' + bytes.toString('base64');
    const out = await page.evaluate(
      async ([src, width]) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round((img.naturalHeight * width) / img.naturalWidth);
        const g = canvas.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
      },
      [url, PRINT_WIDTH],
    );
    smaller.set(file, Buffer.from(out, 'base64'));
  }
  await page.close();
}

/** A centred picture, scaled to the page width, with its alternative text as a caption. */
function pictureOf(file, caption, scale = 1) {
  const original = readFileSync(file);
  const jpeg = smaller.get(file);
  const size = pngSize(original);
  const fit = Math.min(MAX_IMAGE_WIDTH / (size.width * scale), MAX_IMAGE_HEIGHT / (size.height * scale), 1);
  const width = Math.round(size.width * scale * fit);
  const height = Math.round(size.height * scale * fit);
  const out = [
    new d.Paragraph({
      alignment: d.AlignmentType.CENTER,
      keepNext: Boolean(caption),
      spacing: { before: 120, after: caption ? 40 : 160 },
      children: [
        new d.ImageRun({
          type: jpeg ? 'jpg' : 'png',
          data: jpeg ?? original,
          transformation: { width, height },
          altText: { name: caption, description: caption, title: caption },
        }),
      ],
    }),
  ];
  if (caption)
    out.push(
      new d.Paragraph({
        alignment: d.AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [new d.TextRun({ text: caption, italics: true, size: 18 })],
      }),
    );
  return out;
}

/** A paragraph, or a picture when the paragraph holds only an image. */
function paragraphOf(token, ctx) {
  const images = token.tokens.filter((t) => t.type === 'image');
  if (images.length && token.tokens.every((t) => t.type === 'image' || !t.raw.trim()))
    return images.flatMap((img) => pictureOf(join(docsDir, decodeURI(img.href)), img.text, 0.5));
  // A line that ends with a colon ("Windows:") introduces the block after it, so it never ends a page on its own.
  const introduces = /:\s*$/.test(plainText(token.tokens));
  return [
    new d.Paragraph({
      spacing: { after: 160 },
      keepNext: introduces,
      indent: ctx.indent,
      children: runsOf(token.tokens),
    }),
  ];
}

/**
 * A code block as a grey box: one paragraph per line in Consolas, with a shared border and shading, so Word shows one
 * box that can be copied line by line. Inside a list it lines up with the list text.
 */
function codeOf(token, ctx) {
  const border = { style: d.BorderStyle.SINGLE, size: 4, color: LINE, space: 4 };
  const left = (ctx.indent?.left ?? 0) + 120;
  const lines = token.text.split('\n');
  return lines.map(
    (line, i) =>
      new d.Paragraph({
        keepLines: true,
        keepNext: i < lines.length - 1,
        indent: { left, right: 120 },
        spacing: { before: i === 0 ? 80 : 0, after: i === lines.length - 1 ? 200 : 0, line: 240 },
        shading: codeShade(),
        border: { top: border, bottom: border, left: border, right: border },
        children: [new d.TextRun({ text: line || ' ', font: CODE_FONT, size: 19 })],
      }),
  );
}

/** Even padding inside a table cell, in twentieths of a point. */
function cellMargins(size) {
  return { top: size / 2, bottom: size / 2, left: size, right: size };
}

/** Column widths in proportion to their longest text, so short columns stay narrow. */
function columnWidths(token) {
  const rows = [token.header, ...token.rows];
  const weight = token.header.map((_, c) =>
    Math.min(60, Math.max(8, ...rows.map((r) => plainText(r[c]?.tokens).length))),
  );
  const total = weight.reduce((a, b) => a + b, 0);
  return weight.map((w) => Math.round((9360 * w) / total));
}

/** A table with a shaded header row that repeats on each page. */
function tableOf(token) {
  const widths = columnWidths(token);
  const border = { style: d.BorderStyle.SINGLE, size: 4, color: LINE };
  const cell = (c, i, head) =>
    new d.TableCell({
      width: { size: widths[i], type: d.WidthType.DXA },
      margins: cellMargins(100),
      children: [
        new d.Paragraph({ spacing: { after: 0 }, children: runsOf(c.tokens, { size: 20, bold: head || undefined }) }),
      ],
    });
  return [
    new d.Table({
      width: { size: 9360, type: d.WidthType.DXA },
      columnWidths: widths,
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border,
      },
      rows: [
        new d.TableRow({ tableHeader: true, cantSplit: true, children: token.header.map((c, i) => cell(c, i, true)) }),
        ...token.rows.map((r) => new d.TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false)) })),
      ],
    }),
    new d.Paragraph({ spacing: { after: 120 }, children: [] }),
  ];
}

/** A list: bullets use Word's bullets; numbers are written out so a list that starts at 5 shows 5. */
function listOf(token, ctx, level = 0) {
  const out = [];
  token.items.forEach((item, i) => {
    const [first, ...rest] = item.tokens;
    const marker = token.ordered ? `${(token.start || 1) + i}.\t` : '';
    const indent = { left: 400 * (level + 1), hanging: 300 };
    const runs = [new d.TextRun(marker), ...runsOf(first?.tokens ?? [])];
    out.push(
      new d.Paragraph({
        spacing: { after: 100 },
        ...(token.ordered
          ? { indent, tabStops: [{ type: d.TabStopType.LEFT, position: indent.left }] }
          : { bullet: { level } }),
        children: runs,
      }),
    );
    for (const block of rest)
      out.push(
        ...(block.type === 'list'
          ? listOf(block, ctx, level + 1)
          : blockOf(block, { ...ctx, indent: { left: 400 * (level + 1) } })),
      );
  });
  return out;
}

/** A note in a quote: indented, with a line on the left. */
function quoteOf(token, ctx) {
  return token.tokens.flatMap((t) =>
    t.type === 'paragraph'
      ? [
          new d.Paragraph({
            spacing: { after: 140 },
            indent: { left: 280 },
            border: { left: { style: d.BorderStyle.SINGLE, size: 18, color: LINE, space: 10 } },
            children: runsOf(t.tokens),
          }),
        ]
      : blockOf(t, ctx),
  );
}

/** One Markdown block as Word paragraphs and tables. */
function blockOf(token, ctx) {
  switch (token.type) {
    case 'heading':
      return [headingOf(token)];
    case 'paragraph':
      return paragraphOf(token, ctx);
    case 'text':
      // A tight list item's later lines arrive as plain text, not as a paragraph.
      return paragraphOf({ tokens: token.tokens ?? [{ type: 'text', text: token.text, raw: token.raw }] }, ctx);
    case 'list':
      return listOf(token, ctx);
    case 'table':
      return tableOf(token);
    case 'blockquote':
      return quoteOf(token, ctx);
    case 'code':
      if (token.lang === 'mermaid') return pictureOf(ctx.diagrams.shift(), '', 0.5);
      return codeOf(token, ctx);
    default:
      return [];
  }
}

/** Reads a Mermaid flowchart into nodes and edges for diagram.html. */
function parseFlowchart(source) {
  const lines = source
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const direction = /^flowchart\s+(LR|RL)/.test(lines[0]) ? 'LR' : 'TD';
  const nodes = new Map();
  const shapes = [
    [/^\(\[(.*)\]\)$/, 'pill'],
    [/^\[\((.*)\)\]$/, 'store'],
    [/^\{\{(.*)\}\}$/, 'ext'],
    [/^\{(.*)\}$/, 'choice'],
    [/^\[(.*)\]$/, 'box'],
  ];
  const node = (part) => {
    const [, id, rest] = part.trim().match(/^([A-Za-z0-9_]+)\s*(.*)$/);
    const shape = shapes.find(([re]) => re.test(rest));
    if (shape) nodes.set(id, { id, shape: shape[1], text: rest.match(shape[0])[1] });
    else if (!nodes.has(id)) nodes.set(id, { id, shape: 'box', text: id });
    return id;
  };
  const edges = [];
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end$|classDef|class |style |%%)/.test(line)) continue;
    const parts = line.split(/\s*(?:-->|---)\s*(?:\|([^|]*)\|)?\s*/);
    let from = node(parts[0]);
    for (let i = 1; i + 1 < parts.length; i += 2) {
      const to = node(parts[i + 1]);
      edges.push({ from, to, label: parts[i] ?? '' });
      from = to;
    }
  }
  return { direction, nodes: [...nodes.values()], edges };
}

/** Draws every Mermaid block of a guide as a PNG and returns the file paths in order. */
async function drawDiagrams(browser, guide, tokens) {
  const blocks = [];
  marked.walkTokens(tokens, (t) => {
    if (t.type === 'code' && t.lang === 'mermaid') blocks.push(t.text);
  });
  mkdirSync(diagramDir, { recursive: true });
  const files = [];
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1800, height: 1200 } });
  for (const [i, text] of blocks.entries()) {
    await page.goto(pathToFileURL(join(root, 'tools', 'docs', 'diagram.html')).href);
    await page.evaluate((graph) => window.draw(graph), parseFlowchart(text));
    const file = join(diagramDir, `${guide.slug}-${i + 1}.png`);
    await page.locator('#stage').screenshot({ path: file });
    files.push(file);
  }
  await page.close();
  return files;
}

/** The monochrome layered mark from the web app's icon, drawn on a transparent background at 480 pixels. */
async function markOf(browser) {
  const page = await browser.newPage({ viewport: { width: 240, height: 240 }, deviceScaleFactor: 2 });
  const svg = readFileSync(join(root, 'frontend', 'public', 'favicon.svg'), 'utf8').replace(
    /width="40" height="40"/,
    'width="240" height="240"',
  );
  await page.setContent('<body style="margin:0;background:transparent">' + svg + '</body>');
  const png = await page.locator('svg').screenshot({ omitBackground: true });
  await page.close();
  return png;
}

/** The cover: the mark, the title, the first paragraph as a subtitle, and the date. */
function coverOf(title, intro, mark) {
  const today = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
  return [
    new d.Paragraph({
      spacing: { before: 2400, after: 360 },
      children: [
        new d.ImageRun({
          type: 'png',
          data: mark,
          transformation: { width: 120, height: 120 },
          altText: { name: 'KnowledgeBridge', description: 'KnowledgeBridge mark', title: 'KnowledgeBridge' },
        }),
      ],
    }),
    new d.Paragraph({
      spacing: { after: 240 },
      children: [new d.TextRun({ text: title, bold: true, size: 56, color: INK })],
    }),
    new d.Paragraph({ spacing: { after: 480 }, children: runsOf(intro, { size: 26 }) }),
    new d.Paragraph({ children: [new d.TextRun({ text: today, size: 22 })] }),
  ];
}

/** Heading and body styles shared by both guides. */
function stylesOf() {
  const heading = (id, size, before) => ({
    id,
    name: id.replace('Heading', 'Heading '),
    basedOn: 'Normal',
    next: 'Normal',
    quickFormat: true,
    run: { size, bold: true, color: INK, font: FONT },
    paragraph: { spacing: { before, after: 160 }, keepNext: true },
  });
  return {
    default: {
      document: { run: { font: FONT, size: 22, color: INK }, paragraph: { spacing: { line: 276 } } },
    },
    paragraphStyles: [
      heading('Heading1', 36, 0),
      heading('Heading2', 28, 360),
      heading('Heading3', 24, 280),
      heading('Heading4', 22, 220),
    ],
  };
}

/** Builds one Word guide from its Markdown file. */
async function buildGuide(browser, guide) {
  const markdown = readFileSync(join(docsDir, guide.source), 'utf8');
  const tokens = marked.lexer(markdown);
  const diagrams = await drawDiagrams(browser, guide, tokens);
  await shrinkImages(browser, tokens);
  const titleIndex = tokens.findIndex((t) => t.type === 'heading' && t.depth === 1);
  const title = decode(plainText(tokens[titleIndex].tokens));
  const intro = tokens.slice(titleIndex + 1).find((t) => t.type === 'paragraph');
  const ctx = { diagrams };
  const body = tokens.filter((t) => t !== tokens[titleIndex] && t !== intro).flatMap((t) => blockOf(t, ctx));
  const footer = new d.Footer({
    children: [
      new d.Paragraph({
        alignment: d.AlignmentType.CENTER,
        children: [
          new d.TextRun({ text: `KnowledgeBridge ${guide.short}, page `, size: 18 }),
          new d.TextRun({ children: [d.PageNumber.CURRENT], size: 18 }),
        ],
      }),
    ],
  });
  const doc = new d.Document({
    creator: 'KnowledgeBridge',
    title,
    styles: stylesOf(),
    sections: [
      {
        properties: { page: { margin: { top: 1200, bottom: 1200, left: 1440, right: 1440 } } },
        children: coverOf(title, intro.tokens, await markOf(browser)),
      },
      {
        properties: { page: { margin: { top: 1200, bottom: 1200, left: 1440, right: 1440 } } },
        footers: { default: footer },
        children: body,
      },
    ],
  });
  const out = join(outDir, guide.target);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(out, await d.Packer.toBuffer(doc));
  process.stdout.write(`  ${guide.target}\n`);
}

const existing = GUIDES.map((guide) => join(outDir, guide.target)).filter((file) => existsSync(file));
if (existing.length > 0 && !force) {
  const list = existing.map((file) => `  ${file}`).join('\n');
  process.stderr.write(
    `Not replacing the approved Word files:\n${list}\n` +
      `Add --out <folder> to write new copies elsewhere, or --force to replace them.\n`,
  );
  process.exit(1);
}

const browser = await chromium.launch();
try {
  for (const guide of GUIDES) await buildGuide(browser, guide);
} finally {
  await browser.close();
}
