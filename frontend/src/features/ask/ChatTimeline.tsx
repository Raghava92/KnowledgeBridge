import { useEffect, useState } from 'react';

type TimelineTurn = { id: string; question: string };

/**
 * A slim rail of tick marks beside the conversation, one per question. Hovering or focusing a tick previews the
 * question, and activating it scrolls the chat smoothly to that exchange (instantly when motion is reduced).
 */
export function ChatTimeline({ turns }: { turns: TimelineTurn[] }) {
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const ids = turns.map((turn) => turn.id).join('|');

  useEffect(() => {
    const main = document.getElementById('main-content');
    if (!main) return;
    const measure = () => {
      const box = main.getBoundingClientRect();
      setPlace({ left: box.left + 10, top: box.top + box.height / 2 });
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(main);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    const main = document.getElementById('main-content');
    if (!main || typeof IntersectionObserver === 'undefined') return;
    // The exchange crossing the upper part of the visible area is the one the reader is looking at.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting && entry.target.id.startsWith('turn-'))
            setActive(entry.target.id.slice(5));
      },
      { root: main, rootMargin: '-15% 0px -65% 0px' },
    );
    for (const id of ids.split('|')) {
      const element = document.getElementById('turn-' + id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [ids]);

  if (turns.length < 2 || !place) return null;

  function go(id: string) {
    const element = document.getElementById('turn-' + id);
    if (!element) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    setActive(id);
    element.classList.remove('turn-flash');
    void element.offsetWidth;
    element.classList.add('turn-flash');
  }

  const previewed = hover ? turns[hover.index] : undefined;
  const show = (index: number, element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    setHover({ index, top: box.top + box.height / 2 });
  };
  return (
    <>
      <nav
        className="chat-timeline"
        aria-label="Conversation timeline"
        style={{ left: place.left, top: place.top }}
      >
        <ol>
          {turns.map((turn, index) => (
            <li key={turn.id}>
              <button
                type="button"
                className="timeline-tick"
                data-active={active === turn.id}
                aria-current={active === turn.id ? 'true' : undefined}
                aria-label={'Go to question ' + (index + 1) + ': ' + turn.question}
                onClick={() => go(turn.id)}
                onPointerEnter={(event) => show(index, event.currentTarget)}
                onFocus={(event) => show(index, event.currentTarget)}
                onPointerLeave={() => setHover(null)}
                onBlur={() => setHover(null)}
              >
                <span className="timeline-mark" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {hover && previewed && (
        <div
          className="timeline-preview"
          role="tooltip"
          style={{ left: place.left + 44, top: hover.top }}
        >
          <small>Question {hover.index + 1}</small>
          {previewed.question}
        </div>
      )}
    </>
  );
}
