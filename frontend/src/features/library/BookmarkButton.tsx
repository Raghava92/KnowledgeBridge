import { Bookmark20Filled, Bookmark20Regular } from '../../components/ui/appIcons';
import type { ConversationTurn } from '../ask/QueryHistory';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useNotebookEntry } from './useNotebook';

/**
 * Saves or removes one question in the Notebook. The entry keeps the whole answer with its citations plus the date, model,
 * tone and whether it was new or reused, exactly like the chat history shows them. The same question is only kept once;
 * saving it again after a newer answer refreshes what is saved. Opening the entry leads to its notes.
 */
export function BookmarkButton({ turn }: { turn: ConversationTurn }) {
  const entry = useNotebookEntry(turn);
  if (!entry.available) return null;
  const label = entry.saved ? 'Remove from Notebook' : 'Save question and answer to Notebook';
  return (
    <>
      <Button
        iconOnly
        variant="ghost"
        aria-label={label}
        title={label}
        aria-pressed={Boolean(entry.saved)}
        disabled={entry.busy || entry.loading}
        onClick={() => {
          void (entry.saved ? entry.remove() : entry.create()).catch(() => undefined);
        }}
      >
        {entry.saved ? (
          <Bookmark20Filled aria-hidden="true" />
        ) : (
          <Bookmark20Regular aria-hidden="true" />
        )}
      </Button>
      {entry.failure && <ServiceFailure error={entry.failure} newerServer="The Notebook is" />}
    </>
  );
}
