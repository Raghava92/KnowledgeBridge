import { lazy, Suspense, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, EmbeddedPageContext } from '../../components/ui/PageHeader';
import {
  DocumentSearch20Regular,
  Flag20Regular,
  History20Regular,
  Notebook20Regular,
  Sparkle20Regular,
  TaskListLtr20Regular,
} from '../../components/ui/appIcons';
import { Tabs } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { HistoryPanel } from '../ask/HistoryPage';
import { SavedItemsPanel } from './SavedItemsPanel';
import { NotebookPanel } from './NotebookPanel';
import { useSession } from '../auth/SessionProvider';
import { TabActionsSlot } from '../../components/ui/TabActions';
import { TabGuide } from '../../components/ui/TabGuide';
import { libraryGuides } from './libraryGuides';

const RequestsPage = lazy(() =>
  import('../productivity/RequestsPage').then((module) => ({ default: module.RequestsPage })),
);
const ChatReports = lazy(() =>
  import('../usage/ChatReports').then((module) => ({ default: module.ChatReports })),
);
const ReviewsPage = lazy(() =>
  import('../productivity/ReviewsPage').then((module) => ({ default: module.ReviewsPage })),
);

const tabs = [
  { id: 'history', label: 'History', icon: <History20Regular aria-hidden="true" /> },
  { id: 'notebook', label: 'Notebook', icon: <Notebook20Regular aria-hidden="true" /> },
  { id: 'prompts', label: 'Prompts', icon: <Sparkle20Regular aria-hidden="true" /> },
  { id: 'requests', label: 'Requests', icon: <TaskListLtr20Regular aria-hidden="true" /> },
  { id: 'reviews', label: 'Reviews', icon: <DocumentSearch20Regular aria-hidden="true" /> },
  { id: 'reports', label: 'Reports', icon: <Flag20Regular aria-hidden="true" /> },
] as const;
type TabId = (typeof tabs)[number]['id'];

/**
 * Collections: everything a person keeps and works on in one page: recent chats, saved answers and notes, reusable
 * prompts, and the team's knowledge requests and source reviews (formerly the Workspace page).
 */
export function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useSession();
  const shownTabs = user?.role === 'ADMIN' ? tabs : tabs.filter((item) => item.id !== 'reports');
  const requested = params.get('tab');
  const tab: TabId =
    shownTabs.find((item) => item.id === (requested === 'bookmarks' ? 'notebook' : requested))
      ?.id ?? 'history';
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  return (
    <TabActionsSlot.Provider value={actions}>
      <div className="page-stack library-page">
        <PageHeader
          title="Collections"
          description="Chats, notes, prompts, requests and reviews."
        />
        <div className="tabs-with-actions">
          <Tabs
            label="Collections sections"
            tabs={shownTabs}
            value={tab}
            onChange={(id) => setParams(id === 'history' ? {} : { tab: id }, { replace: true })}
          />
          <div className="tab-actions" ref={setActions} />
        </div>
        <TabGuide key={tab} guide={libraryGuides[tab]} />
        {tab === 'history' && <HistoryPanel />}
        {tab === 'notebook' && <NotebookPanel />}
        {tab === 'prompts' && <SavedItemsPanel kind="prompt" />}
        {(tab === 'requests' || tab === 'reviews' || tab === 'reports') && (
          <EmbeddedPageContext.Provider value>
            <Suspense fallback={<LoadingState label="Loading…" />}>
              {tab === 'requests' ? (
                <RequestsPage />
              ) : tab === 'reviews' ? (
                <ReviewsPage />
              ) : (
                <ChatReports />
              )}
            </Suspense>
          </EmbeddedPageContext.Provider>
        )}
      </div>
    </TabActionsSlot.Provider>
  );
}
