import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { ServiceError } from '../../services/errors';
import type { PersonalUsageReport } from '../../services/usageService';
import { usageRequestSchema } from '../../domain/usage';
import type { UsageReport } from '../../domain/usage';
import { PageHeader } from '../../components/ui/PageHeader';
import { Tabs } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { LoadingState } from '../../components/ui/Feedback';
import { AnalyticsDashboard } from './AnalyticsDashboard';

const sections = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Requests' },
  { id: 'performance', label: 'Models' },
] as const;
type Section = (typeof sections)[number]['id'];

/**
 * Analytics for one person: their own (or, for an administrator, one employee's) questions, searches and token use, in the
 * same tiles, filters and period bar as the workspace Analytics. Only figures the provider reported are shown.
 */
export function PersonalAnalytics({
  employee = false,
  focusEmployee,
}: {
  employee?: boolean;
  focusEmployee?: { id: string; name: string };
}) {
  const { user } = useSession();
  const { usage } = useServices();
  const [tab, setTab] = useState<Section>('overview');
  const owner = employee ? (focusEmployee?.id ?? '') : (user?.id ?? '');
  const result = useQuery<PersonalUsageReport, ServiceError>({
    queryKey: ['personal-usage', user?.id, employee ? 'employee' : 'self', owner],
    queryFn: ({ signal }) =>
      employee
        ? usage.getEmployee
          ? usage.getEmployee(owner, signal)
          : Promise.reject(new ServiceError('unavailable'))
        : usage.getSelf
          ? usage.getSelf(owner, signal)
          : Promise.reject(new ServiceError('unavailable')),
    enabled: Boolean(
      owner && (employee ? user?.role === 'ADMIN' && usage.getEmployee : user && usage.getSelf),
    ),
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const report = useMemo<UsageReport | null>(
    () =>
      result.data
        ? {
            description: 'Personal usage',
            rows: [],
            truncated: result.data.truncated ?? false,
            ...(result.data.generatedAt ? { generatedAt: result.data.generatedAt } : {}),
            requests: result.data.requests.map((row) =>
              usageRequestSchema.parse({ ...row, status: 'completed' }),
            ),
          }
        : null,
    [result.data],
  );
  if (employee && user?.role !== 'ADMIN')
    return <p role="alert">Employee analytics requires administrator access.</p>;
  const unavailable = employee ? !usage.getEmployee : !usage.getSelf;
  return (
    <div className="page-stack usage-page">
      {!employee && (
        <PageHeader title="My analytics" description="Your questions, searches and token use." />
      )}
      {employee && focusEmployee && <h2>{focusEmployee.name}</h2>}
      <Tabs label="Analytics sections" tabs={sections} value={tab} onChange={setTab} />
      {unavailable ? (
        <p className="muted">Personal analytics is not available on this server.</p>
      ) : result.error ? (
        <ServiceFailure
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : !report ? (
        <LoadingState label="Loading analytics…" />
      ) : (
        <AnalyticsDashboard report={report} tab={tab} />
      )}
    </div>
  );
}
