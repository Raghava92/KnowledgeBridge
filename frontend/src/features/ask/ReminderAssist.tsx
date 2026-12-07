import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import {
  Alert20Regular,
  Apps20Regular,
  Chat20Regular,
  Notebook20Regular,
} from '../../components/ui/appIcons';
import { describeDuration, insertTag, parseReminder } from '../../domain/reminderCommand';
import {
  MAX_REMINDER_DAYS,
  dateValue,
  describeMoment,
  momentFrom,
  needsCalendar,
  resolveMoment,
  timeValue,
  usableMoment,
} from '../../domain/reminderWhen';
import type { WhenWords } from '../../domain/reminderWhen';
import { DateField, TimeField } from '../../components/ui/DateTimeFields';
import { matchesSearch } from '../../domain/search';
import { Button } from '../../components/primitives';

/** Something an @ tag can point at; pages carry the in-app path they open. */
export type PickItem = {
  id: string;
  kind: 'chat' | 'note' | 'page';
  title: string;
  detail: string;
  link?: string;
};

/**
 * Helps while /rem "task" is typed in the chat box: a pick list for @ tags (chats and notes, keyboard or mouse), and a timer
 * (hours, minutes, seconds) when no time was typed. Typing the time (30 sec, 5 min, 1 hr) works without it.
 */
