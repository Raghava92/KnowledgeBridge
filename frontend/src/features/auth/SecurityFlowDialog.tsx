import { useEffect, useRef, useState } from 'react';
import { Presence } from '../../motion/Presence';
import type { SecurityFlow, SecurityProof } from '../../domain/security';
import {
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordProblem,
} from '../../domain/passwordPolicy';
import { Dialog } from '../../components/primitives';
import { Button } from '../../components/primitives';
import {
  Fingerprint20Regular,
  QrCode20Regular,
  Chat20Regular,
  Password20Regular,
  Mail20Regular,
} from '../../components/ui/appIcons';
import { PasswordInput } from '../../components/ui/PasswordInput';

const STEP_MS = 30_000;
const RESEND_SECONDS = 60;
const choiceLabel = {
  totp: 'Authenticator',
  passkey: 'Passkey',
  sms: 'Text message',
  password: 'Password',
  'email-code': 'Email code',
} as const;
const choiceIcon = {
  totp: <QrCode20Regular aria-hidden="true" />,
  passkey: <Fingerprint20Regular aria-hidden="true" />,
  sms: <Chat20Regular aria-hidden="true" />,
  password: <Password20Regular aria-hidden="true" />,
  'email-code': <Mail20Regular aria-hidden="true" />,
} as const;
// Sign-in order: the first proofs (password, email code) before the second factors (authenticator, passkey, text message).
const choiceOrder = ['password', 'email-code', 'totp', 'passkey', 'sms'] as const;
const FIRST_STEP_TEXT =
  'First, confirm with your password or an email code. If you use a second factor, it is asked for next.';
const SECOND_STEP_TEXT = 'Now confirm with your second factor.';

/** A masked address or number. The dots are drawn, not typed, so they sit on one line whatever the font does with the bullet glyph. */
export function MaskedValue({ value }: { value: string }) {
  return (
    <bdi className="masked-value">
      {Array.from(value).map((char, index) =>
        char === '•' ? (
          <i key={index} className="mask-dot" aria-hidden="true" />
        ) : (
          <span key={index}>{char}</span>
        ),
      )}
      <span className="sr-only"> (hidden digits)</span>
    </bdi>
  );
}

type SecurityFlowProps = {
  flow: SecurityFlow | null;
  busy: boolean;
  error: string | null;
  advance: (proof?: SecurityProof) => Promise<void>;
  close: () => Promise<void>;
};

export function SecurityFlowDialog(props: SecurityFlowProps) {
  return (
    <Presence>
      {props.flow && props.flow.step !== 'complete' && (
        <SecurityPrompt key="security-flow" {...props} />
      )}
    </Presence>
  );
}

