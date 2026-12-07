/**
 * Turning untrusted document HTML into safe HTML, and reading CSV, with no Markdown library. Kept apart from
 * richDocument.ts so screens that only show or export HTML do not load the Markdown renderer at start-up.
 */

/** Keeps only allow-listed tags and attributes; links open in a new tab without a referrer. */
export function safeDocumentHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const allowed = new Set(
    'p br hr h1 h2 h3 h4 h5 h6 strong em b i u s del ins mark kbd code pre blockquote ul ol li table thead tbody tfoot caption tr th td a img span div sup sub details summary dl dt dd figure figcaption input'.split(
      ' ',
    ),
  );
  const clean = (node: Element) => {
    if (
      ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'SVG', 'MATH'].includes(node.tagName)
    ) {
      node.remove();
      return;
    }
    for (const child of [...node.children]) clean(child);
    if (!allowed.has(node.tagName.toLowerCase())) {
      node.replaceWith(...node.childNodes);
      return;
    }
    const href = node.getAttribute('href');
    const src = node.getAttribute('src');
    const alt = node.getAttribute('alt');
    const id = node.getAttribute('id');
    const align = node.getAttribute('align');
    const checked = node.hasAttribute('checked');
    const inputType = node.getAttribute('type');
    const lang = node.getAttribute('class');
    const colspan = node.getAttribute('colspan');
    const rowspan = node.getAttribute('rowspan');
    for (const attr of [...node.attributes]) node.removeAttribute(attr.name);
    if (id && /^[a-zA-Z][a-zA-Z0-9_:.-]{0,200}$/.test(id)) node.setAttribute('id', id);
    if (node.tagName === 'INPUT') {
      if (inputType !== 'checkbox') {
        node.remove();
        return;
      }
      node.setAttribute('type', 'checkbox');
      node.setAttribute('disabled', '');
      if (checked) node.setAttribute('checked', '');
    }
    if (
      (node.tagName === 'TD' || node.tagName === 'TH') &&
      align &&
      /^(left|right|center)$/.test(align)
    )
      node.setAttribute('align', align);
    if (node.tagName === 'CODE' && lang && /^language-[a-z0-9+#-]{1,30}$/i.test(lang))
      node.setAttribute('class', lang);
    if (node.tagName === 'TD' || node.tagName === 'TH') {
      if (colspan && /^\d+$/.test(colspan)) node.setAttribute('colspan', colspan);
      if (rowspan && /^\d+$/.test(rowspan)) node.setAttribute('rowspan', rowspan);
    }
    if (node.tagName === 'A' && href && /^(https?:\/\/|mailto:|tel:|#)/i.test(href.trim())) {
      node.setAttribute('href', href);
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
      node.setAttribute('referrerpolicy', 'no-referrer');
    }
    if (node.tagName === 'IMG') {
      if (src && /^(https?:\/\/|data:image\/(?:png|jpeg|gif|webp|bmp);base64,)/i.test(src.trim())) {
        node.setAttribute('src', src);
        node.setAttribute('alt', alt ?? 'Document image');
        node.setAttribute('loading', 'lazy');
        node.setAttribute('decoding', 'async');
        node.setAttribute('referrerpolicy', 'no-referrer');
      } else {
        const note = document.createElement('span');
        note.className = 'missing-image';
        note.textContent = '[image: ' + (alt || 'not available here') + ']';
        node.replaceWith(note);
      }
    }
  };
  for (const child of [...parsed.body.children]) clean(child);
  return parsed.body.innerHTML;
}

/** Rows and cells of CSV text, honouring quoted fields. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
