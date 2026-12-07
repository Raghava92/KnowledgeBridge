import { useState } from 'react';
import { Alert20Regular } from '../../components/ui/appIcons';
import { describeDuration, shortName } from '../../domain/reminderCommand';
import { MAX_REMINDER_DAYS, dateValue, momentFrom, timeValue } from '../../domain/reminderWhen';
import { DateField, TimeField } from '../../components/ui/DateTimeFields';
import type { ReminderInput } from '../../services/alertsService';
import { Button } from '../../components/primitives';
import { LinkPicker } from './LinkPicker';
import type { LinkTarget } from './LinkPicker';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { announce } from './announce';
import { useNotifications } from './useNotifications';

const presets = [
  { label: '5 min', seconds: 300 },
  { label: '10 min', seconds: 600 },
  { label: '15 min', seconds: 900 },
  { label: '20 min', seconds: 1200 },
  { label: '30 min', seconds: 1800 },
  { label: '1 hour', seconds: 3600 },
  { label: '2 hours', seconds: 7200 },
  { label: '5 hours', seconds: 18000 },
] as const;
const MIN_SECONDS = 5;
const MAX_SECONDS = 3600 * 24 * 365;

/**
 * A new reminder from the Notifications page: what to remember, optionally one thing it opens (a chat, a note, knowledge,
 * a plugin, a model or a page, picked in one search), and when: in a while (the usual choices or hours, minutes and
 * seconds) or at a date and time. The buttons sit on the right.
 */
/**
 * Every pick goes into links; the first chat and the first note also fill their own fields (so a note or chat shows its
 * reminders), and the first other pick fills the single link that older views read.
 */
function linkFields(targets: readonly LinkTarget[]): Partial<ReminderInput> {
  if (!targets.length) return {};
  const out: Partial<ReminderInput> = {
    links: targets.map((target) => ({
      title: shortName(target.title),
      // A chat link carries its title, so a chat that was cleared still opens with its name.
      to: (target.id.startsWith('chat-')
        ? target.to + '&title=' + encodeURIComponent(shortName(target.title))
        : target.to
      ).slice(0, 299),
    })),
  };
  const chat = targets.find((target) => target.id.startsWith('chat-'));
  const note = targets.find((target) => target.id.startsWith('note-'));
  const other = targets.find(
    (target) => !target.id.startsWith('chat-') && !target.id.startsWith('note-'),
  );
  if (chat)
    Object.assign(out, { chatId: chat.id.slice('chat-'.length), chatTitle: shortName(chat.title) });
  if (note)
    Object.assign(out, { noteId: note.id.slice('note-'.length), noteTitle: shortName(note.title) });
  if (other)
    Object.assign(out, { link: other.to.slice(0, 299), linkTitle: shortName(other.title) });
  return out;
}

