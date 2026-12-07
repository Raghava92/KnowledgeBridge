import { useSearchParams } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Fingerprint20Regular,
  Password20Regular,
  Mail20Regular,
  Phone20Regular,
  QrCode20Regular,
  Key20Regular,
  ShieldKeyhole20Regular,
  ShieldCheckmark20Regular,
  Alert20Regular,
  Delete20Regular,
  Add20Regular,
  SignOut20Regular,
  ArrowSync20Regular,
} from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { Switch } from '../../components/ui/Switch';
import { Tabs } from '../../components/primitives';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { useSecurityAction } from '../auth/useSecurityAction';
import { SecurityFlowDialog, MaskedValue } from '../auth/SecurityFlowDialog';
import { StepUpSwitch } from './StepUpSwitch';
import { BackupCodesPanel } from './BackupCodesPanel';
import { PASSWORD_HINT } from '../../domain/passwordPolicy';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { DevicesPanel } from './DevicesPanel';
import { PhoneField } from './PhoneField';
import { Chip, SecurityRow } from './SecurityRow';
import type {
  SecurityCommand,
  SecurityProfile,
  WorkspaceSecurityPolicy,
} from '../../domain/security';
import { ServiceError, normalizeServiceError } from '../../services/errors';
import '../auth/security.css';
import { PasswordInput } from '../../components/ui/PasswordInput';

type Preferences = Pick<SecurityProfile, 'passwordEnabled' | 'emailCodeEnabled' | 'mfa'>;
type Switches = { password: boolean; passkey: boolean; email: boolean; reminders: boolean };
type Tab = 'overview' | 'signin' | '2fa' | 'recovery' | 'devices' | 'workspace';
type SetupItem = 'totp' | 'passkey' | 'recovery-email' | 'phone' | 'backup-codes';

const initialPolicy: WorkspaceSecurityPolicy = {
  revision: 'unavailable',
  forceEmailMfa: false,
  allowSyncedPasskeys: true,
  allowHardwareKeys: true,
};
const allSetup: ReadonlyArray<SetupItem> = [
  'totp',
  'passkey',
  'recovery-email',
  'phone',
  'backup-codes',
];
const setupInfo: Record<SetupItem, { label: string; hint: string; tab: Tab; icon: ReactNode }> = {
  totp: {
    label: 'Authenticator app',
    hint: 'Codes from an app on your phone',
    tab: '2fa',
    icon: <QrCode20Regular />,
  },
  passkey: {
    label: 'Passkey',
    hint: 'Fingerprint, face or device PIN as a second factor',
    tab: '2fa',
    icon: <Fingerprint20Regular />,
  },
  'recovery-email': {
    label: 'Recovery email',
    hint: 'A second address to get back in',
    tab: 'recovery',
    icon: <Mail20Regular />,
  },
  phone: {
    label: 'Recovery number',
    hint: 'A phone number for text-message codes',
    tab: 'recovery',
    icon: <Phone20Regular />,
  },
  'backup-codes': {
    label: 'Backup codes',
    hint: 'Printable one-time codes',
    tab: 'recovery',
    icon: <Key20Regular />,
  },
};
const missingLabels = {
  passkey: 'a passkey',
  'recovery-email': 'a verified recovery email',
  phone: 'a verified recovery number',
  totp: 'an authenticator app',
} as const;

