import { Link } from 'react-router-dom';
import { ShieldKeyhole20Regular } from '../../components/ui/appIcons';
import type { SecurityProfile } from '../../domain/security';
import { Button } from '../../components/primitives';

const labels: Record<SecurityProfile['setupMissing'][number], string> = {
  totp: 'an authenticator app',
  passkey: 'a passkey',
  'recovery-email': 'a recovery email',
  phone: 'a recovery phone number',
  'backup-codes': 'saved backup codes',
};

/** The hourly nudge: what is still missing, a way to the Security settings, and a way to be reminded later. */
export function SecurityReminder({
  missing,
  onDismiss,
}: {
  missing: SecurityProfile['setupMissing'];
  onDismiss: () => void;
}) {
  return (
    <aside
      className="security-reminder"
      role="status"
      aria-live="polite"
      aria-label="Security setup reminder"
    >
      <span className="security-reminder-icon" aria-hidden="true">
        <ShieldKeyhole20Regular />
      </span>
      <div className="security-reminder-body">
        <strong>Finish securing your account</strong>
        <p>
          You can still add {missing.map((item) => labels[item]).join(', ')}. They are how you get
          back in if you lose your password manager or phone.
        </p>
        <div className="security-reminder-actions">
          <Link
            className="button button-primary"
            to="/settings?section=security"
            onClick={onDismiss}
          >
            Open security settings
          </Link>
          <Button variant="ghost" onClick={onDismiss}>
            Remind me later
          </Button>
        </div>
      </div>
    </aside>
  );
}
