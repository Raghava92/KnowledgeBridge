import { Presence } from '../../motion/Presence';
import { MotionPopup } from '../../motion/MotionPopup';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import {
  MAX_REMINDER_DAYS,
  dateValue,
  describeMoment,
  momentFrom,
  usableMoment,
} from '../../domain/reminderWhen';
import { DateField, TimeField } from '../../components/ui/DateTimeFields';

const presets = [
  { label: '5 minutes', short: '5 min', minutes: 5 },
  { label: '10 minutes', short: '10 min', minutes: 10 },
  { label: '15 minutes', short: '15 min', minutes: 15 },
  { label: '20 minutes', short: '20 min', minutes: 20 },
  { label: '30 minutes', short: '30 min', minutes: 30 },
  { label: '1 hour', short: '1 hr', minutes: 60 },
  { label: '2 hours', short: '2 hr', minutes: 120 },
  { label: '5 hours', short: '5 hr', minutes: 300 },
] as const;

/** "Remind me" with the usual choices (5, 10, 15, 20, 30, 60 minutes, 2 and 5 hours), a custom time in hours, minutes and seconds, and a date with a time. */
export function RemindMenu({
  label = 'Remind me',
  disabled = false,
  onPick,
}: {
  label?: string;
  disabled?: boolean;
  onPick: (seconds: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('45');
  const [seconds, setSeconds] = useState('0');
  const [dateText, setDateText] = useState(() => dateValue(new Date(Date.now() + 86_400_000)));
  const [timeText, setTimeText] = useState('09:00');
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !holder.current?.contains(event.target) &&
        !(event.target instanceof Element && event.target.closest('[data-fluent-popover]'))
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const custom = Math.round(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds));
  const customValid =
    Number.isFinite(custom) && custom >= 5 && custom <= 3600 * 24 * MAX_REMINDER_DAYS;
  const moment = momentFrom(dateText, timeText);
  const dateValid = usableMoment(moment);
  const panel = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  // The panel opens upward when there is more room above the bell than below it, so it is never cut off.
  useLayoutEffect(() => {
    if (!open || !panel.current || !holder.current) return;
    const bell = holder.current.getBoundingClientRect();
    const height = panel.current.offsetHeight;
    setAbove(
      window.innerHeight - bell.bottom < height + 16 && bell.top > window.innerHeight - bell.bottom,
    );
  }, [open]);
  function pick(value: number) {
    setOpen(false);
    onPick(value);
  }
  return (
    <div className="remind-menu" ref={holder}>
      <Button
        variant="ghost"
        iconOnly
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        <Alert20Regular aria-hidden="true" />
      </Button>
      <Presence>
        {open && (
          <MotionPopup
            key="reminder"
            ref={panel}
            className="remind-panel"
            data-above={above || undefined}
            role="menu"
            aria-label="Remind me in"
          >
            <p className="remind-heading">Remind me in</p>
            <div className="remind-grid">
              {presets.map((preset) => (
                <button
                  key={preset.minutes}
                  type="button"
                  role="menuitem"
                  aria-label={preset.label}
                  onClick={() => pick(preset.minutes * 60)}
                >
                  {preset.short}
                </button>
              ))}
            </div>
            <div className="remind-custom">
              <span>Custom</span>
              <div className="remind-line">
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
                    h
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
                <Button className="remind-set" disabled={!customValid} onClick={() => pick(custom)}>
                  Set
                </Button>
              </div>
            </div>
            <div className="remind-custom">
              <span>On a date</span>
              <div className="remind-fields remind-pickers">
                <DateField
                  label="Date"
                  value={dateText}
                  min={dateValue(new Date())}
                  max={dateValue(new Date(Date.now() + MAX_REMINDER_DAYS * 86_400_000))}
                  onChange={setDateText}
                />
                <TimeField label="Time" value={timeText} onChange={setTimeText} />
              </div>
              <div className="remind-line">
                <p className="remind-hint muted" data-invalid={!dateValid || undefined}>
                  {dateValid
                    ? describeMoment(moment!)
                    : 'Choose a date and time up to a year ahead.'}
                </p>
                <Button
                  className="remind-set"
                  disabled={!dateValid}
                  onClick={() => {
                    if (moment !== null) pick(Math.round((moment - Date.now()) / 1000));
                  }}
                >
                  Set
                </Button>
              </div>
            </div>
          </MotionPopup>
        )}
      </Presence>
    </div>
  );
}
