import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Desktop20Regular,
  Phone20Regular,
  Tablet20Regular,
  SignOut20Regular,
} from '../../components/ui/appIcons';
import { describeDevice, sinceLabel } from '../../domain/devices';
import type { Device } from '../../domain/devices';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Chip, SecurityRow } from './SecurityRow';

const icons = {
  computer: <Desktop20Regular />,
  phone: <Phone20Regular />,
  tablet: <Tablet20Regular />,
} as const;

/** Where this account is signed in, with a way to end any session you do not recognise. */
export function DevicesPanel() {
  const { session } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [notice, setNotice] = useState('');
  const key = ['devices', user?.id];
  const list = useQuery<Device[], ServiceError>({
    queryKey: key,
    enabled: Boolean(session.devices && user),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      session.devices ? session.devices(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const end = useMutation<void, ServiceError, string>({
    mutationFn: (id) =>
      session.revokeDevice
        ? session.revokeDevice(id)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      setNotice('Signed out on that device.');
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const endOthers = useMutation<number, ServiceError, void>({
    mutationFn: () =>
      session.revokeOtherDevices
        ? session.revokeOtherDevices()
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (count) => {
      setNotice(
        count === 0
          ? 'No other devices were signed in.'
          : count === 1
            ? 'Signed out on 1 other device.'
            : `Signed out on ${count} other devices.`,
      );
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const busy = end.isPending || endOthers.isPending;
  const others = (list.data ?? []).filter((device) => !device.current);

  if (!session.devices)
    return (
      <section className="security-card" aria-labelledby="devices-heading">
        <h3 id="devices-heading">Signed-in devices</h3>
        <p className="muted">The list of devices needs a connected backend.</p>
      </section>
    );
  return (
    <section className="security-card" aria-labelledby="devices-heading">
      <div className="sec-card-head">
        <h3 id="devices-heading">Signed-in devices</h3>
        {others.length > 0 && (
          <Button
            variant="secondary"
            busy={endOthers.isPending}
            disabled={busy}
            onClick={() => {
              setNotice('');
              endOthers.mutate();
            }}
          >
            <SignOut20Regular aria-hidden="true" />
            Sign out all other devices
          </Button>
        )}
      </div>
      <p className="muted">
        If you see a device you do not recognise, sign it out and change your password.
      </p>
      {notice && (
        <p role="status" className="sec-status">
          {notice}
        </p>
      )}
      {list.isPending && <LoadingState label="Loading devices…" />}
      {list.error && (
        <ServiceFailure
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}
      {(end.error || endOthers.error) && (
        <ServiceFailure error={(end.error ?? endOthers.error) as ServiceError} />
      )}
      {list.data?.map((device) => {
        const info = describeDevice(device.userAgent);
        const active = device.current
          ? 'Active now'
          : `Last active ${sinceLabel(device.lastSeenAt)}`;
        return (
          <SecurityRow
            key={device.id}
            icon={icons[info.kind]}
            title={info.label}
            hint={
              <span title={device.userAgent}>
                {[
                  active,
                  device.address,
                  'Signed in ' + new Date(device.createdAt).toLocaleString(),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            }
            status={device.current ? <Chip tone="ok">This device</Chip> : undefined}
          >
            {!device.current && (
              <Button
                variant="secondary"
                disabled={busy}
                aria-label={`Sign out ${info.label}`}
                onClick={() => {
                  setNotice('');
                  end.mutate(device.id);
                }}
              >
                <SignOut20Regular aria-hidden="true" />
                Sign out
              </Button>
            )}
          </SecurityRow>
        );
      })}
      {list.data?.length === 0 && <p className="muted">No signed-in devices are listed yet.</p>}
    </section>
  );
}
