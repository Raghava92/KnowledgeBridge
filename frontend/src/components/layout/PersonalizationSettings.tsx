import { usePersonalization } from '../../app/PersonalizationProvider';
import { personalizationSchema } from '../../domain/personalization';
import { ToneSelect } from '../ui/ToneSelect';
import { Select } from '../ui/Select';
import { Button } from '../primitives';
import { Switch } from '../ui/Switch';
import { NotificationSettings } from '../../features/notifications/NotificationSettings';

export function PersonalizationSettings() {
  const { defaults, update, reset, error } = usePersonalization();
  return (
    <section
      className="appearance-settings personalization-settings"
      aria-labelledby="personalization-heading"
    >
      <h2 id="personalization-heading">Preferences</h2>
      <p className="muted setting-help">Used for every new chat on this device.</p>
      <label className="setting-row">
        <span>Default mode</span>
        <Select
          compact
          label="Default mode"
          value={defaults.mode}
          options={[
            { value: 'synthesis', label: 'AI' },
            { value: 'search', label: 'Search' },
          ]}
          onChange={(value) => {
            const mode = personalizationSchema.shape.mode.safeParse(value);
            if (mode.success) update({ mode: mode.data });
          }}
        />
      </label>
      <label className="setting-row">
        <span>Default tone</span>
        <ToneSelect
          label="Default tone"
          value={defaults.tone}
          onChange={(tone) => update({ tone })}
        />
      </label>
      {error && (
        <p role="status" className="field-error">
          {error}
        </p>
      )}
      <div className="setting-row">
        <span id="deep-default-label">Deep thinking in new chats</span>
        <Switch
          label="Deep thinking in new chats"
          checked={defaults.deepThinking}
          onChange={(deepThinking) => update({ deepThinking })}
          onHint="Start new chats without deep thinking"
          offHint="Start new chats with deep thinking"
        />
      </div>
      <div className="setting-row">
        <span>Regex in new chats</span>
        <Switch
          label="Regex in new chats"
          checked={defaults.regex}
          onChange={(regex) => update({ regex })}
          onHint="Start new chats without regex"
          offHint="Start new chats with regex"
        />
      </div>
      <div className="setting-row">
        <span>OCR in new chats</span>
        <Switch
          label="OCR in new chats"
          checked={defaults.ocr}
          onChange={(ocr) => update({ ocr })}
          onHint="Start new chats without OCR text"
          offHint="Start new chats with OCR text"
        />
      </div>
      <Button variant="secondary" onClick={reset}>
        Reset defaults
      </Button>
      <NotificationSettings />
    </section>
  );
}
