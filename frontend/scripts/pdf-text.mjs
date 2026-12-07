/* global process */
// Prints the text of every page of a PDF with the pdf.js copy this project already has. Usage: node scripts/pdf-text.mjs file.pdf
import { readFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const file = process.argv[2];
if (!file) throw new Error('Give the PDF path as the first argument.');
const doc = await pdfjs.getDocument({
  data: new Uint8Array(await readFile(file)),
  useSystemFonts: true,
  verbosity: 0,
}).promise;
for (let number = 1; number <= doc.numPages; number += 1) {
  const content = await (await doc.getPage(number)).getTextContent();
  const lines = [];
  let line = '';
  let lastY = null;
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const y = Math.round(item.transform[5]);
    if (lastY !== null && Math.abs(y - lastY) > 3) {
      lines.push(line.trim());
      line = '';
    }
    line += item.str;
    lastY = y;
  }
  if (line.trim()) lines.push(line.trim());
  process.stdout.write(`\n=== Page ${number} ===\n${lines.filter(Boolean).join('\n')}\n`);
}
