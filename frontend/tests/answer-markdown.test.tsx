import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AnswerMarkdown, parseBlocks } from '../src/features/ask/AnswerMarkdown';

describe('answer formatting', () => {
  it('keeps plain text as plain paragraphs', () => {
    const { container } = render(<AnswerMarkdown text={'First paragraph.\n\nSecond paragraph.'} />);
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(screen.getByText('Second paragraph.')).toBeVisible();
  });

  it('turns lists, bold terms, code and links into proper elements', () => {
    render(
      <AnswerMarkdown
        text={
          'You get **25 days** of leave.\n\n- Book it in the portal\n- Tell your `manager`\n\n1. Apply\n2. Wait for approval\n\nSee [the policy](https://example.com/policy).'
        }
      />,
    );
    expect(screen.getByText('25 days').tagName).toBe('STRONG');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('manager').tagName).toBe('CODE');
    expect(screen.getByRole('link', { name: 'the policy' })).toHaveAttribute(
      'href',
      'https://example.com/policy',
    );
  });

  it('renders a table and a quote, and never makes a link from an unsafe address', () => {
    const { container } = render(
      <AnswerMarkdown
        text={
          '| Plan | Days |\n| --- | --- |\n| Standard | 25 |\n\n> Check with HR.\n\n[click](javascript:alert(1))'
        }
      />,
    );
    expect(container.querySelector('table')).not.toBeNull();
    expect(screen.getByText('Standard')).toBeVisible();
    expect(container.querySelector('blockquote')).toHaveTextContent('Check with HR.');
    expect(container.querySelector('a')).toBeNull();
  });

  it('parses headings and code blocks', () => {
    const blocks = parseBlocks('## Steps\n\n```\nnpm test\n```');
    expect(blocks.map((block) => block.t)).toEqual(['h', 'code']);
  });
});

describe('long paragraphs', () => {
  it('splits a wall of text into shorter paragraphs after a sentence', () => {
    const sentence =
      'Employees in the standard plan receive twenty working days of annual leave each year.';
    const blocks = parseBlocks([sentence, sentence, sentence, sentence].join(' '));
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.every((block) => block.t === 'p')).toBe(true);
  });
  it('leaves short text alone', () => {
    expect(parseBlocks('Ten days. Plus public holidays.')).toHaveLength(1);
  });
});
