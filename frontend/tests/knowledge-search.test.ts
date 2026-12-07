import { describe, expect, it } from 'vitest';
import { knowledgeTagSchema, knowledgeItemSchema } from '../src/domain/knowledge';
import { knowledgeSearchText, knowledgeExcerpt } from '../src/domain/knowledgeSearch';
import { documentFixture } from './workspace-fixtures';
import { emptyConversation } from '../src/features/ask/QueryHistory';
import { conversationSections } from '../src/features/ask/ChatExport';
describe('Unified search and chat export data', () => {
  it('indexes filenames, contacts, aliases, owners, dates and deep content', () => {
    const item = {
      ...documentFixture,
      fileName: 'platform-decisions.pdf',
      content: 'Introduction '.repeat(10000) + 'deepneedle evidence',
      entities: [
        {
          name: 'Jordan',
          kind: 'person' as const,
          email: 'jordan@example.com',
          phone: '+1 555 123 4567',
          aliases: ['Platform lead'],
        },
      ],
    };
    const parsed = knowledgeItemSchema.parse(item);
    expect(parsed.fileName).toBe('platform-decisions.pdf');
    const index = knowledgeSearchText(parsed);
    for (const value of [
      'platform-decisions.pdf',
      'jordan@example.com',
      '15551234567',
      'platform lead',
      'avery chen',
      '2026-03-14',
      'deepneedle',
    ])
      expect(index).toContain(value);
    expect(knowledgeExcerpt(item, ['deepneedle'])).toContain('deepneedle evidence');
    expect(knowledgeTagSchema.safeParse({ ...item.entities[0], email: 'invalid' }).success).toBe(
      false,
    );
  });
  it('exports every turn with sources and omits cleared evidence', () => {
    const chat = {
      ...emptyConversation(),
      turns: [
        {
          id: 't1',
          input: { question: 'PostgreSQL?', mode: 'search' as const },
          response: {
            kind: 'search' as const,
            sources: [{ ...documentFixture, rank: 1, snippet: 'Evidence snippet' }],
          },
        },
        {
          id: 't2',
          input: { question: 'Who approved it?', mode: 'synthesis' as const },
          unavailable: true,
          response: {
            kind: 'answer' as const,
            answer: 'Secret cleared answer',
            sources: [],
            citations: [],
          },
        },
      ],
    };
    const sections = conversationSections([chat], 'https://workspace.example');
    expect(sections).toHaveLength(3);
    expect(sections[1]?.body).toContain('/sources/test-source');
    expect(sections[1]?.body).toContain('Evidence snippet');
    expect(sections[2]?.body).not.toContain('Secret cleared answer');
  });
});
