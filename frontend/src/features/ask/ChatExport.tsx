import { useMemo } from 'react';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { chatTitle } from '../../domain/chatTitle';
import { responseToText } from './answerText';
import type { Conversation } from './QueryHistory';
import type { ExportSection } from '../../components/ui/ExportMenu';
/** The chat's own name, or one made from its first real question. */
function titleOf(chat: Pick<Conversation, 'title' | 'turns'>): string {
  return (
    chat.title ??
    chatTitle(chat.turns.filter((turn) => !turn.deleted).map((turn) => turn.input.question))
  );
}
export function conversationSections(
  conversations: Pick<Conversation, 'id' | 'createdAt' | 'demo' | 'turns' | 'title'>[],
  origin: string,
): ExportSection[] {
  return conversations.flatMap((original) => {
    const chat = {
      ...original,
      turns: original.turns.filter((turn) => !turn.deleted && !turn.excludedFromExport),
    };
    return [
      {
        heading: titleOf(chat),
        body:
          'Conversation: ' +
          chat.id +
          '\nCreated: ' +
          new Date(chat.createdAt).toISOString() +
          '\n' +
          chat.turns.length +
          ' questions',
      },
      ...chat.turns.map((turn, index) => {
        const body = turn.responseDeleted
          ? 'Response removed from this chat.'
          : turn.unavailable
            ? 'Evidence cleared after a knowledge/access change. Retrieve current sources before exporting a response.'
            : !turn.response
              ? 'No completed response recorded.'
              : responseToText(turn.response, chat.demo, origin);
        return {
          heading:
            'Question ' + (index + 1) + ' · ' + (turn.input.mode === 'search' ? 'Search' : 'AI'),
          body: [
            turn.input.question,
            turn.revisions?.length ? 'Question edited and resubmitted.' : '',
            turn.input.modelId ? 'Model: ' + turn.input.modelId : '',
            turn.input.mode === 'synthesis' && turn.input.tone ? 'Tone: ' + turn.input.tone : '',
            body,
          ]
            .filter(Boolean)
            .join('\n\n'),
        };
      }),
    ];
  });
}
export function ChatExport({
  conversation,
  conversations,
  openBelow = false,
}: {
  conversation?: Conversation;
  conversations?: Conversation[];
  openBelow?: boolean;
}) {
  const chats = conversations ?? (conversation ? [conversation] : []);
  const { id, createdAt, demo, turns, title } = conversation ?? {};
  const sections = useMemo(
    () =>
      conversationSections(
        conversations ??
          (id && createdAt !== undefined && demo !== undefined && turns
            ? [{ id, createdAt, demo, turns, ...(title ? { title } : {}) }]
            : []),
        window.location.origin,
      ),
    [conversations, id, createdAt, demo, turns, title],
  );
  const text = useMemo(
    () =>
      sections
        .map((section) => section.heading + '\n\n' + section.body)
        .join('\n\n' + '─'.repeat(40) + '\n\n'),
    [sections],
  );
  const markdown = useMemo(
    () =>
      sections
        .map(
          (section) =>
            '## ' +
            section.heading.replace(/\n/g, ' ').replace(/([\\#*_[\]<>])/g, '\\$1') +
            '\n\n' +
            section.body,
        )
        .join('\n\n---\n\n'),
    [sections],
  );
  if (!chats.length) return null;
  return (
    <ExportMenu
      openBelow={openBelow}
      title={chats.length === 1 ? titleOf(chats[0]!) : chats.length + ' chats'}
      filename="chats"
      text={text}
      markdown={markdown}
      sections={sections}
      json={() => ({
        version: 1,
        conversations: chats.map((chat) => ({
          id: chat.id,
          createdAt: chat.createdAt,
          demo: chat.demo,
          ...(chat.title ? { title: chat.title } : {}),
          sections: conversationSections([chat], window.location.origin),
        })),
      })}
    />
  );
}