export function ReminderForm() {
  const { addReminder } = useNotifications();
  const [text, setText] = useState('');
  const [targets, setTargets] = useState<LinkTarget[]>([]);
  const [mode, setMode] = useState<'in' | 'at'>('in');
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('5');
  const [seconds, setSeconds] = useState('0');
  const [atDate, setAtDate] = useState(() => dateValue(new Date(Date.now() + 3600_000)));
  const [atTime, setAtTime] = useState(() => timeValue(new Date(Date.now() + 3600_000)));

  const inSeconds = Math.round(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds));
  const atMoment = momentFrom(atDate, atTime);
  const wait =
    mode === 'in'
      ? inSeconds
      : atMoment !== null
        ? Math.round((atMoment - Date.now()) / 1000)
        : NaN;
  const timeValid = Number.isFinite(wait) && wait >= MIN_SECONDS && wait <= MAX_SECONDS;
  const ready = text.trim().length > 0 && timeValid && !addReminder.isPending;
  const chosen = presets.find((preset) => preset.seconds === inSeconds);

  function setTimer(total: number) {
    setHours(String(Math.floor(total / 3600)));
    setMinutes(String(Math.floor((total % 3600) / 60)));
    setSeconds(String(total % 60));
  }
  function reset() {
    setText('');
    setTargets([]);
    setMode('in');
    setTimer(300);
    setAtDate(dateValue(new Date(Date.now() + 3600_000)));
    setAtTime(timeValue(new Date(Date.now() + 3600_000)));
    addReminder.reset();
  }
  function submit() {
    if (!ready) return;
    const due = new Date(mode === 'in' ? Date.now() + inSeconds * 1000 : atMoment!);
    const input: ReminderInput = {
      title: text.trim(),
      dueAt: due.toISOString(),
      ...linkFields(targets),
    };
    addReminder.mutate(input, {
      onSuccess: () => {
        announce(
          'Reminder set',
          '“' +
            input.title +
            '” ' +
            (mode === 'in' ? 'in ' + describeDuration(inSeconds) + ', ' : '') +
            'at ' +
            due.toLocaleString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
              second: '2-digit',
              ...(mode === 'at' ? { month: 'short', day: 'numeric' } : {}),
            }) +
            '.',
        );
        reset();
      },
    });
  }
  const summary = !timeValid
    ? mode === 'in'
      ? 'Choose a time between 5 seconds and a year.'
      : 'Choose a date and time up to a year from now.'
    : 'You will be reminded ' +
      (mode === 'in' ? 'in ' + describeDuration(inSeconds) + ', ' : '') +
      'at ' +
      new Date(Date.now() + wait * 1000).toLocaleString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        ...(wait > 43_200 ? { month: 'short', day: 'numeric' } : {}),
      }) +
      '.';

  return (
    <section className="rem-form" aria-label="New reminder">
      <h2 className="rem-form-title">
        <Alert20Regular aria-hidden="true" />
        New reminder
      </h2>
      <label className="form-field">
        <span className="field-label">What to remember</span>
        <input
          aria-label="Remind me to"
          maxLength={300}
          placeholder="Call finance about the invoice"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
        />
      </label>
      <div className="form-field">
        <span className="field-label">
          Link to <span className="muted">(optional)</span>
        </span>
        <LinkPicker value={targets} onChange={setTargets} />
      </div>
      <div className="rem-form-when">
        <div className="rem-modes" role="radiogroup" aria-label="When">
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'in'}
            onClick={() => setMode('in')}
          >
            In a while
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'at'}
            onClick={() => setMode('at')}
          >
            At a time
          </button>
        </div>
        {mode === 'in' ? (
          <>
            <div className="rem-presets" role="group" aria-label="Quick choices">
              {presets.map((preset) => (
                <button
                  key={preset.seconds}
                  type="button"
                  aria-pressed={chosen?.seconds === preset.seconds}
                  onClick={() => setTimer(preset.seconds)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="rem-custom">
              <span className="field-label">Custom</span>
              <div className="remind-fields">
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
                  hr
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
                  min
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
                  sec
                </label>
              </div>
            </div>
          </>
        ) : (
          <div className="rem-custom">
            <span className="field-label">Date and time</span>
            <div className="remind-fields rem-at">
              <DateField
                label="Date"
                value={atDate}
                min={dateValue(new Date())}
                max={dateValue(new Date(Date.now() + MAX_REMINDER_DAYS * 86_400_000))}
                onChange={setAtDate}
              />
              <TimeField label="Time" value={atTime} onChange={setAtTime} />
            </div>
          </div>
        )}
      </div>
      <p className="rem-form-summary muted" role="status" data-invalid={!timeValid || undefined}>
        {summary}
      </p>
      {addReminder.error && <ServiceFailure error={addReminder.error} />}
      <div className="rem-form-actions">
        <Button variant="secondary" disabled={addReminder.isPending} onClick={reset}>
          Clear
        </Button>
        <Button disabled={!ready} busy={addReminder.isPending} onClick={submit}>
          <Alert20Regular aria-hidden="true" />
          Set reminder
        </Button>
      </div>
    </section>
  );
}
