import { entityProfilesToText } from '../../domain/entityMatches';
import { knowledgeTypeLabels } from '../../domain/knowledge';
import type { ChatResult, QueryResult, Source } from '../../domain/knowledge';
import { toneAnswerText } from './tonePresentation';

export function searchOverview(count: number): string {
  return count
    ? count +
        (count === 1 ? ' matching source was returned.' : ' matching sources were returned.') +
        ' Review the ranked excerpts below.'
    : 'No sources were returned for this question.';
}

export function answerContent(result: Extract<QueryResult, { kind: 'answer' }>): string {
  return [
    result.coverageTruncated
      ? 'Partial document coverage: not all extracted content was examined.'
      : '',
    result.sections?.length
      ? result.sections.map((section) => section.title + '\n' + section.content).join('\n\n')
      : result.tone
        ? toneAnswerText(result.tone, result.answer)
        : result.answer,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function answerToText(
  result: Extract<QueryResult, { kind: 'answer' }>,
  demo: boolean,
  origin: string,
): string {
  const sourceById = new Map<string, Source>(result.sources.map((source) => [source.id, source]));
  const citations = result.citations.map((citation, index) => {
    const source = sourceById.get(citation.sourceId);
    const type = source ? knowledgeTypeLabels[source.type] : 'Unknown type';
    return [
      String(index + 1) +
        '. ' +
        (source?.title ?? citation.sourceId) +
        ' (' +
        type +
        '; ID: ' +
        citation.sourceId +
        ')',
      ...(citation.locator ? ['Location: ' + citation.locator] : []),
      citation.snippet,
      origin + '/sources/' + encodeURIComponent(citation.sourceId),
    ].join('\n');
  });
  return [
    demo ? 'Source excerpts — no AI call' : 'AI-generated answer',
    entityProfilesToText(result),
    answerContent(result),
    'Citations',
    ...citations,
    'Verify the original sources. Generated answers are not official company authority.',
  ].join('\n\n');
}

export function responseToText(
  result: ChatResult,
  demo: boolean,
  origin: string,
  withSources = true,
): string {
  if (result.kind === 'multi')
    return result.parts
      .map(
        (part, index) =>
          'Question ' + (index + 1) + '\n' + responseToText(part.result, demo, origin, withSources),
      )
      .join('\n\n');
  if (result.kind === 'reply') return result.answer;
  if (!withSources)
    return result.kind === 'answer'
      ? answerContent(result)
      : result.kind === 'gap'
        ? result.message
        : result.sources.map((source) => source.snippet).join('\n\n');
  if (result.kind === 'answer') return answerToText(result, demo, origin);
  if (result.kind === 'gap')
    return [result.message, entityProfilesToText(result)].filter(Boolean).join('\n\n');
  const sources = result.sources
    .map((source) =>
      [
        source.rank + '. ' + source.title,
        source.owner + ' · ' + source.createdAt,
        source.snippet,
        origin + '/sources/' + encodeURIComponent(source.id),
      ].join('\n'),
    )
    .join('\n\n');
  return [
    searchOverview(result.sources.length),
    'Ranked sources',
    sources,
    entityProfilesToText(result),
  ]
    .filter(Boolean)
    .join('\n\n');
}
