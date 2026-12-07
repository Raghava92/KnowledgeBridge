import type { ChatResult, QueryInput } from '../../domain/knowledge';

type Turn = NonNullable<QueryInput['history']>[number];
type PastTurn = {
  deleted?: boolean;
  input: { question: string };
  response?: ChatResult | null | undefined;
};

const plain = (text: string) =>
  text
    .replace(/[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** What one earlier turn tells the server about its subject: the start of its answer and the items it cited. */
function turnOf(turn: PastTurn): Turn {
  const response = turn.response;
  const out: Turn = { question: turn.input.question.slice(0, 2_000) };
  if (!response) return out;
  if (response.kind === 'answer') {
    const cited = [...new Set(response.citations.map((citation) => citation.sourceId))].slice(
      0,
      12,
    );
    const titles = cited
      .map((id) => response.sources.find((source) => source.id === id)?.title ?? '')
      .filter(Boolean);
    return {
      ...out,
      answer: plain(response.answer).slice(0, 1_200),
      sourceIds: cited,
      titles: titles.slice(0, 12),
    };
  }
  if (response.kind === 'gap' || response.kind === 'search') {
    return {
      ...out,
      titles: response.sources.slice(0, 6).map((source) => source.title.slice(0, 300)),
    };
  }
  return out;
}

/** The last three answered turns of a conversation, oldest first, for resolving a follow-up question. */
export function conversationHistory(turns: readonly PastTurn[]): Turn[] {
  return turns
    .filter((turn) => !turn.deleted && turn.response)
    .slice(-3)
    .map(turnOf);
}
