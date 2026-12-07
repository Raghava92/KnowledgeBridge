import { ReportModelButton } from './ReportModelButton';
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  DocumentDismiss20Regular as FileMinus,
  DocumentAdd20Regular as FilePlus,
  TextBulletListDismiss20Regular as ListX,
  Edit20Regular as Pencil,
  Delete20Regular as Trash2,
  ArrowUndo20Regular as Undo2,
} from '../../components/ui/appIcons';
import type { ConversationTurn } from './QueryHistory';
import { useQueryHistory } from './QueryHistory';
import { QueryResults } from './QueryResults';
import { tagIcon, tagKey } from './ScopeTags';
import { responseToText } from './answerText';
import { AnswerCopy } from './AnswerCopy';
import { AnswerFeedback } from './AnswerFeedback';
import { Button } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { toneOptions } from '../../domain/personalization';
import { BookmarkButton } from '../library/BookmarkButton';
import { AnswerNotes } from '../library/SelectionToolbar';
import { splitQuestions } from '../../domain/multiQuestion';
import { ArrowSync20Regular as Refresh } from '../../components/ui/appIcons';
/** One question with its response. Memoised: typing in the question box must not redraw every earlier turn. */
export const TurnContent = memo(function TurnContent({
  turn,
  demo,
  busy = false,
  children,
}: {
  turn: ConversationTurn;
  demo: boolean;
  busy?: boolean;
  children?: ReactNode;
}) {
  const { setConversation, editQuestion, undoEdit } = useQueryHistory();
  const cacheState = turn.response?.cached;
  const reused = cacheState?.state === 'saved' ? cacheState : undefined;
  // Numbered questions are cached one by one: say how many were reused when it is a mix.
  const partStates =
    turn.response?.kind === 'multi'
      ? turn.response.parts.map((part) => part.result.cached?.state)
      : [];
  const savedParts = partStates.filter((state) => state === 'saved').length;
  const mixedParts = savedParts > 0 && savedParts < partStates.length;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<'turn' | 'response' | null>(null);
  const [text, setText] = useState('');
  const responseText = useMemo(
    () =>
      turn.response && !turn.deleted && !turn.responseDeleted && !turn.unavailable
        ? {
            sourced: responseToText(turn.response, demo, window.location.origin),
            plain: responseToText(turn.response, demo, window.location.origin, false),
          }
        : null,
    [turn.response, turn.deleted, turn.responseDeleted, turn.unavailable, demo],
  );
  function patch(values: Partial<ConversationTurn>) {
    setConversation((previous) => ({
      ...previous,
      turns: previous.turns.map((value) =>
        value.id === turn.id ? { ...value, ...values } : value,
      ),
    }));
  }
  const questionParts = splitQuestions(turn.input.question);
  const exportLabel = turn.excludedFromExport ? 'Include in export' : 'Exclude from export';
  if (turn.deleted)
    return (
      <div role="status" className="turn-removed">
        Question and response removed.{' '}
        <Button
          iconOnly
          variant="ghost"
          aria-label="Undo delete"
          title="Undo delete"
          onClick={() => patch({ deleted: false })}
        >
          <Undo2 aria-hidden="true" />
        </Button>
      </div>
    );
  return (
    <>
      <div className="turn-question" role="group" aria-label="Question message">
        <span className="message-sender">You{Boolean(turn.revisions?.length) && ' · Edited'}</span>
        {Boolean(turn.tags?.length) && (
          <ul className="turn-tags" aria-label="Asked about">
            {turn.tags?.map((tag) => (
              <li key={tagKey(tag)} className="turn-tag" title={tag.detail}>
                {tagIcon(tag)}
                <span>{tag.label}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="conversation-question">
          {questionParts.length > 1
            ? questionParts.map((part, index) => (
                <span key={index} className="question-line">
                  <strong className="question-label">Q{index + 1}.</strong> {part}
                </span>
              ))
            : turn.input.question}
        </p>
        <div className="turn-tools">
          <AnswerCopy text={turn.input.question} label="Copy question" />
          <BookmarkButton turn={turn} />
          <Button
            iconOnly
            variant="ghost"
            aria-label="Edit question"
            title="Edit question"
            disabled={busy}
            onClick={() => {
              setEditing(true);
              setText(turn.input.question);
            }}
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            iconOnly
            variant="ghost"
            aria-label={exportLabel}
            title={exportLabel}
            aria-pressed={Boolean(turn.excludedFromExport)}
            onClick={() => patch({ excludedFromExport: !turn.excludedFromExport })}
          >
            {turn.excludedFromExport ? (
              <FilePlus aria-hidden="true" />
            ) : (
              <FileMinus aria-hidden="true" />
            )}
          </Button>
          <Button
            iconOnly
            variant="ghost"
            aria-label="Delete question & response"
            title="Delete question & response"
            disabled={busy}
            onClick={() => {
              setEditing(false);
              setAsking((value) => (value === 'turn' ? null : 'turn'));
            }}
          >
            <ListX aria-hidden="true" />
          </Button>
          {Boolean(turn.revisions?.length) && (
            <Button
              iconOnly
              variant="ghost"
              aria-label="Undo edit"
              title="Undo edit"
              onClick={() => undoEdit(turn.id)}
            >
              <Undo2 aria-hidden="true" />
            </Button>
          )}
        </div>
        {asking === 'turn' && (
          <ConfirmRow
            message="Delete this question and its response? You can undo it right after."
            confirmLabel="Delete"
            onCancel={() => setAsking(null)}
            onConfirm={() => {
              setAsking(null);
              patch({ deleted: true });
            }}
          />
        )}
        {editing && (
          <form
            className="turn-edit"
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || !text.trim()) return;
              editQuestion(turn.id, text);
              setEditing(false);
            }}
          >
            <label>
              Edit question for this chat
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={2000}
                required
                disabled={busy}
              />
            </label>
            <p className="muted">
              Resends this question in its original {turn.input.mode === 'search' ? 'Search' : 'AI'}{' '}
              mode. Undo restores the previous question and response.
            </p>
            <div className="turn-tools form-actions">
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !text.trim()}>
                Save & resend
              </Button>
            </div>
          </form>
        )}
      </div>
      <div className="turn-response" role="group" aria-label="KnowledgeBridge response">
        {turn.responseDeleted ? (
          <p role="status">
            Response removed.{' '}
            <Button
              iconOnly
              variant="ghost"
              aria-label="Undo response delete"
              title="Undo response delete"
              onClick={() => patch({ responseDeleted: false })}
            >
              <Undo2 aria-hidden="true" />
            </Button>
          </p>
        ) : (
          (children ??
          (turn.unavailable ? (
            <p role="status">Knowledge changed. Ask again to retrieve current evidence.</p>
          ) : turn.response ? (
            <AnswerNotes turn={turn}>
              <QueryResults result={turn.response} demo={demo} question={turn.input.question} />
            </AnswerNotes>
          ) : (
            <p className="muted">No completed response. Ask again to retry.</p>
          )))
        )}
        <span className="message-sender response-meta">
          KnowledgeBridge · {turn.input.mode === 'search' ? 'Search' : 'AI'}
          {turn.input.mode === 'synthesis' && turn.input.tone && (
            <span className="response-tone">
              {toneOptions.find((option) => option.value === turn.input.tone)?.label}
            </span>
          )}
          {reused && (
            <span
              className="response-tone"
              title={
                reused.at ? 'First produced ' + new Date(reused.at).toLocaleString() : undefined
              }
            >
              {turn.response?.kind === 'search' ? 'Saved results' : 'Saved answer'}
            </span>
          )}
          {cacheState?.state === 'new' && (
            <span className="response-tone">
              {turn.response?.kind === 'search' ? 'New results' : 'New answer'}
            </span>
          )}
          {mixedParts && (
            <span className="response-tone">
              {savedParts} of {partStates.length} answers saved
            </span>
          )}
        </span>
        {responseText && !children && (
          <div className="turn-tools">
            {reused && (
              <Button
                variant="ghost"
                disabled={busy}
                title="Skip the saved answer and ask again"
                onClick={() => editQuestion(turn.id, turn.input.question, { fresh: true })}
              >
                <Refresh aria-hidden="true" />
                Ask again fresh
              </Button>
            )}
            <AnswerCopy text={responseText.sourced} label="Copy with sources" withSources />
            <AnswerCopy text={responseText.plain} label="Copy without sources" />
            <ReportModelButton
              question={turn.input.question}
              response={responseText?.sourced ?? ''}
              turnId={turn.id}
              modelId={turn.response?.request?.modelId ?? turn.input.modelId}
              requestId={turn.response?.request?.requestId}
            />
            <AnswerFeedback question={turn.input.question} />
            <Button
              iconOnly
              variant="ghost"
              aria-label={
                turn.excludedFromExport
                  ? 'Include this question and response in export'
                  : 'Exclude this question and response from export'
              }
              title={
                turn.excludedFromExport ? 'Include turn in export' : 'Exclude turn from export'
              }
              aria-pressed={Boolean(turn.excludedFromExport)}
              onClick={() => patch({ excludedFromExport: !turn.excludedFromExport })}
            >
              {turn.excludedFromExport ? (
                <FilePlus aria-hidden="true" />
              ) : (
                <FileMinus aria-hidden="true" />
              )}
            </Button>
            <Button
              iconOnly
              variant="ghost"
              aria-label="Delete response"
              title="Delete response"
              disabled={busy}
              onClick={() => setAsking((value) => (value === 'response' ? null : 'response'))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        )}
        {asking === 'response' && (
          <ConfirmRow
            message="Delete this response? You can undo it right after."
            confirmLabel="Delete"
            onCancel={() => setAsking(null)}
            onConfirm={() => {
              setAsking(null);
              patch({ responseDeleted: true });
            }}
          />
        )}
      </div>
    </>
  );
});
