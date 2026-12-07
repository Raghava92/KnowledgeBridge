import { useState } from 'react';
import { usePageAction } from '../search/usePageAction';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { ArrowLeft20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Tabs } from '../../components/primitives';
import { PageHeader } from '../../components/ui/PageHeader';
import { GroupsTab } from './GroupsTab';
import { PeopleTab } from './PeopleTab';
import { TrashTab } from './TrashTab';
import { DomainsTab } from './DomainsTab';
import { SsoTab } from './SsoTab';
import { useAccessData } from './useAccessData';
import { TabGuide } from '../../components/ui/TabGuide';
import { accessGuides } from './accessGuides';

type TabId = 'people' | 'groups' | 'domains' | 'sso';
type View = TabId | 'trash';

/** ADMIN only. People, the groups they can read, allowed email domains and single sign-on; the audit trail is in Analytics. */
export function AccessPage() {
  const { access } = useServices();
  const { user } = useSession();
  const { groups, users } = useAccessData();
  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'people', label: 'People' },
    { id: 'groups', label: 'Groups' },
    ...(access?.domains ? [{ id: 'domains' as const, label: 'Domains' }] : []),
    ...(access?.sso ? [{ id: 'sso' as const, label: 'Single sign-on' }] : []),
  ];
  const [view, setView] = useState<View>('people');
  const [notice, setNotice] = useState('');
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  usePageAction(
    user?.role === 'ADMIN' && access
      ? {
          people: () => setView('people'),
          groups: () => setView('groups'),
          trash: () => setView('trash'),
          domains: () => setView('domains'),
          sso: () => setView('sso'),
        }
      : {},
  );

  if (user?.role !== 'ADMIN') return <p role="alert">Access is available to administrators.</p>;
  if (!access)
    return (
      <div className="page-stack">
        <PageHeader title="Access" />
        <p className="muted">Account administration is not connected for this workspace.</p>
      </div>
    );

  return (
    <div className="page-stack access-page">
      <PageHeader
        eyebrow="Administration"
        title="Access"
        description="People, groups and sign-in."
        action={
          view === 'people' || view === 'groups' || view === 'domains' ? (
            <div className="page-actions access-header-actions" ref={setActionHost} />
          ) : undefined
        }
      />
      {view === 'trash' ? (
        <div className="page-actions">
          <Button
            variant="secondary"
            onClick={() => {
              setView('people');
              setNotice('');
            }}
          >
            <ArrowLeft20Regular aria-hidden="true" />
            Back to Access
          </Button>
          <h2>Trash</h2>
        </div>
      ) : (
        <>
          <Tabs
            label="Access sections"
            tabs={tabs}
            value={view}
            onChange={(id) => {
              setView(id);
              setNotice('');
            }}
          />
          <TabGuide key={view} guide={accessGuides[view]} />
        </>
      )}
      {notice && (
        <p role="status" className="usage-note">
          {notice}
        </p>
      )}
      {view === 'people' && (
        <PeopleTab
          actionHost={actionHost}
          onNotice={setNotice}
          onOpenTrash={() => {
            setView('trash');
            setNotice('');
          }}
        />
      )}
      {view === 'groups' && (
        <GroupsTab
          actionHost={actionHost}
          onNotice={setNotice}
          onOpenTrash={() => {
            setView('trash');
            setNotice('');
          }}
        />
      )}
      {view === 'trash' && <TrashTab onNotice={setNotice} />}
      {view === 'domains' && access.domains && (
        <DomainsTab
          service={access}
          groups={groups.data ?? []}
          people={users.data ?? []}
          actionHost={actionHost}
          onNotice={setNotice}
        />
      )}
      {view === 'sso' && access.sso && <SsoTab service={access} onNotice={setNotice} />}
    </div>
  );
}
