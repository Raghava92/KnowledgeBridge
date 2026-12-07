import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import {
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordProblem,
} from '../../domain/passwordPolicy';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { PasswordInput } from '../../components/ui/PasswordInput';

/** Change the password by entering the old one. Success ends every session, so the caller signs the person out. */
export function ChangePasswordDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { session } = useServices();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const change = useMutation<void, ServiceError, void>({
    mutationFn: () =>
      session.changePassword
        ? session.changePassword(current, next)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: () => {
      reset();
      onChanged();
    },
  });
  function reset() {
    setCurrent('');
    setNext('');
    setConfirm('');
    setProblem(null);
    change.reset();
  }
  function close() {
    if (change.isPending) return;
    reset();
    onClose();
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const broken =
      passwordProblem(next) ?? (next !== confirm ? 'The two new passwords do not match.' : null);
    setProblem(broken);
    if (!broken) change.mutate();
  }
  return (
    <Dialog
      open={open}
      title="Change password"
      description="You will be signed out on every device."
      onClose={close}
      busy={change.isPending}
    >
      <form onSubmit={submit} className="page-stack" autoComplete="off">
        <label className="form-field">
          Current password
          <PasswordInput
            required
            maxLength={128}
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
        </label>
        <label className="form-field">
          New password
          <PasswordInput
            required
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          <small className="muted">{PASSWORD_HINT}</small>
        </label>
        <label className="form-field">
          Repeat new password
          <PasswordInput
            required
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </label>
        {problem && (
          <p role="alert" className="field-error">
            {problem}
          </p>
        )}
        {change.error && <ServiceFailure error={change.error} />}
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={close} disabled={change.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={change.isPending}>
            Change password
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
