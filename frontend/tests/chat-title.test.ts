import { describe, expect, it } from 'vitest';
import { chatTitle, greetingOnly, smartTitle } from '../src/domain/chatTitle';
import { exportName } from '../src/components/ui/ExportMenu';

describe('chat titles', () => {
  it('drops list markers, openings and trailing joining words', () => {
    expect(smartTitle('1. Hi')).toBe('Hi');
    expect(smartTitle('What is this project name and what is this about?')).toBe('Project name');
    expect(smartTitle('- How do I reset my password?')).toBe('Reset my password');
    expect(smartTitle('Who are involved in making this project?')).toBe(
      'Involved in making this project',
    );
    expect(smartTitle('Release 2.0 notes for the mobile app')).toBe(
      'Release 2.0 notes for the mobile…',
    );
  });

  it('names a chat after its first real question, past greetings', () => {
    expect(greetingOnly('1. Hi')).toBe(true);
    expect(greetingOnly('Hi, what is the leave policy?')).toBe(false);
    expect(chatTitle(['Hello', 'Thanks!', 'What is the remote work policy?'])).toBe(
      'Remote work policy',
    );
    expect(chatTitle(['Hi'])).toBe('Hi');
    expect(chatTitle([])).toBe('Empty chat');
  });
});

describe('export file names', () => {
  it('uses the readable name, short and safe', () => {
    expect(exportName('Remote work policy', 'chats')).toBe('Remote-work-policy');
    expect(exportName('Café résumé: notes/ideas?', 'notes')).toBe('Cafe-resume-notes-ideas');
    expect(exportName('???', 'chats')).toBe('chats');
    expect(exportName('word '.repeat(30), 'x').length).toBeLessThanOrEqual(48);
  });
});
