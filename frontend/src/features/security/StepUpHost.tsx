import { useEffect, useRef, useState } from 'react';
import { Presence } from '../../motion/Presence';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { setStepUpPrompt } from '../../services/stepUp';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { SecurityFlowDialog } from '../auth/SecurityFlowDialog';
import { useSecurityAction } from '../auth/useSecurityAction';

/**
 * Asks for the password again when a sensitive admin action needs it, then lets the action run. Mounted once; the http client
 * reaches it through services/stepUp. A person who signs in without a password (passkey or e-mail code) is asked to sign in
 * again instead. Typed text lives here, away from the page that asked.
 */
export function StepUpHost() {
  const { session, security } = useServices();
  const [method, setMethod] = useState<'typed' | 'sign-in' | null>(null);
  const answer = useRef<((passed: boolean) => void) | null>(null);
  // With the security service, confirming uses the same steps as changing a sign-in method: a password, passkey or email
  // code, then the second factor (authenticator app, passkey or text message) when one is set up.
  const confirm = useSecurityAction(security, async () => {
    finish(true);
  });

  useEffect(() => {
    if (!session.stepUp && !security) return undefined;
    setStepUpPrompt(async () => {
      if (security)
        return new Promise<boolean>((resolve) => {
          answer.current = resolve;
          void confirm.begin({ action: 'confirm-identity' });
        });
      // The server says which proof this person can give; if it cannot be asked, the typed check is the default.
      const state = await (session.stepUpStatus
        ? session.stepUpStatus().catch(() => null)
        : Promise.resolve(null));
      return new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setMethod(state?.method ?? 'typed');
      });
    });
    return () => {
      setStepUpPrompt(null);
      answer.current?.(false);
      answer.current = null;
    };
  }, [session, security]); // eslint-disable-line react-hooks/exhaustive-deps

  function finish(passed: boolean) {
    setMethod(null);
    answer.current?.(passed);
    answer.current = null;
  }
  // Closing the confirmation without finishing it cancels the action that asked.
  const closeConfirm = async () => {
    await confirm.close();
    finish(false);
  };
  async function signOutAndBack() {
    await session.signOut();
    window.location.assign('/login');
  }
  const verify = (password: string) =>
    session.stepUp ? session.stepUp(password) : Promise.reject(new ServiceError('unavailable'));
  return (
    <>
      <SecurityFlowDialog {...confirm} close={closeConfirm} />
      {confirm.error && !confirm.flow && answer.current && (
        <Dialog open title="Confirm it is you" onClose={() => finish(false)}>
          <p role="alert" className="field-error">
            {confirm.error}
          </p>
          <div className="page-actions">
            <Button type="button" variant="secondary" onClick={() => finish(false)}>
              Close
            </Button>
          </div>
        </Dialog>
      )}
      <Presence mode="wait">
        {method === 'sign-in' && (
          <SignInAgain key="sign-in" onDone={() => finish(false)} onSignOut={signOutAndBack} />
        )}
        {method === 'typed' && <StepUpDialog key="proof" verify={verify} onDone={finish} />}
      </Presence>
    </>
  );
}

function SignInAgain({
  onDone,
  onSignOut,
}: {
  onDone: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const description =
    'This action needs a sign-in from the last 10 minutes. Your account signs in without a password, ' +
    'so sign out and sign in again, then repeat the action.';
  return (
    <Dialog
      open
      title="Sign in again to confirm"
      description={description}
      onClose={onDone}
      busy={busy}
    >
      <div className="page-actions">
        <Button type="button" variant="secondary" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          busy={busy}
          onClick={() => {
            setBusy(true);
            void onSignOut().finally(() => setBusy(false));
          }}
        >
          Sign out and sign in again
        </Button>
      </div>
    </Dialog>
  );
}

function StepUpDialog({
  verify,
  onDone,
}: {
  verify: (password: string) => Promise<unknown>;
  onDone: (passed: boolean) => void;
}) {
  const [password, setPassword] = useState('');
  const check = useMutation<unknown, ServiceError, string>({
    mutationFn: verify,
    onSuccess: () => {
      setPassword('');
      onDone(true);
    },
  });
  function close() {
    if (check.isPending) return;
    setPassword('');
    onDone(false);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (password) check.mutate(password);
  }
  const description =
    'This action needs your password again. After this, sensitive actions in this session stay unlocked for 10 minutes.';
  return (
    <Dialog
      open
      title="Confirm it is you"
      description={description}
      onClose={close}
      busy={check.isPending}
    >
      <form onSubmit={submit} className="page-stack" autoComplete="off">
        <label className="form-field">
          Password
          <PasswordInput
            required
            autoFocus
            maxLength={128}
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {check.error && <ServiceFailure error={check.error} />}
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={close} disabled={check.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={check.isPending}>
            Confirm
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
