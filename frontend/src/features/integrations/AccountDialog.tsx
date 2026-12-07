import { useState } from 'react';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/ui/Dialog';
import { PasswordInput } from '../../components/ui/PasswordInput';
import type { ServiceError } from '../../services/errors';

/**
 * Connect my account: the person pastes a personal token or API key from their own account on the plugin's service. The
 * server tries it on the plugin's MCP server before storing it encrypted; it is used only for this person's questions and
 * tool calls, and never shown again.
 */
export function AccountDialog({
  name,
  homepage,
  busy,
  error,
  onConnect,
  onClose,
}: {
  name: string;
  homepage?: string | null | undefined;
  busy: boolean;
  error: ServiceError | null;
  onConnect: (token: string) => void;
  onClose: () => void;
}) {
  const [token, setToken] = useState('');
  return (
    <Dialog
      open
      title={'Connect your ' + name + ' account'}
      busy={busy}
      onClose={onClose}
      className="account-dialog"
      description="Use your own account, so answers and tools see exactly what you can see there."
    >
      <form
        className="account-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (token.trim()) onConnect(token.trim());
        }}
      >
        <div className="form-field">
          <label htmlFor="plugin-account-token">Personal access token or API key</label>
          <PasswordInput
            id="plugin-account-token"
            autoComplete="off"
            spellCheck={false}
            maxLength={4096}
            required
            value={token}
            onChange={(event) => setToken(event.target.value)}
            disabled={busy}
          />
          <small className="muted">
            Create one in your {name} account settings
            {homepage ? (
              <>
                {' '}
                (
                <a className="text-link" href={homepage} target="_blank" rel="noopener noreferrer">
                  open {name}
                </a>
                )
              </>
            ) : null}
            . It is checked first, stored encrypted and never shown again. Services that only allow
            browser sign-in (OAuth) need their workspace key from an administrator instead.
          </small>
        </div>
        {error && (
          <p role="alert" className="field-error">
            {error.code === 'not-found'
              ? 'This plugin is not available to you.'
              : 'The service did not accept this token. Check it and try again.'}
          </p>
        )}
        <div className="security-actions">
          <Button type="submit" busy={busy} disabled={!token.trim()}>
            Connect
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