export function SecuritySettings() {
  const [searchParams] = useSearchParams();
  const { security, session } = useServices();
  const { user, expireSession, signOut } = useSession();
  const client = useQueryClient();
  const restriction = user?.restriction;
  const [tab, setTab] = useState<Tab>(
    restriction === 'setup' ? '2fa' : restriction ? 'recovery' : 'overview',
  );
  const requestedTab = searchParams.get('tab');
  useEffect(() => {
    if (
      !restriction &&
      (requestedTab === 'signin' ||
        requestedTab === '2fa' ||
        requestedTab === 'recovery' ||
        requestedTab === 'workspace' ||
        requestedTab === 'devices')
    )
      setTab(requestedTab);
  }, [requestedTab, restriction]);
  const profile = useQuery({
    queryKey: ['security-profile', user?.id],
    enabled: Boolean(security && user),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!security || !user) throw new ServiceError('unavailable');
      const result = await security.profile(signal);
      if (result.ownerId !== user.id) throw new ServiceError('forbidden');
      return result;
    },
  });
  const data = profile.isError ? undefined : profile.data;
  const effectivePolicy = data?.policy ?? initialPolicy;
  const [preferences, setPreferences] = useState<Preferences>({
    passwordEnabled: true,
    emailCodeEnabled: false,
    mfa: 'off',
  });
  const [policy, setPolicy] = useState(initialPolicy);
  // A workspace rule switched by the admin is saved at once (with the usual identity check).
  const policyEdited = useRef(false);
  const editPolicy = (next: Parameters<typeof setPolicy>[0]) => {
    policyEdited.current = true;
    setPolicy(next);
  };
  useEffect(() => {
    if (!policyEdited.current) return;
    policyEdited.current = false;
    begin({ action: 'workspace-policy', policy });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy]);
  const [status, setStatus] = useState('');
  const [codes, setCodes] = useState<{ list: string[]; replaced: boolean } | null>(null);
  const [switches, setSwitches] = useState<Switches>({
    password: true,
    passkey: true,
    email: true,
    reminders: true,
  });
  const [changingPassword, setChangingPassword] = useState(false);
  const [adding, setAdding] = useState<'phone' | 'recovery-email' | 'passkey' | null>(null);
  const hadCodes = (data?.backupCodes ?? 0) > 0;
  const action = useSecurityAction(security, async (result, completed) => {
    if (result !== 'updated') throw new ServiceError('invalid-response');
    if (completed.backupCodes) {
      setCodes({ list: completed.backupCodes, replaced: hadCodes });
      setTab('recovery');
    }
    setStatus('');
    setAdding(null);
    // A restricted session (no second factor yet, or recovery) may now be allowed to do more, or may have just ended;
    // re-reading the session updates the restriction, and a session that ended (new password) signs the person out.
    await client.invalidateQueries({ queryKey: ['session'] });
    await client.invalidateQueries({ queryKey: ['security-reminder'] });
    const refreshed = await profile.refetch();
    if (refreshed.error) throw refreshed.error;
    setStatus('Saved.');
  });
  const secondFactors = data?.secondFactors ?? [];
  useEffect(() => {
    if (!data) return;
    const preferred =
      data.mfa === 'sms' || data.mfa === 'totp' ? data.mfa : (secondFactors[0] ?? 'off');
    setPreferences({
      passwordEnabled: data.passwordEnabled,
      emailCodeEnabled: data.emailCodeEnabled,
      mfa: preferred,
    });
    setPolicy(data.policy);
    setSwitches({
      password: data.secondFactorPassword,
      passkey: data.secondFactorPasskey,
      email: data.secondFactorEmail,
      reminders: data.remindersEnabled,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  useEffect(() => {
    if (profile.error instanceof ServiceError && profile.error.code === 'unauthenticated')
      expireSession();
  }, [profile.error, expireSession]);
  const disabled = !data || action.busy || Boolean(action.flow);
  function begin(command: SecurityCommand) {
    setStatus('');
    void action.begin(command);
  }
  const revision = data?.revision ?? 'unavailable';
  const missing = data?.passwordOffMissing ?? [];
  const passwordOffReady = missing.length === 0;
  const locked = data?.secondFactorLocked ?? false;
  const setupMissing = data?.setupMissing ?? [];
  const setupTotal = allSetup.length - (data?.secondFactorEnabled === false ? 1 : 0);
  const setupDone = setupTotal - setupMissing.length;
  const forced = effectivePolicy.forceEmailMfa;
  const dirty =
    Boolean(data) &&
    (preferences.passwordEnabled !== data?.passwordEnabled ||
      preferences.emailCodeEnabled !== data?.emailCodeEnabled ||
      switches.password !== data?.secondFactorPassword ||
      switches.passkey !== data?.secondFactorPasskey ||
      switches.email !== data?.secondFactorEmail ||
      switches.reminders !== data?.remindersEnabled ||
      (secondFactors.includes('totp') &&
        secondFactors.includes('sms') &&
        preferences.mfa !== data?.mfa));
  /** One preferences request carries every switch, so the Save button sends the whole current state. */
  function savePreferences(next: Partial<Switches> = {}) {
    const merged = { ...switches, ...next };
    begin({
      action: 'preferences',
      revision,
      ...preferences,
      ...(forced ? { passwordEnabled: false, emailCodeEnabled: true } : {}),
      secondFactorPassword: merged.password,
      secondFactorPasskey: merged.passkey,
      secondFactorEmail: merged.email,
      remindersEnabled: merged.reminders,
    });
  }
  function discard() {
    if (!data) return;
    setPreferences({
      passwordEnabled: data.passwordEnabled,
      emailCodeEnabled: data.emailCodeEnabled,
      mfa: data.mfa === 'sms' || data.mfa === 'totp' ? data.mfa : (secondFactors[0] ?? 'off'),
    });
    setSwitches({
      password: data.secondFactorPassword,
      passkey: data.secondFactorPasskey,
      email: data.secondFactorEmail,
      reminders: data.remindersEnabled,
    });
  }
  // Reminders stay on until setup is complete; once setup is done they can be switched off, and that is final.
  const remindersLocked = !data?.setupComplete || !data.remindersEnabled;
  const remindersHint = !data?.setupComplete
    ? 'On until setup is complete.'
    : data.remindersEnabled
      ? 'Setup is complete. Switching reminders off is final.'
      : 'Setup is complete and reminders are off.';
  // A change that is saved at once (reminders, workspace rules) shows its new value only while it is being confirmed. When the
  // identity check is closed, fails or ends, the switch goes back to what the server holds.
  useEffect(() => {
    if (action.flow || action.busy || !data) return;
    setPolicy(data.policy);
    setSwitches((current) => ({ ...current, reminders: data.remindersEnabled }));
  }, [action.flow, action.busy, data]);
  const secondFactorsOn = data?.secondFactorEnabled !== false;
  const shownSetup = allSetup.filter((item) => secondFactorsOn || item !== 'totp');
  const done = (item: SetupItem) =>
    !setupMissing.includes(item) &&
    (item === 'totp'
      ? Boolean(data?.totpEnabled)
      : item === 'passkey'
        ? Boolean(data?.passkeys.length)
        : item === 'recovery-email'
          ? Boolean(data?.recoveryEmail)
          : item === 'phone'
            ? Boolean(data?.phone)
            : (data?.backupCodes ?? 0) > 0);
  const origin = window.location.origin;
  const wrongAddress = Boolean(
    data && data.passkeyOrigins.length > 0 && !data.passkeyOrigins.includes(origin),
  );
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'signin', label: 'Sign-in' },
    { id: '2fa', label: '2FA' },
    { id: 'recovery', label: 'Recovery' },
    ...(restriction ? [] : [{ id: 'devices' as const, label: 'Devices' }]),
    ...(user?.role === 'ADMIN' ? [{ id: 'workspace' as const, label: 'Workspace' }] : []),
  ];

  const saveBar = dirty && (
    <div className="sec-savebar" role="region" aria-label="Unsaved changes">
      <span>You have unsaved changes.</span>
      <Button variant="ghost" disabled={disabled} onClick={discard}>
        Discard
      </Button>
      <Button disabled={disabled} onClick={() => savePreferences()}>
        Save changes
      </Button>
    </div>
  );

  return (
    <section className="security-settings" aria-labelledby="security-heading">
      <div className="sec-heading">
        <h2 id="security-heading">Security</h2>
        <p className="muted">How you sign in, and how you get back in.</p>
      </div>
      {restriction === 'setup' && (
        <div className="security-notice sec-banner" role="status">
          <div>
            <strong>Set up a second factor to continue.</strong>
            <p>
              Your workspace asks for a code from an authenticator app or a text message at every
              sign-in. Add one under 2FA; the rest of the app opens as soon as it is verified.
            </p>
          </div>
          <Button variant="secondary" onClick={() => signOut()}>
            <SignOut20Regular aria-hidden="true" />
            Sign out
          </Button>
        </div>
      )}
      {restriction === 'recovery' && (
        <div className="security-notice sec-banner" role="status">
          <div>
            <strong>Recovery mode.</strong>
            <p>
              Every other session was signed out. Remove the methods you lost, add new ones, then
              set a new password under Recovery. This session ends after 15 minutes.
            </p>
          </div>
          <Button variant="secondary" onClick={() => signOut()}>
            <SignOut20Regular aria-hidden="true" />
            Finish and sign out
          </Button>
        </div>
      )}
      {!security && (
        <p className="security-notice" role="status">
          Security setup needs a connected backend. You can see the options below, but no code will
          be sent and no security setting will be changed here.
        </p>
      )}
      {security && profile.isPending && <p role="status">Loading your verified methods…</p>}
      {profile.error && (
        <div role="alert">
          <p>{normalizeServiceError(profile.error).message}</p>
          <Button
            variant="secondary"
            onClick={() => {
              void profile.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {data?.devDelivery && (
        <p className="security-notice" role="note">
          <strong>Development mode.</strong> Verification codes are not sent by email or text
          message. They appear in the server log, marked <code>[DEV DELIVERY</code>. Configure SMTP
          and Twilio to deliver them.
        </p>
      )}
      {status && (
        <p role="status" className="sec-status">
          {status}
        </p>
      )}
      {!action.flow && action.error && (
        <p className="field-error" role="alert">
          {action.error}
        </p>
      )}
      <Tabs label="Security sections" tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'overview' && (
        <section className="security-card" aria-labelledby="setup-heading">
          <div className="sec-card-head">
            <h3 id="setup-heading">Security setup</h3>
            <span className="muted">
              {setupDone} of {setupTotal} done
            </span>
          </div>
          <div
            className="sec-progress"
            role="progressbar"
            aria-label="Security setup progress"
            aria-valuemin={0}
            aria-valuemax={setupTotal}
            aria-valuenow={setupDone}
          >
            <span style={{ width: `${(setupDone / Math.max(1, setupTotal)) * 100}%` }} />
          </div>
          {shownSetup.map((item) => {
            const info = setupInfo[item];
            const finished = done(item);
            const unavailable = !finished && !setupMissing.includes(item);
            return (
              <SecurityRow
                key={item}
                icon={info.icon}
                title={info.label}
                hint={info.hint}
                status={
                  <Chip tone={finished ? 'ok' : unavailable ? 'muted' : 'todo'}>
                    {finished ? 'Done' : unavailable ? 'Not available here' : 'To do'}
                  </Chip>
                }
              >
                {!finished && !unavailable && (
                  <Button variant="secondary" onClick={() => setTab(info.tab)}>
                    Set up
                  </Button>
                )}
              </SecurityRow>
            );
          })}
          <SecurityRow icon={<Alert20Regular />} title="Hourly reminders" hint={remindersHint}>
            <Switch
              label="Hourly security setup reminders"
              checked={switches.reminders}
              disabled={disabled || remindersLocked}
              onChange={(value) => {
                setSwitches((current) => ({ ...current, reminders: value }));
                savePreferences({ reminders: value });
              }}
            />
          </SecurityRow>
        </section>
      )}

      {tab === 'signin' && (
        <>
          <section className="security-card" aria-labelledby="sign-in-heading">
            <h3 id="sign-in-heading">Sign-in methods</h3>
            <SecurityRow
              icon={<Password20Regular />}
              title="Password"
              hint={
                forced
                  ? 'Your admin requires email sign-in.'
                  : passwordOffReady
                    ? 'Can be turned off.'
                    : `Before turning off, add ${missing.map((item) => missingLabels[item]).join(', ')}.`
              }
            >
              <Switch
                label="Password sign-in"
                checked={preferences.passwordEnabled && !forced}
                disabled={disabled || forced || (preferences.passwordEnabled && !passwordOffReady)}
                onChange={(value) =>
                  setPreferences((current) => ({ ...current, passwordEnabled: value }))
                }
              />
            </SecurityRow>
            {data?.emailAvailable !== false && (
              <SecurityRow
                icon={<Mail20Regular />}
                title="Email code"
                hint="A code sent to your work email."
              >
                <Switch
                  label="Email code sign-in"
                  checked={preferences.emailCodeEnabled || forced}
                  disabled={disabled || forced}
                  onChange={(value) =>
                    setPreferences((current) => ({ ...current, emailCodeEnabled: value }))
                  }
                />
              </SecurityRow>
            )}
            {saveBar}
          </section>

          <section className="security-card" aria-labelledby="password-heading">
            <h3 id="password-heading">Password</h3>
            <p className="muted">{PASSWORD_HINT}</p>
            {session.changePassword && (
              <SecurityRow
                icon={<Key20Regular />}
                title="Change password"
                hint="You will be signed out everywhere."
              >
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => setChangingPassword(true)}
                >
                  Change password
                </Button>
              </SecurityRow>
            )}
            {data?.emailAvailable !== false && (
              <SecurityRow
                icon={<Mail20Regular />}
                title="Forgot your password?"
                hint="We email you a code to set a new one."
              >
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => begin({ action: 'password-by-email' })}
                >
                  Forgot it? Email me a code
                </Button>
              </SecurityRow>
            )}
          </section>
        </>
      )}

      {tab === '2fa' && (
        <>
          <section className="security-card" aria-labelledby="totp-heading">
            <h3 id="totp-heading">Authenticator app</h3>
            <SecurityRow
              icon={<QrCode20Regular />}
              title="Authenticator app"
              hint="Microsoft, Google, Okta, Duo, 1Password, Bitwarden and others."
              status={
                <Chip tone={data?.totpEnabled ? 'ok' : 'todo'}>
                  {data?.totpEnabled ? 'Active' : 'Not set up'}
                </Chip>
              }
            >
              {data?.totpEnabled ? (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => begin({ action: 'remove-method', revision, method: 'totp' })}
                >
                  <Delete20Regular aria-hidden="true" />
                  Remove
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => begin({ action: 'totp', revision })}
                >
                  <Add20Regular aria-hidden="true" />
                  Set up
                </Button>
              )}
            </SecurityRow>
          </section>
          <section className="security-card" aria-labelledby="passkey-heading">
            <h3 id="passkey-heading">Passkeys</h3>
            <SecurityRow
              icon={<Fingerprint20Regular />}
              title="Add a passkey"
              hint="A second factor after your password or email code."
            >
              <Button
                variant="secondary"
                disabled={disabled}
                aria-expanded={adding === 'passkey'}
                onClick={() => setAdding(adding === 'passkey' ? null : 'passkey')}
              >
                <Add20Regular aria-hidden="true" />
                Add passkey
              </Button>
            </SecurityRow>
            {wrongAddress && (
              <p className="security-notice" role="alert">
                You opened the app at <code>{origin}</code>, but passkeys are registered for{' '}
                {data?.passkeyOrigins.map((item) => (
                  <code key={item}> {item} </code>
                ))}
                . Open the app at one of those addresses.
              </p>
            )}
            {!window.isSecureContext && (
              <p className="security-notice" role="alert">
                Passkeys need a secure connection: use https, or http://localhost.
              </p>
            )}
            {adding === 'passkey' && (
              <div className="sec-inline">
                <PasskeyForm
                  disabled={disabled}
                  policy={data?.policy ?? initialPolicy}
                  onSubmit={(name, storage) =>
                    begin({ action: 'register-passkey', revision, name, storage })
                  }
                />
              </div>
            )}
            {data?.passkeys.map((key) => (
              <SecurityRow
                key={key.id}
                icon={<Fingerprint20Regular />}
                title={key.name}
                hint={`${key.storage === 'hardware' ? 'Security key' : 'Password manager or device'} · Added ${new Date(key.createdAt).toLocaleDateString()}`}
              >
                <Button
                  variant="secondary"
                  disabled={disabled}
                  aria-label={`Remove ${key.name}`}
                  onClick={() =>
                    begin({
                      action: 'remove-method',
                      revision,
                      method: 'passkey',
                      credentialId: key.id,
                    })
                  }
                >
                  <Delete20Regular aria-hidden="true" />
                  Remove
                </Button>
              </SecurityRow>
            ))}
            {!data?.passkeys.length && <p className="muted">No passkeys registered.</p>}
            <p className="muted sec-footnote">
              Keep a passkey together with an authenticator app: if you lose one, the other gets you
              in. Passkeys can live in a password manager (Bitwarden, 1Password, Dashlane, iCloud
              Keychain, Google), on this device or on a security key.
            </p>
          </section>
          <section className="security-card" aria-labelledby="factor-switches-heading">
            <h3 id="factor-switches-heading">Second factor</h3>
            <p className="muted">
              {locked
                ? 'Your workspace requires a second factor for every method.'
                : 'On is safest. Turn one off only for a method you fully trust.'}
            </p>
            <SecurityRow icon={<Password20Regular />} title="Password">
              <Switch
                label="Second factor after password sign-in"
                checked={switches.password || locked}
                disabled={disabled || locked}
                onChange={(value) => setSwitches((current) => ({ ...current, password: value }))}
              />
            </SecurityRow>
            <SecurityRow icon={<Mail20Regular />} title="Email code">
              <Switch
                label="Second factor after email code sign-in"
                checked={switches.email || locked}
                disabled={disabled || locked}
                onChange={(value) => setSwitches((current) => ({ ...current, email: value }))}
              />
            </SecurityRow>
            {secondFactors.includes('totp') && secondFactors.includes('sms') && (
              <SecurityRow
                icon={<ShieldKeyhole20Regular />}
                title="Preferred second factor"
                hint="You can switch during sign-in."
              >
                <Select
                  id="security-mfa"
                  label="Preferred second factor"
                  value={preferences.mfa}
                  disabled={disabled}
                  onChange={(value) => {
                    if (value === 'sms' || value === 'totp')
                      setPreferences((current) => ({ ...current, mfa: value }));
                  }}
                  options={[
                    { value: 'totp', label: 'Authenticator app' },
                    { value: 'sms', label: 'Text message' },
                  ]}
                />
              </SecurityRow>
            )}
            {saveBar}
          </section>
        </>
      )}

      {tab === 'recovery' && (
        <>
          <section className="security-card" aria-labelledby="recover-heading">
            <h3 id="recover-heading">Account recovery</h3>
            <SecurityRow
              icon={<Phone20Regular />}
              title="Recovery number"
              hint={
                data?.phone ? (
                  <>
                    Text-message codes go to{' '}
                    <MaskedValue value={data.phone.replace(/\d(?=\d{2})/g, '•')} />.
                  </>
                ) : (
                  'Text-message codes and a way back in.'
                )
              }
              status={
                <Chip tone={data?.phone ? 'ok' : data && !data.smsAvailable ? 'muted' : 'todo'}>
                  {data?.phone
                    ? 'Verified'
                    : data && !data.smsAvailable
                      ? 'Not available here'
                      : 'Not set up'}
                </Chip>
              }
            >
              {data?.phone && (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => begin({ action: 'remove-method', revision, method: 'phone' })}
                >
                  <Delete20Regular aria-hidden="true" />
                  Remove
                </Button>
              )}
              {data?.smsAvailable !== false && (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  aria-expanded={adding === 'phone'}
                  onClick={() => setAdding(adding === 'phone' ? null : 'phone')}
                >
                  {data?.phone ? 'Change' : 'Add'}
                </Button>
              )}
            </SecurityRow>
            {adding === 'phone' && (
              <div className="sec-inline">
                <PhoneField
                  disabled={disabled}
                  submitLabel="Send verification code"
                  onSubmit={(value) => begin({ action: 'phone', revision, value })}
                />
              </div>
            )}

            <SecurityRow
              icon={<Mail20Regular />}
              title="Recovery email"
              hint={
                data?.recoveryEmail
                  ? `Verified: ${data.recoveryEmail}`
                  : 'Only used to get you back in.'
              }
              status={
                <Chip
                  tone={
                    data?.recoveryEmail ? 'ok' : data && !data.emailAvailable ? 'muted' : 'todo'
                  }
                >
                  {data?.recoveryEmail
                    ? 'Verified'
                    : data && !data.emailAvailable
                      ? 'Not available here'
                      : 'Not set up'}
                </Chip>
              }
            >
              {data?.recoveryEmail && (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() =>
                    begin({ action: 'remove-method', revision, method: 'recovery-email' })
                  }
                >
                  <Delete20Regular aria-hidden="true" />
                  Remove
                </Button>
              )}
              {data?.emailAvailable !== false && (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  aria-expanded={adding === 'recovery-email'}
                  onClick={() => setAdding(adding === 'recovery-email' ? null : 'recovery-email')}
                >
                  {data?.recoveryEmail ? 'Change' : 'Add'}
                </Button>
              )}
            </SecurityRow>
            {adding === 'recovery-email' && (
              <div className="sec-inline">
                <EmailForm
                  disabled={disabled}
                  onSubmit={(value) => begin({ action: 'recovery-email', revision, value })}
                />
              </div>
            )}
            <p className="muted sec-footnote">
              Changing these asks you to confirm with your password, a passkey or an email code,
              then your second factor.
            </p>
          </section>
          <section className="security-card" aria-labelledby="backup-heading">
            <h3 id="backup-heading">Backup codes</h3>
            <SecurityRow
              icon={<Key20Regular />}
              title={
                data
                  ? data.backupCodes > 0
                    ? `${data.backupCodes} unused ${data.backupCodes === 1 ? 'code' : 'codes'}`
                    : 'No backup codes yet'
                  : 'Backup codes'
              }
              hint="Each code works once and gets you back in if everything else is lost."
            >
              <Button
                variant="secondary"
                disabled={disabled}
                onClick={() => begin({ action: 'backup-codes', revision })}
              >
                <ArrowSync20Regular aria-hidden="true" />
                {hadCodes ? 'Regenerate codes' : 'Create backup codes'}
              </Button>
              {hadCodes && (
                <Button
                  variant="secondary"
                  disabled={disabled}
                  aria-label="Delete all backup codes"
                  onClick={() => begin({ action: 'delete-backup-codes', revision })}
                >
                  <Delete20Regular aria-hidden="true" />
                  Delete all
                </Button>
              )}
            </SecurityRow>
            {hadCodes && !codes && (
              <p className="muted sec-footnote">
                Regenerating deletes every old code and shows the new ones once.
              </p>
            )}
            {codes && (
              <BackupCodesPanel
                codes={codes.list}
                replaced={codes.replaced}
                onDone={() => setCodes(null)}
              />
            )}
          </section>
          {restriction === 'recovery' && (
            <RecoveryPassword
              disabled={disabled}
              onSubmit={(value) => begin({ action: 'new-password', value })}
            />
          )}
        </>
      )}

      {tab === 'devices' && <DevicesPanel />}

      {tab === 'workspace' && user?.role === 'ADMIN' && (
        <section className="security-card" aria-labelledby="workspace-security-heading">
          <h3 id="workspace-security-heading">Workspace policy</h3>
          <p className="muted">
            These apply to everyone, including admins. A second factor is always required.
          </p>
          <SecurityRow
            icon={<ShieldCheckmark20Regular />}
            title="Email code and second factor for everyone"
            hint="Turns password sign-in off for all."
          >
            <Switch
              label="Require email code and MFA for everyone"
              checked={policy.forceEmailMfa}
              disabled={disabled}
              onChange={(value) => editPolicy((current) => ({ ...current, forceEmailMfa: value }))}
            />
          </SecurityRow>
          <SecurityRow
            icon={<Fingerprint20Regular />}
            title="Allow password-manager passkeys"
            hint="Synced passkeys as well as security keys."
          >
            <Switch
              label="Allow device or password-manager passkeys"
              checked={policy.allowSyncedPasskeys}
              disabled={disabled}
              onChange={(value) =>
                editPolicy((current) => ({
                  ...current,
                  allowSyncedPasskeys: value,
                  allowHardwareKeys: true,
                }))
              }
            />
          </SecurityRow>
          <SecurityRow
            icon={<Key20Regular />}
            title="Security keys only"
            hint="The server checks the key type."
          >
            <Switch
              label="Require hardware keys only"
              checked={!policy.allowSyncedPasskeys && policy.allowHardwareKeys}
              disabled={disabled}
              onChange={(value) =>
                editPolicy((current) => ({
                  ...current,
                  allowSyncedPasskeys: !value,
                  allowHardwareKeys: true,
                }))
              }
            />
          </SecurityRow>
          <StepUpSwitch />
        </section>
      )}

      <SecurityFlowDialog {...action} />
      <ChangePasswordDialog
        open={changingPassword}
        onClose={() => setChangingPassword(false)}
        onChanged={() => {
          setChangingPassword(false);
          expireSession();
        }}
      />
    </section>
  );
}

