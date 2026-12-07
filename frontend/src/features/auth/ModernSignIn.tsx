import { useEffect, useState } from 'react';
import { Button } from '../../components/primitives';
import { normalizeServiceError } from '../../services/errors';
import type { SecurityService } from '../../services/securityService';
import type { publicAuthSchema, StartOptions } from '../../domain/security';
import { FirstAdmin } from './FirstAdmin';

const noStart: StartOptions = {
  firstAdmin: false,
  setupTokenRequired: false,
  adminRecovery: false,
  signUp: false,
  demo: [],
};
import type { z } from 'zod';
import { useSecurityAction } from './useSecurityAction';
import { SecurityFlowDialog } from './SecurityFlowDialog';
import { useSession } from './SessionProvider';
import { PasswordInput } from '../../components/ui/PasswordInput';

const methodLabels = { password: 'Password', 'email-code': 'Email code', passkey: 'Passkey' };
type PublicAuth = z.infer<typeof publicAuthSchema>;
type Panel = 'sign-in' | 'recover' | 'forgot' | 'first-admin' | 'replace-admin' | 'sign-up';
/** The provider's mark beside "Continue with …": Microsoft's four squares, Google's G, or the first letter. */
function SsoMark({ id }: { id: string }) {
  if (id === 'microsoft')
    return (
      <svg className="login-sso-mark" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="1" y="1" width="8.5" height="8.5" fill="#F25022" />
        <rect x="10.5" y="1" width="8.5" height="8.5" fill="#7FBA00" />
        <rect x="1" y="10.5" width="8.5" height="8.5" fill="#00A4EF" />
        <rect x="10.5" y="10.5" width="8.5" height="8.5" fill="#FFB900" />
      </svg>
    );
  if (id === 'google')
    return (
      <svg className="login-sso-mark" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.8-2.1 5.1-4.4 6.6v5.5h7.1c4.2-3.9 6.6-9.6 6.6-16.1z"
        />
        <path
          fill="#34A853"
          d="M24 46c5.9 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.5 46 24 46z"
        />
        <path
          fill="#FBBC05"
          d="M11.8 28.3c-.4-1.3-.7-2.8-.7-4.3s.3-3 .7-4.3V14H4.5C3 17 2 20.4 2 24s1 7 2.5 10l7.3-5.7z"
        />
        <path
          fill="#EA4335"
          d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.5 2 8.1 6.9 4.5 14l7.3 5.7c1.7-5.2 6.5-9 12.2-9z"
        />
      </svg>
    );
  return (
    <span className="login-sso-mark login-sso-letter" aria-hidden="true">
      {id.charAt(0).toUpperCase()}
    </span>
  );
}

const ssoProblems: Record<string, string> = {
  cancelled: 'Single sign-on was cancelled.',
  expired: 'That sign-in took too long. Try again.',
  unavailable: 'This sign-in option is not available right now.',
  'no-account': 'No account matches that address. Ask an administrator for access.',
  'unverified-email': 'Your provider did not confirm your email address.',
  locked: 'This account is temporarily locked. Try again later.',
  failed: 'Single sign-on did not finish. Try again or use another method.',
};

