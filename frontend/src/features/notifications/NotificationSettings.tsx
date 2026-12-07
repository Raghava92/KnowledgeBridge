import { useEffect, useState, useSyncExternalStore } from 'react';
import { AlertOff20Regular, AlertOn20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Switch } from '../../components/ui/Switch';
import {
  OS_NOTIFICATIONS_EVENT,
  enableOsNotifications,
  doNotDisturb,
  setDoNotDisturb,
  watchDoNotDisturb,
  osNotificationsWanted,
  osPermission,
  testOsNotification,
} from './osNotifications';

const status: Record<ReturnType<typeof osPermission>, string> = {
  granted: 'Allowed by your browser.',
  default: 'Your browser asks for permission the first time.',
  denied: 'Blocked by your browser. Allow notifications for this site, then reload.',
  unsupported: 'Not supported in this browser.',
};

/** The desktop notification state, kept in step across every switch that shows it. */
function useOsNotifications() {
  const read = () => ({ wanted: osNotificationsWanted(), permission: osPermission() });
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState(read());
    window.addEventListener(OS_NOTIFICATIONS_EVENT, update);
    return () => window.removeEventListener(OS_NOTIFICATIONS_EVENT, update);
  }, []);
  const on = state.wanted && state.permission === 'granted';
  return {
    ...state,
    on,
    set: (value: boolean) => {
      void enableOsNotifications(value);
    },
  };
}

/** Settings › Preferences › Personalization: desktop notifications, the browser's permission and a test notification. */
export function NotificationSettings() {
  const { wanted, permission, on, set } = useOsNotifications();
  return (
    <div className="settings-subsection" role="group" aria-labelledby="desktop-notifications-label">
      <div className="setting-row">
        <span id="desktop-notifications-label">Desktop notifications</span>
        <Switch
          label="Desktop notifications"
          checked={wanted && permission !== 'denied' && permission !== 'unsupported'}
          disabled={permission === 'unsupported' || permission === 'denied'}
          onChange={set}
          onHint="Turn desktop notifications off"
          offHint="Turn desktop notifications on"
        />
      </div>
      <p className="muted setting-help" role="status">
        {wanted ? status[permission] : 'Off. Notices still appear in the app.'}
      </p>
      {on && (
        <Button variant="secondary" onClick={testOsNotification}>
          Send test notification
        </Button>
      )}
    </div>
  );
}

export function DoNotDisturbToggle() {
  const quiet = useSyncExternalStore(watchDoNotDisturb, doNotDisturb);
  return (
    <Button
      iconOnly
      variant="secondary"
      className="desktop-notifications-toggle"
      aria-pressed={quiet}
      aria-label="Do not disturb"
      title={quiet ? 'Turn off Do not disturb' : 'Turn on Do not disturb'}
      onClick={() => setDoNotDisturb(!quiet)}
    >
      {quiet ? <AlertOff20Regular aria-hidden="true" /> : <AlertOn20Regular aria-hidden="true" />}
    </Button>
  );
}
