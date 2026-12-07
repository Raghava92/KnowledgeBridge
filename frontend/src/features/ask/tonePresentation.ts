import type { ResponseTone } from '../../domain/personalization';
export function tonePresentation(tone: ResponseTone) {
  switch (tone) {
    case 'cheerful':
      return {
        heading: 'Here’s the good news ✨',
        intro: 'Your sources say it clearly 📚',
        style: 'paragraphs' as const,
      };
    case 'short':
      return { heading: 'In short', intro: 'The key point:', style: 'paragraphs' as const };
    case 'detailed':
      return {
        heading: 'The full picture',
        intro: 'Everything the sources say, with the details and conditions:',
        style: 'bullets' as const,
      };
    case 'professional':
      return {
        heading: 'Summary',
        intro: 'The following is taken from the cited knowledge.',
        style: 'paragraphs' as const,
      };
    case 'balanced':
      return {
        heading: 'Answer',
        intro: 'What your permitted knowledge says:',
        style: 'paragraphs' as const,
      };
  }
}
export function toneAnswerText(tone: ResponseTone, answer: string) {
  if (tone === 'short') return answer;
  const presentation = tonePresentation(tone);
  const pieces = answer.split('\n\n');
  const body =
    presentation.style === 'bullets' ? pieces.map((text) => '• ' + text).join('\n\n') : answer;
  return presentation.heading + '\n' + presentation.intro + '\n\n' + body;
}
