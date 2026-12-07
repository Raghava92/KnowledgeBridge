import { describe, expect, it } from 'vitest';
import {
  nextQuestionLine,
  numberedQuestions,
  splitQuestionAt,
  splitQuestions,
} from '../src/domain/multiQuestion';
import { markdownHtml } from '../src/services/richDocument';

describe('several numbered questions', () => {
  it('splits a numbered list into questions and keeps extra lines with the question above', () => {
    expect(splitQuestions('1. First\nmore\n2. Second\n3) Third')).toEqual([
      'First\nmore',
      'Second',
      'Third',
    ]);
    expect(splitQuestions('How many days?')).toEqual(['How many days?']);
    expect(splitQuestions('1. Only one')).toEqual(['Only one']);
    expect(splitQuestions('1. Hi')).toEqual(['Hi']);
    expect(splitQuestions('Intro line\n1. A\n2. B')).toEqual(['Intro line\n1. A\n2. B']);
    // numbered on one line
    expect(splitQuestions('1. How many leave days? 2. What is the notice period?')).toEqual([
      'How many leave days?',
      'What is the notice period?',
    ]);
    expect(splitQuestions('1) First 2) Second 3) Third')).toEqual(['First', 'Second', 'Third']);
    expect(splitQuestions('1. Only one 3. skipped')).toEqual(['Only one 3. skipped']);
    expect(splitQuestions('Release 2.0 notes 1. A 2. B')).toEqual(['Release 2.0 notes 1. A 2. B']);
  });
  it('numbers the next question after the last one typed', () => {
    expect(nextQuestionLine('')).toBe('1. ');
    expect(nextQuestionLine('First')).toBe('1. First\n2. ');
    expect(nextQuestionLine('1. First\n2. Second')).toBe('1. First\n2. Second\n3. ');
    expect(numberedQuestions(['A', 'B'])).toBe('1. A\n2. B');
    expect(numberedQuestions(['A'])).toBe('A');
  });
});

describe('Markdown documents', () => {
  it('renders task lists, nested lists, tables with alignment, code, rules, strikethrough, links and images', () => {
    const html = markdownHtml(
      '---\ntitle: x\n---\n# Title\n\n- [x] done\n- [ ] todo\n  - nested\n\n| A | B |\n|:-:|--:|\n| 1 | 2 |\n\n```js\nconst a = 1;\n```\n\n---\n\n~~gone~~ [site](https://example.com) ![logo](https://example.com/a.png) ![local](pic.png)\n\n<script>alert(1)</script>',
    );
    expect(html).toContain('<h1 id="title">Title</h1>');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked');
    expect(html).toContain('<ul>');
    expect(html).toContain('align="center"');
    expect(html).toContain('<pre><code class="language-js">');
    expect(html).toContain('<hr>');
    expect(html).toContain('<del>gone</del>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('src="https://example.com/a.png"');
    expect(html).toContain('[image: local]');
    expect(html).not.toContain('title: x');
    expect(html).not.toContain('<script');
  });
});

describe('Shift + Enter splits a question at the cursor', () => {
  it('moves the text after the cursor into a new numbered question and renumbers the rest', () => {
    expect(splitQuestionAt('What is A and what is B', 14)).toEqual({
      text: '1. What is A and\n2. what is B',
      caret: 20,
    });
    expect(splitQuestionAt('First', 5)).toEqual({ text: '1. First\n2. ', caret: 12 });
    expect(splitQuestionAt('1. One two\n2. Three', 6)).toEqual({
      text: '1. One\n2. two\n3. Three',
      caret: 10,
    });
    expect(splitQuestionAt('', 0)).toEqual({ text: '1. ', caret: 3 });
  });
});
