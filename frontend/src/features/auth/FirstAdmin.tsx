import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/primitives';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { normalizeServiceError } from '../../services/errors';
import type { SecurityService } from '../../services/securityService';

/**
 * The first administrator of a fresh workspace: name, work email and a password (and the setup token when the server was
 * given one). The server accepts this once, while no administrator exists; the new administrator is then signed in and asked
 * to set up a second factor like everyone else. With `replace` (demo installations whose administrator lost both
 * e-mail and password), the same form creates a new administrator with the setup token and moves the old ones to Trash.
 */
export function FirstAdmin({
  service,
  tokenRequired,
  replace = false,
  busy,
  onCreated,
  onBack,
}: {
  service: SecurityService;
  tokenRequired: boolean;
  replace?: boolean;
  busy: boolean;
  onCreated: (email: string, password: string) => void;
  onBack: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email') ?? '').trim();
    const password = String(values.get('password') ?? '');
    if (password !== String(values.get('repeat') ?? '')) {
      setProblem('The two passwords are different.');
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const name = String(values.get('name') ?? '').trim();
      const setupToken = String(values.get('token') ?? '').trim();
      if (replace) {
        await service.replaceAdmin({
          email,
          name,
          password,
          setupToken,
          removeOthers: values.get('remove-others') === 'on',
        });
      } else {
        await service.firstAdmin({
          email,
          name,
          password,
          ...(tokenRequired ? { setupToken } : {}),
        });
      }
      form.reset();
      onCreated(email, password);
    } catch (caught) {
      setProblem(normalizeServiceError(caught).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="login-form"
      onSubmit={(event) => {
        void submit(event);
      }}
      autoComplete="off"
    >
      <fieldset className="form-fields" disabled={busy || saving}>
        <h2 className="login-panel-title">
          {replace ? 'Replace the administrator' : 'Create the first administrator'}
        </h2>
        <p>
          {replace
            ? 'For demo installations where the administrator’s email or password is lost. Needs the setup token from the server. '
            : 'This account manages the workspace: people, groups, knowledge, AI models and plugins. '}
          Use at least 12 characters with upper- and lowercase letters, a number and a symbol.
        </p>
        <div className="form-field">
          <label htmlFor="first-admin-name">Name</label>
          <input id="first-admin-name" name="name" autoComplete="name" maxLength={120} />
        </div>
        <div className="form-field">
          <label htmlFor="first-admin-email">Work email</label>
          <input
            id="first-admin-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="first-admin-password">Password</label>
          <PasswordInput
            id="first-admin-password"
            name="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="first-admin-repeat">Repeat the password</label>
          <PasswordInput
            id="first-admin-repeat"
            name="repeat"
            autoComplete="new-password"
            maxLength={128}
            required
          />
        </div>
        {(tokenRequired || replace) && (
          <div className="form-field">
            <label htmlFor="first-admin-token">Setup token</label>
            <PasswordInput
              id="first-admin-token"
              name="token"
              autoComplete="off"
              maxLength={200}
              required
            />
            <small className="muted">
              The value of KB_SETUP_TOKEN on the server; ask the person who installed it.
            </small>
          </div>
        )}
        {replace && (
          <label className="check-row">
            <input type="checkbox" name="remove-others" defaultChecked />
            <span>
              Move the current administrators to Trash (their sessions end; the new administrator
              can restore them from People)
            </span>
          </label>
        )}
        {problem && (
          <p role="alert" className="field-error">
            {problem}
          </p>
        )}
        <div className="security-actions">
          <Button type="submit" busy={saving}>
            {replace ? 'Replace and sign in' : 'Create and sign in'}
          </Button>
          <Button type="button" variant="ghost" onClick={onBack}>
            Back to sign in
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