function EmailForm({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (value: string) => void;
}) {
  return (
    <form
      className="security-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = String(new FormData(form).get('contact') ?? '').trim();
        form.reset();
        onSubmit(value);
      }}
    >
      <div className="form-field">
        <label htmlFor="security-recovery-email">Recovery email address</label>
        <input
          id="security-recovery-email"
          name="contact"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          disabled={disabled}
          placeholder="name@example.com"
        />
      </div>
      <div className="security-actions">
        <Button type="submit" variant="secondary" disabled={disabled}>
          Send verification code
        </Button>
      </div>
    </form>
  );
}

function PasskeyForm({
  disabled,
  policy,
  onSubmit,
}: {
  disabled: boolean;
  policy: WorkspaceSecurityPolicy;
  onSubmit: (name: string, storage: 'synced' | 'hardware') => void;
}) {
  // Password managers and device passkeys are the common case, so they are the default; a hardware key asks the browser for a
  // physical security key and a password manager will not answer that request.
  const [storage, setStorage] = useState<'synced' | 'hardware'>(
    policy.allowSyncedPasskeys ? 'synced' : 'hardware',
  );
  const available = storage === 'hardware' ? policy.allowHardwareKeys : policy.allowSyncedPasskeys;
  return (
    <form
      className="security-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const name = String(new FormData(form).get('name') ?? '').trim();
        if (available) {
          form.reset();
          onSubmit(name, storage);
        }
      }}
    >
      <div className="form-field">
        <label htmlFor="security-key-name">Passkey name</label>
        <input
          id="security-key-name"
          name="name"
          maxLength={80}
          required
          disabled={disabled}
          placeholder="For example, Bitwarden on my laptop"
        />
      </div>
      <div className="form-field">
        <span className="field-label">Store it with</span>
        <Select
          id="security-key-storage"
          label="Store passkey with"
          value={storage}
          disabled={disabled}
          onChange={(value) => {
            if (value === 'synced' || value === 'hardware') setStorage(value);
          }}
          options={[
            ...(policy.allowSyncedPasskeys
              ? [{ value: 'synced', label: 'Password manager or device' }]
              : []),
            { value: 'hardware', label: 'Security key (USB, NFC)' },
          ]}
        />
      </div>
      <div className="security-actions">
        <Button
          type="submit"
          disabled={
            disabled || !available || !window.isSecureContext || !window.PublicKeyCredential
          }
        >
          Add passkey
        </Button>
      </div>
    </form>
  );
}

function RecoveryPassword({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (value: string) => void;
}) {
  return (
    <section className="security-card" aria-labelledby="new-password-heading">
      <h3 id="new-password-heading">Set a new password</h3>
      <p className="muted">
        Do this last: it ends recovery mode and signs you out. Then sign in with the new password.
      </p>
      <form
        className="security-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const value = String(new FormData(form).get('password') ?? '');
          form.reset();
          onSubmit(value);
        }}
      >
        <div className="form-field">
          <label htmlFor="recovery-new-password">New password</label>
          <PasswordInput
            id="recovery-new-password"
            name="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={75}
            required
            disabled={disabled}
          />
          <small className="muted">{PASSWORD_HINT}</small>
        </div>
        <div className="security-actions">
          <Button type="submit" disabled={disabled}>
            Set password and sign out
          </Button>
        </div>
      </form>
    </section>
  );
}
