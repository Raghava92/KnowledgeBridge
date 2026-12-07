import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LockClosed20Regular } from '../../components/ui/appIcons';
import { Switch } from '../../components/ui/Switch';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { SecurityRow } from './SecurityRow';

/**
 * Settings › Security › Workspace: Confirmations. Whether administrators prove who they are again (password, passkey or
 * email code, then their second factor) before deleting for good and other sensitive actions. Off by default; turning it
 * off asks one last time (the server guards the change itself).
 */
export function StepUpSwitch() {
  const { access } = useServices();
  const client = useQueryClient();
  const current = useQuery<boolean, ServiceError>({
    queryKey: ['step-up-required'],
    enabled: Boolean(access?.stepUp),
    queryFn: ({ signal }) => (access?.stepUp ? access.stepUp(signal) : Promise.resolve(true)),
  });
  const change = useMutation<boolean, ServiceError, boolean>({
    mutationFn: (required) =>
      access?.setStepUp ? access.setStepUp(required) : Promise.resolve(required),
    onSuccess: (required) => {
      client.setQueryData(['step-up-required'], required);
    },
  });
  if (!access?.stepUp) return null;
  return (
    <>
      <SecurityRow
        icon={<LockClosed20Regular />}
        title="Confirmations"
        hint="Before deleting for good or changing models, people or privacy rules: your password, a passkey or an email code, then your second factor."
      >
        <Switch
          label="Confirmations"
          checked={current.data ?? false}
          disabled={current.isPending || change.isPending}
          onChange={(required) => change.mutate(required)}
          onHint="Stop asking before sensitive actions"
          offHint="Ask before sensitive actions again"
        />
      </SecurityRow>
      {change.error && <ServiceFailure error={change.error} />}
    </>
  );
}