export function ReminderAssist({
  question,
  textarea,
  chats,
  notes,
  pages = [],
  error,
  onChange,
  onSet,
  onDue,
}: {
  question: string;
  textarea: RefObject<HTMLTextAreaElement | null>;
  chats: PickItem[];
  notes: PickItem[];
  pages?: PickItem[];
  error: string;
  onChange: (text: string) => void;
  onSet: (due: number) => void;
  /** The moment shown in the calendar (or null), so pressing Enter uses what you see. */
  onDue: (due: number | null) => void;
}) {
  const command = useMemo(() => parseReminder(question), [question]);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('5');
  const [seconds, setSeconds] = useState('0');
  const [active, setActive] = useState(0);
  const [mode, setMode] = useState<'in' | 'on'>('in');
  const [dateText, setDateText] = useState('');
  const [timeText, setTimeText] = useState('09:00');
  const picking = command?.picking ?? null;
  // A typed date, day, clock time, month count or a wait of a day or more opens the calendar with what was understood; the person can change it there.
  const words: WhenWords | null = command
    ? {
        seconds: command.seconds,
        months: command.months,
        date: command.date,
        clock: command.clock,
        anchor: command.anchor,
      }
    : null;
  const calendarWanted = words !== null && needsCalendar(words);
  const typed =
    words && calendarWanted
      ? [words.date?.text, words.clock?.text, words.anchor?.text, words.months, words.seconds].join(
          '|',
        )
      : '';
  useEffect(() => {
    if (!words || !calendarWanted) {
      setMode('in');
      return;
    }
    const when = resolveMoment(words);
    if (when === null) return;
    setMode('on');
    setDateText(dateValue(new Date(when)));
    setTimeText(timeValue(new Date(when)));
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => {
    if (!picking) return [];
    const pool =
      picking.kind === 'chat'
        ? chats
        : picking.kind === 'note'
          ? notes
          : picking.kind === 'page'
            ? pages
            : [...chats, ...notes, ...pages];
    return pool
      .filter((item) => matchesSearch(item.title + ' ' + item.detail, picking.filter))
      .slice(0, 10);
  }, [picking, chats, notes, pages]);
  useEffect(() => {
    setActive(0);
  }, [picking?.kind, picking?.filter]);
  const choose = (item: PickItem) => {
    if (!picking) return;
    onChange(insertTag(question, picking, item.kind, item.title));
  };
  // Arrow keys and Enter pick from the list while it is open.
  const pickState = { options, active, picking, choose };
  const latest = useMemo(() => ({ current: pickState }), []); // eslint-disable-line react-hooks/exhaustive-deps
  latest.current = pickState;
  useEffect(() => {
    const input = textarea.current;
    if (!input || !picking) return undefined;
    const key = (event: KeyboardEvent) => {
      const now = latest.current;
      if (event.isComposing || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey)
        return;
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key) || now.options.length === 0)
        return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = now.options[now.active];
        if (item) now.choose(item);
        return;
      }
      setActive(
        (index) =>
          (index + (event.key === 'ArrowDown' ? 1 : -1) + now.options.length) % now.options.length,
      );
    };
    input.addEventListener('keydown', key);
    return () => input.removeEventListener('keydown', key);
  }, [textarea, picking, latest]);
  const total = Math.round(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds));
  const messageReady = Boolean(command?.message) && !command?.open;
  const timerValid =
    Number.isFinite(total) && total >= 5 && total <= MAX_REMINDER_DAYS * 86_400 && messageReady;
  const showWhen = Boolean(command) && !picking && (calendarWanted || command!.seconds === null);
  const moment = momentFrom(dateText, timeText);
  const dateValid = usableMoment(moment);
  const calendarShown = showWhen && mode === 'on';
  const latestDue = calendarShown && dateValid ? moment : null;
  useEffect(() => {
    onDue(latestDue);
  }, [latestDue, onDue]);
  useEffect(() => () => onDue(null), [onDue]);
  if (!command) return null;
  const groups =
    picking?.kind === 'any'
      ? (['chat', 'note', 'page'] as const)
          .map((kind) => ({ kind, items: options.filter((item) => item.kind === kind) }))
          .filter((group) => group.items.length > 0)
      : picking
        ? [{ kind: picking.kind, items: options }]
        : [];
  return (
    <div className="rem-assist" role="group" aria-label="Reminder">
      <p className="rem-title">
        <Alert20Regular aria-hidden="true" />
        {command.message === null || command.open || !command.message ? (
          <span>Write what to remember (in quotes, or after /rem me about), then choose when.</span>
        ) : (
          <span>
            Reminder: <strong>{command.message}</strong>
            {calendarWanted ? (
              <>
                {' '}
                on {describeMoment(moment ?? resolveMoment(words!) ?? Date.now())}. Change the date
                or time below, then press Enter.
              </>
            ) : command.seconds !== null ? (
              <> in {describeDuration(command.seconds)}. Press Enter to set it.</>
            ) : null}
          </span>
        )}
      </p>
      {picking && (
        <div className="rem-picks" role="listbox" aria-label="Chats, notes and pages">
          {options.length === 0 ? (
            <p className="muted">Nothing matches. Keep typing, or remove the @.</p>
          ) : (
            groups.map((group) => (
              <section
                key={group.kind}
                aria-label={
                  group.kind === 'chat'
                    ? 'Chats'
                    : group.kind === 'note'
                      ? 'Notes'
                      : 'Pages and features'
                }
              >
                <h3>
                  {group.kind === 'chat'
                    ? 'Chats'
                    : group.kind === 'note'
                      ? 'Notes'
                      : 'Pages and features'}
                </h3>
                {group.items.map((item) => {
                  const index = options.indexOf(item);
                  return (
                    <button
                      key={item.kind + item.id}
                      type="button"
                      role="option"
                      aria-selected={index === active}
                      data-active={index === active}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => choose(item)}
                    >
                      <span className="search-result-icon">
                        {item.kind === 'chat' ? (
                          <Chat20Regular aria-hidden="true" />
                        ) : item.kind === 'note' ? (
                          <Notebook20Regular aria-hidden="true" />
                        ) : (
                          <Apps20Regular aria-hidden="true" />
                        )}
                      </span>
                      <span className="search-result-text">
                        <strong>{item.title}</strong>
                        {item.detail && <small>{item.detail}</small>}
                      </span>
                    </button>
                  );
                })}
              </section>
            ))
          )}
        </div>
      )}
      {command.tags.length > 0 && (
        <p className="rem-tags">
          {command.tags.map((tag, index) => (
            <i key={index}>
              {tag.kind === 'chat' ? 'Chat' : tag.kind === 'note' ? 'Note' : 'Page'}: {tag.title}
            </i>
          ))}
        </p>
      )}
      {showWhen && (
        <div className="rem-when-panel">
          <div className="rem-modes" role="radiogroup" aria-label="When">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'in'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setMode('in')}
            >
              In a while
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'on'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setMode('on');
                if (!dateText) {
                  const soon = new Date(Date.now() + 86_400_000);
                  setDateText(dateValue(soon));
                  setTimeText(timeValue(soon));
                }
              }}
            >
              On a date
            </button>
          </div>
          {mode === 'in' ? (
            <div className="rem-timer">
              <span className="rem-when">When?</span>
              <div className="rem-fields">
                <label>
                  <input
                    type="number"
                    min={0}
                    max={8760}
                    inputMode="numeric"
                    aria-label="Hours"
                    value={hours}
                    onChange={(event) => setHours(event.target.value)}
                  />
                  <span>hr</span>
                </label>
                <label>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    aria-label="Minutes"
                    value={minutes}
                    onChange={(event) => setMinutes(event.target.value)}
                  />
                  <span>min</span>
                </label>
                <label>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    aria-label="Seconds"
                    value={seconds}
                    onChange={(event) => setSeconds(event.target.value)}
                  />
                  <span>sec</span>
                </label>
              </div>
              <Button
                type="button"
                className="rem-set"
                disabled={!timerValid}
                onClick={() => onSet(Date.now() + total * 1000)}
              >
                Set reminder
              </Button>
            </div>
          ) : (
            <div className="rem-timer">
              <span className="rem-when">On</span>
              <div className="rem-fields">
                <DateField
                  label="Date"
                  value={dateText}
                  min={dateValue(new Date())}
                  max={dateValue(new Date(Date.now() + MAX_REMINDER_DAYS * 86_400_000))}
                  onChange={setDateText}
                />
                <TimeField label="Time" value={timeText} onChange={setTimeText} />
              </div>
              <Button
                type="button"
                className="rem-set"
                disabled={!dateValid || !messageReady}
                onClick={() => {
                  if (moment !== null) onSet(moment);
                }}
              >
                Set reminder
              </Button>
            </div>
          )}
          {mode === 'on' && (
            <p className="rem-hint muted" data-invalid={!dateValid || undefined}>
              {dateValid
                ? 'You will be reminded on ' + describeMoment(moment!) + '.'
                : 'Choose a date and time between now and a year from now.'}
            </p>
          )}
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