function SecurityPrompt({ flow, busy, error, advance, close }: SecurityFlowProps) {
  const input = useRef<HTMLInputElement>(null);
  const [expired, setExpired] = useState(false);
  const [staleNotice, setStaleNotice] = useState(false);
  const [fresh, setFresh] = useState('');
  const [repeat, setRepeat] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const authenticator =
    flow?.step === 'code' && flow.method === 'totp' && flow.purpose !== 'verify-authenticator';
  useEffect(() => {
    setExpired(false);
    setStaleNotice(false);
    setFresh('');
    setRepeat('');
    setProblem(null);
    if (input.current) input.current.value = '';
    if (!flow || flow.step === 'complete') return;
    setNow(Date.now());
    setResendAt(
      flow.step === 'code' && (flow.method === 'email' || flow.method === 'sms')
        ? Date.now() + RESEND_SECONDS * 1000
        : 0,
    );
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, Date.parse(flow.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [flow]);
  // An authenticator code is only valid for the current 30-second period. A code pasted earlier is cleared the moment its
  // period ends, so an expired code is never submitted by accident and the person is asked for the new one.
  useEffect(() => {
    if (!authenticator) return;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          if (input.current && input.current.value) {
            input.current.value = '';
            setStaleNotice(true);
          }
          schedule();
        },
        STEP_MS - (Date.now() % STEP_MS) + 50,
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [authenticator, flow]);
  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);
  if (!flow || flow.step === 'complete') return null;

  if (flow.step === 'new-password') {
    return (
      <Dialog
        open
        title="Choose a new password"
        description="The code was correct. Choose a new password; you will be signed out everywhere and sign in with it."
        busy={busy}
        onClose={() => {
          void close();
        }}
        className="security-dialog"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const broken =
              passwordProblem(fresh) ??
              (fresh !== repeat ? 'The two passwords do not match.' : null);
            setProblem(broken);
            if (!broken) {
              const value = fresh;
              setFresh('');
              setRepeat('');
              void advance({ kind: 'new-password', value });
            }
          }}
        >
          <div className="form-field">
            <label htmlFor="reset-new-password">New password</label>
            <PasswordInput
              id="reset-new-password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              required
              autoFocus
              value={fresh}
              onChange={(event) => setFresh(event.target.value)}
            />
            <small className="muted">{PASSWORD_HINT}</small>
          </div>
          <div className="form-field">
            <label htmlFor="reset-repeat-password">Repeat the new password</label>
            <PasswordInput
              id="reset-repeat-password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              required
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
            />
          </div>
          {expired && <p role="alert">This request expired. Close it and start again.</p>}
          {(problem || error) && (
            <p role="alert" className="field-error">
              {problem ?? error}
            </p>
          )}
          <div className="security-actions">
            <Button type="submit" busy={busy} disabled={expired}>
              Set new password
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void close();
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    );
  }

  const keyStep = flow.step === 'passkey' || flow.step === 'register-passkey';
  const recovering = flow.step === 'code' && flow.purpose === 'recover';
  const resetting = flow.step === 'code' && flow.purpose === 'reset';
  const confirming = flow.step === 'code' && flow.purpose === 'confirm-change';
  const backup = flow.step === 'code' && flow.method === 'backup';
  const delivered = flow.step === 'code' && (flow.method === 'email' || flow.method === 'sms');
  const title =
    flow.step === 'register-passkey'
      ? 'Create a passkey'
      : flow.step === 'password'
        ? 'Confirm it is you'
        : flow.step === 'passkey'
          ? 'Use your passkey'
          : recovering
            ? 'Recover your account'
            : resetting
              ? 'Check your email'
              : flow.purpose === 'verify-contact'
                ? 'Verify your contact'
                : confirming
                  ? flow.method === 'totp'
                    ? 'Enter your authenticator code'
                    : flow.method === 'email'
                      ? 'Check your email'
                      : 'Check your phone'
                  : flow.purpose === 'sign-in'
                    ? 'Two-factor verification'
                    : 'Enter your verification code';
  const pending =
    flow.step === 'code' || flow.step === 'password' || flow.step === 'passkey'
      ? (flow.alternatives ?? [])
      : [];
  const firstStep = flow.step === 'password' || (confirming && flow.method === 'email');
  const secondStep =
    (confirming && (flow.method === 'totp' || flow.method === 'sms')) ||
    (flow.step === 'passkey' && pending.some((choice) => choice === 'totp' || choice === 'sms'));
  const description = firstStep
    ? FIRST_STEP_TEXT
    : secondStep
      ? SECOND_STEP_TEXT
      : keyStep
        ? 'Your browser or password manager will open its own passkey window. KnowledgeBridge never receives your private key.'
        : recovering
          ? 'Recovery signs you out everywhere else and lets you replace your sign-in methods.'
          : resetting
            ? 'We sent a code to your account email address. Enter it to choose a new password.'
            : confirming
              ? 'This change needs a quick check that it is really you.'
              : flow.step === 'code' && flow.purpose === 'sign-in'
                ? 'Choose how to verify it is you.'
                : 'Enter the code to continue.';
  const label = flow.step === 'password' ? 'Password' : backup ? 'Backup code' : 'One-time code';
  const textual = flow.step === 'password' || backup;
  const alternatives = pending;
  // Ways to complete this step (the current one and the alternatives) are shown as tabs, so the person chooses with one click.
  const current =
    flow.step === 'passkey'
      ? 'passkey'
      : flow.step === 'password'
        ? 'password'
        : flow.step === 'code'
          ? flow.method === 'totp'
            ? 'totp'
            : flow.method === 'sms'
              ? 'sms'
              : flow.method === 'email' && flow.purpose === 'confirm-change'
                ? 'email-code'
                : null
          : null;
  const choices =
    current && alternatives.length > 0
      ? choiceOrder.filter((choice) => choice === current || alternatives.includes(choice))
      : [];
  return (
    <Dialog
      open
      title={title}
      description={description}
      busy={busy}
      onClose={() => {
        void close();
      }}
      className="security-dialog"
    >
      {choices.length > 1 && (
        <nav className="pivot-tabs dialog-choices" aria-label="Verification method">
          {choices.map((choice) => (
            <Button
              key={choice}
              variant="ghost"
              aria-pressed={choice === current}
              disabled={busy || expired}
              onClick={() => {
                if (choice !== current) void advance({ kind: 'switch', to: choice });
              }}
            >
              {choiceIcon[choice]}
              <span>{choiceLabel[choice]}</span>
            </Button>
          ))}
        </nav>
      )}
      {flow.step === 'code' && (
        <>
          <p>
            {flow.method === 'totp' ? (
              flow.purpose === 'sign-in' || confirming ? null : (
                'Use the code from your authenticator app.'
              )
            ) : backup ? (
              'Enter one of the backup codes you saved. Each code works once.'
            ) : flow.purpose === 'recover' ? (
              'If this account has a recovery email, a code was sent to it. Enter the code.'
            ) : (
              <>
                Use the code sent{' '}
                {flow.destination ? (
                  <>
                    to <MaskedValue value={flow.destination} />
                  </>
                ) : (
                  `by ${flow.method === 'sms' ? 'SMS' : 'email'}`
                )}
                .
              </>
            )}
          </p>
          {flow.devDelivery && (
            <p className="security-notice" role="note">
              <strong>Development mode:</strong> nothing was sent. This server has no{' '}
              {flow.method === 'sms' ? 'SMS (Twilio)' : 'email (SMTP)'} provider set up, so the code
              is printed in the backend console. Look for <code>[DEV DELIVERY</code> there.
            </p>
          )}
          {!expired && flow.qrImage && (
            <img
              className="security-qr"
              src={flow.qrImage}
              alt="Scan this setup QR code with your authenticator app"
            />
          )}
          {!expired && flow.setupKey && (
            <p>
              Manual setup key: <code className="security-setup-key">{flow.setupKey}</code>
            </p>
          )}
          {flow.qrImage && (
            <p className="muted">
              Keep this QR code and setup key private. Setup is complete only after the code is
              verified.
            </p>
          )}
        </>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const value = input.current?.value ?? '';
          if (input.current) input.current.value = '';
          setStaleNotice(false);
          void advance(
            keyStep ? undefined : { kind: flow.step === 'password' ? 'password' : 'code', value },
          );
        }}
      >
        {!keyStep && (
          <div className="form-field">
            <label htmlFor="security-proof">{label}</label>
            <input
              ref={input}
              id="security-proof"
              type={flow.step === 'password' ? 'password' : 'text'}
              inputMode={textual ? undefined : 'numeric'}
              autoComplete={
                flow.step === 'password' ? 'current-password' : backup ? 'off' : 'one-time-code'
              }
              spellCheck={false}
              autoCapitalize={backup ? 'characters' : 'off'}
              maxLength={flow.step === 'password' ? 128 : backup ? 24 : 8}
              pattern={
                flow.step === 'password'
                  ? undefined
                  : backup
                    ? '[A-Za-z0-9 \\-]{10,24}'
                    : '[0-9]{6,8}'
              }
              required
              disabled={busy || expired}
              autoFocus
              onChange={() => setStaleNotice(false)}
            />
          </div>
        )}
        {staleNotice && (
          <p role="status" className="muted">
            That code expired. Enter the new code from your authenticator app.
          </p>
        )}
        {expired && <p role="alert">This request expired. Close it and start again.</p>}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="security-actions">
          <Button type="submit" busy={busy} disabled={expired}>
            {keyStep ? 'Continue with passkey' : 'Verify and continue'}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              void close();
            }}
          >
            Cancel
          </Button>
        </div>
        {delivered && (
          <div className="security-alternatives">
            {delivered && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy || expired || wait > 0}
                onClick={() => {
                  void advance({ kind: 'resend' });
                }}
              >
                {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
              </Button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
