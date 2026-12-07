import { describe, expect, it } from 'vitest';
import { markdownWords, noteText } from '../src/domain/noteText';

describe('words of older Markdown notes for search', () => {
  it('keeps the text and drops the Markdown marks', () => {
    const note = [
      '# Travel policy',
      '',
      '> Read before booking.',
      '',
      '- **Flights** over ~~6~~ 8 hours: [premium economy](https://example.com/p)',
      '- [x] Hotels near the `client_site`',
      '1. Ask *your* manager',
      '',
      '| Item | Limit |',
      '| --- | ---: |',
      '| Taxi | 40 |',
      '',
      '![Map of offices](map.png)',
      '```bash',
      'book --trip',
      '```',
    ].join('\n');
    const words = noteText(note);
    for (const kept of ['Travel policy', 'Read before booking.', 'Flights over 6 8 hours: premium economy',
      'Hotels near the client_site', 'Ask your manager', 'Taxi', '40', 'Map of offices', 'book --trip']) {
      expect(words).toContain(kept);
    }
    for (const mark of ['#', '**', '~~', '](', '`', '> ', '[x]', '---']) expect(words).not.toContain(mark);
  });

  it('leaves underscores and single asterisks inside words alone', () => {
    expect(markdownWords('Use snake_case and 2*3*4')).toBe('Use snake_case and 2*3*4');
  });

  it('still reads notes written by the editor as HTML', () => {
    expect(noteText('<h1>Intro</h1><p>Hello <strong>team</strong></p>')).toBe('Intro\nHello team');
  });
});
