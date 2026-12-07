import { useEffect, useState, useSyncExternalStore } from 'react';
import { Chat20Regular, Search20Regular } from '../../components/ui/appIcons';
import { queryProgress, subscribeQueryProgress } from '../../services/queryProgress';
import { ThinkingTrace } from './ThinkingTrace';
import { looksConversational } from '../../domain/messageIntent';

const liveLabels: Record<string, string> = {
  replying: 'Writing a reply…',
  understanding: 'Reading the conversation…',
  searching: 'Searching company knowledge…',
  writing: 'Writing the answer from the sources…',
  checking: 'Checking every quote against the sources…',
  'searching wider': 'Looking further in the sources…',
  'checking sources': 'Checking which sources really answer it…',
  researching: 'Matching each part to its sources and searching for what is missing…',
  verifying: 'Verifying every claim against the sources…',
  'rewriting unsupported claims': 'Removing anything the sources do not support…',
};

/**
 * The waiting state while an answer is prepared. With the streaming backend it shows the real stage and the sources as
 * soon as they are found; without it, a status line that moves through the usual stages.
 */
export function ThinkingIndicator({
  mode,
  question = '',
}: {
  mode: 'search' | 'synthesis';
  question?: string;
}) {
  const chatty = mode === 'synthesis' && looksConversational(question);
  const stages = chatty
    ? ['Writing a reply…']
    : mode === 'search'
      ? ['Searching company knowledge…', 'Ranking the best sources…']
      : [
          'Retrieving supporting sources…',
          'Reading the sources…',
          'Checking the quotes…',
          'Writing the answer…',
        ];
  const [stage, setStage] = useState(0);
  const live = useSyncExternalStore(subscribeQueryProgress, queryProgress, queryProgress);
  useEffect(() => {
    if (live.stage) return undefined;
    const timer = window.setInterval(
      () => setStage((current) => Math.min(current + 1, stages.length - 1)),
      2200,
    );
    return () => window.clearInterval(timer);
  }, [stages.length, live.stage]);
  const label = live.stage ? (liveLabels[live.stage] ?? stages[stage]) : stages[stage];
  return (
    <div className="thinking" role="status" aria-live="polite">
      <span className="thinking-icon" aria-hidden="true">
        {chatty || live.stage === 'replying' ? <Chat20Regular /> : <Search20Regular />}
      </span>
      <span className="thinking-label" key={label}>
        {label}
      </span>
      <span className="thinking-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {live.thoughts.length > 0 && <ThinkingTrace steps={live.thoughts} live />}
      {live.sources.length > 0 && (
        <div className="thinking-reading">
          <span className="thinking-reading-label">Reading</span>
          <ul className="thinking-sources" aria-label="Sources being read">
            {live.sources.slice(0, 4).map((title, index) => (
              <li key={index}>{title}</li>
            ))}
            {live.sources.length > 4 && (
              <li className="thinking-more">+{live.sources.length - 4} more</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
