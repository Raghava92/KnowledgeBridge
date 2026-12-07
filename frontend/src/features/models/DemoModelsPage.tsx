import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { ServiceError } from '../../services/errors';
import type { ManagedModel } from '../../services/modelAdminService';
import { Button } from '../../components/primitives';
import { PageHeader } from '../../components/ui/PageHeader';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

export function DemoModelsPage() {
  const { modelAdmin } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [tested, setTested] = useState(false);
  const catalog = useQuery<ManagedModel[], ServiceError>({
    queryKey: ['model-admin', user?.id],
    queryFn: ({ signal }) =>
      modelAdmin ? modelAdmin.list(signal) : Promise.reject(new ServiceError('unavailable')),
    enabled: user?.role === 'ADMIN',
    retry: false,
  });
  const test = useMutation<ManagedModel, ServiceError, string>({
    mutationFn: (id) =>
      modelAdmin?.test ? modelAdmin.test(id) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      setTested(true);
      await client.invalidateQueries({ queryKey: ['model-admin'] });
    },
    onError: () => {
      setTested(false);
      void client.invalidateQueries({ queryKey: ['model-admin'] });
    },
    retry: false,
  });
  if (user?.role !== 'ADMIN')
    return <p role="alert">Model settings are available to administrators.</p>;
  return (
    <div className="page-stack models-page">
      <PageHeader title="AI model" description="The demo uses one configured API model." />
      {catalog.isPending && <p role="status">Loading model configuration…</p>}
      {catalog.error && (
        <ServiceFailure
          error={catalog.error}
          onRetry={() => {
            void catalog.refetch();
          }}
        />
      )}
      {catalog.data?.map((model) => (
        <div className="surface" key={model.id}>
          <h2>{model.name}</h2>
          <p>
            API · Default model ·{' '}
            {model.status === 'ready'
              ? 'Connection tested'
              : model.status === 'failed'
                ? 'Connection test failed'
                : 'Connection not tested'}
          </p>
          <p>
            {model.credentialConfigured
              ? 'API key configured on the backend.'
              : 'Configure the API key locally, then restart the backend.'}
          </p>
          <Button
            variant="secondary"
            busy={test.isPending}
            disabled={!model.credentialConfigured}
            onClick={() => {
              setTested(false);
              test.mutate(model.id);
            }}
          >
            Test connection (API request)
          </Button>
          <p className="muted">
            This sends a small connection test to the API and may use paid credits.
          </p>
        </div>
      ))}
      {tested && (
        <p role="status" className="success-notice">
          The model returned a valid answer to the connection test. Test uploaded knowledge next.
        </p>
      )}
      {test.error && <ServiceFailure error={test.error} />}
      <div className="surface">
        <h2>Knowledge for this demo</h2>
        <p>
          GBrain indexes and retrieves your uploaded knowledge. AI answers and summaries cite the
          original passages.
        </p>
        <p className="muted">
          Up to 20 unlocked sources, 12,000 extracted characters per file, and 40,000 characters in
          total. Add one file per knowledge entry.
        </p>
      </div>
    </div>
  );
}
