import { Presence } from '../../motion/Presence';
import { usePageAction } from '../search/usePageAction';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowReset20Regular,
  History20Regular,
  ArrowUndo20Regular,
} from '../../components/ui/appIcons';
import { useServices } from '../../services/ServicesProvider';
import type { ServiceError } from '../../services/errors';
import type { UsageReport } from '../../domain/usage';
import { useSession } from '../auth/SessionProvider';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Tabs } from '../../components/primitives';
import { SystemTab } from '../access/SystemTab';
import { PersonalAnalytics } from './PersonalAnalytics';
import { ActivityTab } from '../access/ActivityTab';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import './usage.css';

type AnalyticsTab = 'overview' | 'activity' | 'performance' | 'employees' | 'system' | 'log';

/** The sections, each with a short line under the tabs. */
const sections: ReadonlyArray<{ id: AnalyticsTab; label: string; about: string }> = [
  { id: 'overview', label: 'Overview', about: 'Usage summary for the selected period.' },
  { id: 'activity', label: 'Requests', about: 'Request log.' },
  { id: 'performance', label: 'Models', about: 'Usage by model.' },
  { id: 'employees', label: 'People', about: 'Usage by person.' },
  { id: 'system', label: 'Health', about: 'Service status.' },
  { id: 'log', label: 'Activity', about: 'Sign-ins and administrator changes.' },
];

/** Analytics: an admin's view of requests, models, people, flagged answers and system health; everyone else sees their own. */
export function UsagePage() {
  const { usage } = useServices();
  const { user } = useSession();
  const [tab, setTab] = useState<AnalyticsTab>('overview');
  usePageAction(
    user?.role === 'ADMIN'
      ? {
          activity: () => setTab('activity'),
          performance: () => setTab('performance'),
          employees: () => setTab('employees'),
          system: () => setTab('system'),
          log: () => setTab('log'),
        }
      : {},
  );
  const [systemNotice, setSystemNotice] = useState('');
  const admin = user?.role === 'ADMIN';
  const [resetting, setResetting] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  // History: every recorded request, including those before the last Clear (read only; nothing is undone).
  const [history, setHistory] = useState(false);
  const dashboard =
    tab === 'overview' || tab === 'activity' || tab === 'performance' || tab === 'employees';
  const result = useQuery<UsageReport, ServiceError>({
    queryKey: ['usage', user?.id, history],
    queryFn: ({ signal }) =>
      history && usage.getHistory ? usage.getHistory(signal) : usage.get(signal),
    enabled: admin && dashboard,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  if (!user) return null;
  if (!admin)
    return (
      <div className="analytics-page">
        <PersonalAnalytics />
      </div>
    );
  const section = sections.find((item) => item.id === tab) ?? sections[0]!;
  const menu = [
    ...(usage.reset
      ? [
          {
            label: 'Clear',
            icon: <ArrowReset20Regular aria-hidden="true" />,
            onSelect: () => setResetting(true),
          },
        ]
      : []),
    ...(usage.getHistory
      ? [
          {
            label: history ? 'Back to current' : 'History',
            icon: <History20Regular aria-hidden="true" />,
            onSelect: () => {
              setHistory((value) => !value);
              setTab((current) =>
                current === 'overview' || current === 'activity' || current === 'performance'
                  ? current
                  : 'overview',
              );
            },
          },
        ]
      : []),
  ];
  return (
    <div className="page-stack analytics-page">
      <PageHeader
        title="Analytics"
        action={
          menu.length ? (
            <div className="page-actions">
              <OverflowMenu label="Analytics options" items={menu} />
            </div>
          ) : undefined
        }
      />
      <Presence>
        {resetting && (
          <Dialog
            key="analytics"
            open
            title="Clear analytics?"
            busy={resetBusy}
            onClose={() => setResetting(false)}
            description="Counting starts again from now. Nothing is deleted: History still shows the earlier numbers."
          >
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setResetting(false)}>
                Cancel
              </Button>
              <Button
                busy={resetBusy}
                onClick={() => {
                  setResetBusy(true);
                  void usage.reset!()
                    .then(() => {
                      setHistory(false);
                      return result.refetch();
                    })
                    .finally(() => {
                      setResetBusy(false);
                      setResetting(false);
                    });
                }}
              >
                Clear
              </Button>
            </div>
          </Dialog>
        )}
      </Presence>
      <Tabs label="Analytics sections" tabs={sections} value={tab} onChange={setTab} />
      {history && dashboard ? (
        <div className="ax-history" role="status">
          <History20Regular aria-hidden="true" />
          <span>
            History: every request ever recorded
            {result.data?.since
              ? ', including before the clear on ' +
                new Date(result.data.since).toLocaleDateString()
              : ''}
            .
          </span>
        </div>
      ) : (
        <p className="ax-about">
          {section.about}
          {dashboard && result.data?.since
            ? ' Since ' + new Date(result.data.since).toLocaleDateString() + '.'
            : ''}
        </p>
      )}
      {history && dashboard && (
        <div className="ax-history-actions">
          <Button variant="secondary" onClick={() => setHistory(false)}>
            <ArrowUndo20Regular aria-hidden="true" />
            Back to current
          </Button>
        </div>
      )}
      <div id="analytics-content" role="region" aria-label={section.label}>
        {tab === 'system' ? (
          <>
            {systemNotice && (
              <p role="status" className="ax-note">
                {systemNotice}
              </p>
            )}
            <SystemTab onNotice={setSystemNotice} />
          </>
        ) : tab === 'log' ? (
          <>
            {systemNotice && (
              <p role="status" className="ax-note">
                {systemNotice}
              </p>
            )}
            <ActivityTab onNotice={setSystemNotice} />
          </>
        ) : result.error ? (
          <ServiceFailure
            error={result.error}
            onRetry={() => {
              void result.refetch();
            }}
          />
        ) : !result.data ? (
          <LoadingState label="Loading Analytics…" />
        ) : (
          <AnalyticsDashboard report={result.data} tab={tab} />
        )}
      </div>
    </div>
  );
}
