import { describe, expect, it } from 'vitest';
import { usageToCsv } from '../src/domain/usage';
import { answerToText, responseToText } from '../src/features/ask/answerText';

describe('portable evidence and usage', () => {
  it('preserves zero and missing estimates and escapes spreadsheet formulas', () => {
    const csv = usageToCsv({
      description: 'Line one\nLine two',
      rows: [
        { operation: ' =HYPERLINK("x")', count: 0, estimatedTokens: null, estimatedCost: null },
      ],
    });
    expect(csv).toContain('"\' =HYPERLINK(""x"")","0","","",""');
    expect(csv).toContain('"Line one\nLine two"');
  });

  it('copies cited evidence, safe source links, and the demo warning', () => {
    const text = answerToText(
      {
        kind: 'answer',
        answer: 'A supported excerpt.',
        sources: [
          {
            id: 'a/b',
            title: 'Decision',
            type: 'note',
            owner: 'Owner',
            createdAt: '2026-01-01T00:00:00Z',
            rank: 1,
            snippet: 'Evidence',
          },
        ],
        citations: [{ sourceId: 'a/b', snippet: 'Evidence' }],
      },
      true,
      'https://knowledge.example',
    );
    expect(text).toContain('1. Decision (Note; ID: a/b)');
    expect(text).toContain('https://knowledge.example/sources/a%2Fb');
    expect(text).toContain('Evidence');
    expect(text).toContain('no AI call');
    expect(text).toContain('not official company authority');
  });

  it('omits source metadata from plain response copies in every mode', () => {
    const source = {
      id: 'secret-id',
      title: 'Source title',
      type: 'note' as const,
      owner: 'Source owner',
      createdAt: '2026-01-01T00:00:00Z',
      rank: 1,
      snippet: 'Retrieved excerpt.',
    };
    const answer = {
      kind: 'answer' as const,
      answer: 'Supported answer.',
      sources: [source],
      citations: [{ sourceId: source.id, snippet: source.snippet }],
    };
    expect(responseToText(answer, true, 'https://workspace.example', false)).toBe(
      'Supported answer.',
    );
    expect(
      responseToText(
        { kind: 'search', sources: [source] },
        true,
        'https://workspace.example',
        false,
      ),
    ).toBe('Retrieved excerpt.');
    expect(
      responseToText(
        { kind: 'gap', message: 'No supporting evidence.', sources: [source] },
        true,
        'https://workspace.example',
        false,
      ),
    ).toBe('No supporting evidence.');
    expect(responseToText(answer, true, 'https://workspace.example')).toContain(
      '/sources/secret-id',
    );
    expect(
      responseToText({ kind: 'search', sources: [source] }, true, 'https://workspace.example'),
    ).toContain('/sources/secret-id');
    expect(
      responseToText({ kind: 'search', sources: [] }, true, 'https://workspace.example', false),
    ).toBe('');
  });
});