export function ModernSignIn({ service }: { service: SecurityService }) {
  const { confirmServerSession } = useSession();
  const [methods, setMethods] = useState<PublicAuth['methods']>([]);
  const [unavailable, setUnavailable] = useState<PublicAuth['unavailable']>([]);
  const [recovery, setRecovery] = useState<PublicAuth['recovery']>([]);
  const [method, setMethod] = useState<'password' | 'email-code' | 'passkey'>('password');
  const [panel, setPanel] = useState<Panel>('sign-in');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [sso, setSso] = useState<PublicAuth['sso']>([]);
  const [ssoProblem, setSsoProblem] = useState<string | null>(null);
  const [start, setStart] = useState<StartOptions>(noStart);
  const [demoBusy, setDemoBusy] = useState<'ADMIN' | 'USER' | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);
  async function demoSignIn(role: 'ADMIN' | 'USER') {
    setDemoBusy(role);
    setDemoError(null);
    try {
      await service.demoSignIn(role);
      await confirmServerSession();
    } catch (caught) {
      setDemoError(normalizeServiceError(caught).message);
    } finally {
      setDemoBusy(null);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    // Optional extras: a server without them simply offers none.
    const options =
      typeof service.start === 'function'
        ? service.start(controller.signal)
        : Promise.resolve(noStart);
    void options
      .then((value) => {
        if (!controller.signal.aborted) setStart(value);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [service, retry]);
  const action = useSecurityAction(service, async (result) => {
    if (result === 'updated') {
      setPanel('sign-in');
      setMethod('password');
      setNotice('Your password was changed. Sign in with the new password.');
      return;
    }
    await confirmServerSession();
  });
  useEffect(() => {
    const controller = new AbortController();
    setMethods([]);
    setError(null);
    void service
      .publicConfiguration(controller.signal)
      .then((config) => {
        if (controller.signal.aborted) return;
        const missing = config.unavailable ?? [];
        setMethods(config.methods);
        setUnavailable(missing);
        setRecovery(config.recovery ?? []);
        setSso(config.sso ?? []);
        setMethod(
          config.methods.find((value) => !missing.includes(value)) ??
            config.methods[0] ??
            'password',
        );
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(normalizeServiceError(caught).message);
      });
    return () => controller.abort();
  }, [service, retry]);
  // Back from a single sign-on provider: continue with the step it left, or say why it stopped.
  const resume = action.resume;
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('sso');
    if (!outcome) return;
    params.delete('sso');
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + (params.size ? '?' + params : '') + window.location.hash,
    );
    if (outcome === 'continue') void resume((signal) => service.ssoResult(signal));
    else setSsoProblem(ssoProblems[outcome] ?? ssoProblems.failed!);
  }, [service, resume]);
  const busy = action.busy || Boolean(action.flow);
  const emailOf = (button: HTMLElement) =>
    String(new FormData(button.closest('form') ?? undefined).get('email') ?? '').trim();

  if (panel === 'first-admin' || panel === 'replace-admin') {
    return (
      <FirstAdmin
        service={service}
        tokenRequired={start.setupTokenRequired}
        replace={panel === 'replace-admin'}
        busy={busy}
        onCreated={(email, password) => {
          setStart((current) => ({ ...current, firstAdmin: false }));
          setPanel('sign-in');
          void action.begin({ action: 'login', email, method: 'password', password });
        }}
        onBack={() => setPanel('sign-in')}
      />
    );
  }

  if (panel === 'sign-up') {
    return (
      <>
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            setNotice(null);
            void action.begin({
              action: 'login',
              email: String(new FormData(event.currentTarget).get('email') ?? '').trim(),
              method: 'email-code',
            });
          }}
        >
          <fieldset className="form-fields" disabled={busy}>
            <h2 className="login-panel-title">Create an account</h2>
            <p>
              Enter your work email. We email you a code; your account is created when you enter it,
              as a member. An administrator can give you more access later.
            </p>
            <div className="form-field">
              <label htmlFor="sign-up-email">Work email</label>
              <input
                id="sign-up-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                required
              />
            </div>
            <div className="security-actions">
              <Button type="submit" busy={action.busy}>
                Email me a code
              </Button>
              <Button type="button" variant="ghost" onClick={() => setPanel('sign-in')}>
                Back to sign in
              </Button>
            </div>
          </fieldset>
          {!action.flow && action.error && (
            <p role="alert" className="field-error">
              {action.error}
            </p>
          )}
        </form>
        <SecurityFlowDialog {...action} />
      </>
    );
  }

  if (panel === 'recover') {
    return (
      <>
        <form className="login-form" onSubmit={(event) => event.preventDefault()}>
          <fieldset className="form-fields" disabled={busy}>
            <p>
              Lost your password manager or your phone? Recover your account with a backup code or
              your recovery email. You will be signed out everywhere else and can set up new sign-in
              methods.
            </p>
            <div className="form-field">
              <label htmlFor="recover-email">Work email</label>
              <input
                id="recover-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                required
              />
            </div>
            <div className="security-actions">
              {recovery.includes('backup-code') && (
                <Button
                  type="button"
                  busy={action.busy}
                  onClick={(event) => {
                    void action.begin({
                      action: 'login',
                      email: emailOf(event.currentTarget),
                      method: 'backup-code',
                    });
                  }}
                >
                  Use a backup code
                </Button>
              )}
              {recovery.includes('recovery-email') && (
                <Button
                  type="button"
                  variant="secondary"
                  busy={action.busy}
                  onClick={(event) => {
                    void action.begin({
                      action: 'login',
                      email: emailOf(event.currentTarget),
                      method: 'recovery-email',
                    });
                  }}
                >
                  Email my recovery address
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setPanel('sign-in')}>
                Back to sign in
              </Button>
            </div>
          </fieldset>
          {!action.flow && action.error && (
            <p role="alert" className="field-error">
              {action.error}
            </p>
          )}
        </form>
        <SecurityFlowDialog {...action} />
      </>
    );
  }

  if (panel === 'forgot') {
    return (
      <>
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            void action.begin({
              action: 'login',
              email: String(new FormData(event.currentTarget).get('email') ?? '').trim(),
              method: 'password-reset',
            });
          }}
        >
          <fieldset className="form-fields" disabled={busy}>
            <p>
              Forgot your password? We will email a code to your account address (not your recovery
              address). Enter it, then choose a new password. You can still be asked for your second
              factor when you sign in.
            </p>
            {unavailable.includes('email-code') && (
              <p className="security-notice" role="note">
                Email is not set up on this server yet, so a code cannot be sent. Ask an
                administrator to reset your password, or use a backup code.
              </p>
            )}
            <div className="form-field">
              <label htmlFor="forgot-email">Work email</label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                required
              />
            </div>
            <div className="security-actions">
              <Button
                type="submit"
                busy={action.busy}
                disabled={unavailable.includes('email-code')}
              >
                Email me a code
              </Button>
              <Button type="button" variant="ghost" onClick={() => setPanel('sign-in')}>
                Back to sign in
              </Button>
            </div>
          </fieldset>
          {!action.flow && action.error && (
            <p role="alert" className="field-error">
              {action.error}
            </p>
          )}
        </form>
        <SecurityFlowDialog {...action} />
      </>
    );
  }

  const methodUnavailable = unavailable.includes(method);
  return (
    <>
      <form
        className="login-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (methodUnavailable) return;
          const values = new FormData(event.currentTarget);
          const password = String(values.get('password') ?? '');
          const email = String(values.get('email') ?? '');
          const field = event.currentTarget.elements.namedItem('password');
          if (field instanceof HTMLInputElement) field.value = '';
          setNotice(null);
          void action.begin({
            action: 'login',
            email,
            method,
            ...(method === 'password' ? { password } : {}),
          });
        }}
      >
        {start.firstAdmin && (
          <div className="login-start" role="note">
            <p>
              <strong>This workspace has no administrator yet.</strong>
              Create the first one to set it up.
            </p>
            <Button
              type="button"
              onClick={() => {
                setNotice(null);
                setPanel('first-admin');
              }}
            >
              Create the first administrator
            </Button>
          </div>
        )}
        {start.demo.length > 0 && (
          <div className="login-start" role="group" aria-label="Demo accounts">
            <p>
              <strong>Development build.</strong> Try the app with a demo account (not available in
              production).
            </p>
            <div className="security-actions">
              {start.demo.map((option) => (
                <Button
                  key={option.role}
                  type="button"
                  variant="secondary"
                  busy={demoBusy === option.role}
                  disabled={busy || demoBusy !== null}
                  onClick={() => {
                    void demoSignIn(option.role);
                  }}
                >
                  Sign in as {option.label.toLowerCase()}
                </Button>
              ))}
            </div>
            {demoError && (
              <p role="alert" className="field-error">
                {demoError}
              </p>
            )}
          </div>
        )}
        <fieldset
          className="form-fields"
          disabled={action.busy || Boolean(action.flow) || !methods.length}
        >
          {notice && <p role="status">{notice}</p>}
          {ssoProblem && (
            <p role="alert" className="field-error">
              {ssoProblem}
            </p>
          )}
          <div className="form-field">
            <span id="login-method-label" className="field-label">
              Sign-in method
            </span>
            <div
              className="pivot-tabs login-methods"
              role="radiogroup"
              aria-labelledby="login-method-label"
            >
              {methods.map((value) => (
                <Button
                  key={value}
                  type="button"
                  variant="ghost"
                  role="radio"
                  aria-checked={method === value}
                  onClick={() => setMethod(value)}
                >
                  {methodLabels[value]}
                </Button>
              ))}
            </div>
          </div>
          {methodUnavailable && (
            <p className="security-notice" role="note">
              {methodLabels[method]} sign-in is not available on this server yet
              {method === 'email-code'
                ? ' (email is not set up). Ask an administrator to configure it.'
                : '.'}
            </p>
          )}
          <div className="form-field">
            <label htmlFor="secure-login-email">Work email</label>
            <input
              id="secure-login-email"
              name="email"
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              required
            />
          </div>
          {method === 'password' && (
            <div className="form-field">
              <label htmlFor="secure-login-password">Password</label>
              <PasswordInput
                id="secure-login-password"
                name="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </div>
          )}
          <div className="login-submit">
            <Button type="submit" busy={action.busy} disabled={methodUnavailable}>
              {method === 'email-code'
                ? 'Send sign-in code'
                : method === 'passkey'
                  ? 'Use a passkey'
                  : 'Sign in'}
            </Button>
          </div>
        </fieldset>
        {sso.length > 0 && (
          <div className="login-sso">
            <span className="login-sso-or">or</span>
            {sso.map((option) => (
              <a
                key={option.id}
                className="button button-secondary login-sso-link"
                href={'/api/security/sso/' + option.id + '/start'}
                aria-disabled={busy || undefined}
                onClick={(event) => {
                  if (busy) event.preventDefault();
                }}
              >
                <SsoMark id={option.id} />
                Continue with {option.name}
              </a>
            ))}
          </div>
        )}
        {!methods.length && !error && <p role="status">Loading sign-in options…</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>
              Retry
            </Button>
          </div>
        )}
        {!action.flow && action.error && (
          <p role="alert" className="field-error">
            {action.error}
          </p>
        )}
        <p className="login-help">
          {start.signUp && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setNotice(null);
                setPanel('sign-up');
              }}
            >
              New here? Create an account
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setNotice(null);
              setPanel('forgot');
            }}
          >
            Forgot your password?
          </Button>
          {recovery.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setNotice(null);
                setPanel('recover');
              }}
            >
              Can’t sign in? Recover your account
            </Button>
          )}
          {start.adminRecovery && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setNotice(null);
                setPanel('replace-admin');
              }}
            >
              Lost the administrator? Replace it
            </Button>
          )}
        </p>
      </form>
      <SecurityFlowDialog {...action} />
    </>
  );
}
