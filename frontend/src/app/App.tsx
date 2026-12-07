import { lazy, Suspense, useEffect, useState } from 'react';
import { startPivotTabs } from './pivot';
import {
  MovedPath,
  WorkspacePage,
  WorkspaceRedirect,
} from '../features/productivity/WorkspacePage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PublicEntry } from './PublicEntry';
import { StepUpHost } from '../features/security/StepUpHost';
import { HomePage } from '../features/home/HomePage';
const loadAskPage = () => import('../features/ask/AskPage');
const AppShell = lazy(async () => {
  const shell = import('../components/layout/AppShell');
  // On the chat entry, load the frame and its first page together rather than serially.
  if (window.location.pathname === '/') await Promise.all([shell, loadAskPage()]);
  return { default: (await shell).AppShell };
});
const NotePage = lazy(() =>
  import('../features/library/NotePage').then((module) => ({ default: module.NotePage })),
);
const LibraryPage = lazy(() =>
  import('../features/library/LibraryPage').then((module) => ({ default: module.LibraryPage })),
);
const ProjectViewer = lazy(() =>
  import('../features/home/ProjectViewer').then((module) => ({ default: module.ProjectViewer })),
);
const AskPage = lazy(() => loadAskPage().then((module) => ({ default: module.AskPage })));
const HelpPage = lazy(() =>
  import('../features/help/HelpPage').then((module) => ({ default: module.HelpPage })),
);
const SettingsPage = lazy(() =>
  import('../components/layout/SettingsPage').then((module) => ({ default: module.SettingsPage })),
);
const AccountPage = lazy(() =>
  import('../components/layout/AccountPage').then((module) => ({ default: module.AccountPage })),
);
const AccessPage = lazy(() =>
  import('../features/access/AccessPage').then((module) => ({ default: module.AccessPage })),
);
const ModelsPage = lazy(() =>
  import('../features/models/ModelsPage').then((module) => ({ default: module.ModelsPage })),
);
import { FocusModality } from '../components/ui/FocusModality';
import { SearchHighlight } from '../components/ui/SearchHighlight';
import { NoteMarks } from '../components/ui/NoteMarks';
import { TableLabels } from '../components/ui/TableLabels';
import { ErrorBoundary } from './ErrorBoundary';
import { NotFound } from './NotFound';
import { SessionThemeProvider } from './ThemeProvider';
import { ServicesProvider } from '../services/ServicesProvider';
import type { AppServices } from '../services/ServicesProvider';
import { createDemoServices } from '../mocks/services';
import { createSpringServices } from '../services/springTransports';
import { SessionProvider } from '../features/auth/SessionProvider';
import { SessionGate, RequireSession } from '../features/auth/RequireSession';
import { ForbiddenPage } from '../features/auth/ForbiddenPage';
import { LoadingState } from '../components/ui/Feedback';
const LoginPage = lazy(() =>
  import('../features/auth/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const SourcePage = lazy(() =>
  import('../features/knowledge/SourcePage').then((module) => ({ default: module.SourcePage })),
);
const KnowledgePage = lazy(() =>
  import('../features/knowledge/KnowledgePage').then((module) => ({
    default: module.KnowledgePage,
  })),
);
const FolderPage = lazy(() =>
  import('../features/knowledge/KnowledgePage').then((module) => ({ default: module.FolderPage })),
);
const TrashPage = lazy(() =>
  import('../features/knowledge/TrashPage').then((module) => ({ default: module.TrashPage })),
);
const NotificationsPage = lazy(() =>
  import('../features/notifications/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
);
const IntegrationsPage = lazy(() =>
  import('../features/integrations/IntegrationsPage').then((module) => ({
    default: module.IntegrationsPage,
  })),
);
const UsagePage = lazy(() =>
  import('../features/usage/UsagePage').then((module) => ({ default: module.UsagePage })),
);
const KnowledgeCreatePage = lazy(() =>
  import('../features/knowledge/KnowledgeEntryPage').then((module) => ({
    default: module.KnowledgeCreatePage,
  })),
);
const KnowledgeEditPage = lazy(() =>
  import('../features/knowledge/KnowledgeEntryPage').then((module) => ({
    default: module.KnowledgeEditPage,
  })),
);

export function App({ services }: { services?: AppServices }) {
  useEffect(() => startPivotTabs(), []);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: false },
          mutations: { retry: false },
        },
      }),
  );
  const [initialServices] = useState<AppServices>(
    () =>
      services ??
      (import.meta.env.VITE_KB_BACKEND === 'spring'
        ? createSpringServices()
        : createDemoServices()),
  );
  return (
    <ErrorBoundary>
      <FocusModality />
      <SearchHighlight />
      <NoteMarks />
      <TableLabels />
      <QueryClientProvider client={queryClient}>
        <ServicesProvider services={initialServices}>
          <StepUpHost />
          <SessionProvider>
            <SessionThemeProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="home" element={<HomePage />} />
                  <Route
                    path="home/view/:id"
                    element={
                      <Suspense fallback={<LoadingState label="Opening…" />}>
                        <ProjectViewer />
                      </Suspense>
                    }
                  />
                  <Route element={<PublicEntry />}>
                    <Route element={<SessionGate />}>
                      <Route
                        path="login"
                        element={
                          <Suspense
                            fallback={
                              <div className="session-screen">
                                <LoadingState label="Loading sign-in…" />
                              </div>
                            }
                          >
                            <LoginPage />
                          </Suspense>
                        }
                      />
                      <Route element={<RequireSession />}>
                        <Route
                          element={
                            <Suspense
                              fallback={
                                <div className="session-screen">
                                  <LoadingState label="Loading workspace…" />
                                </div>
                              }
                            >
                              <AppShell />
                            </Suspense>
                          }
                        >
                          <Route index element={<AskPage />} />
                          <Route path="collections" element={<LibraryPage />} />
                          <Route path="collections/notes/:id" element={<NotePage />} />
                          <Route
                            path="library/*"
                            element={<MovedPath from="/library" to="/collections" />}
                          />
                          <Route path="notifications" element={<NotificationsPage />} />
                          <Route path="history" element={<Navigate to="/collections" replace />} />
                          <Route path="settings" element={<SettingsPage />} />
                          <Route path="account" element={<AccountPage />} />
                          <Route path="help" element={<HelpPage />} />
                          <Route path="workspace" element={<WorkspacePage />} />
                          <Route path="reviews" element={<WorkspaceRedirect tab="reviews" />} />
                          <Route path="requests" element={<WorkspaceRedirect tab="requests" />} />
                          <Route path="sources/:id" element={<SourcePage />} />
                          <Route path="usage" element={<UsagePage />} />
                          <Route path="plugins" element={<IntegrationsPage />} />
                          <Route
                            path="integrations/*"
                            element={<MovedPath from="/integrations" to="/plugins" />}
                          />
                          <Route element={<RequireSession admin />}>
                            <Route path="plugins/trash" element={<IntegrationsPage />} />
                          </Route>
                          <Route element={<RequireSession admin />}>
                            <Route path="models" element={<ModelsPage />} />
                            <Route path="access" element={<AccessPage />} />
                            <Route path="knowledge" element={<KnowledgePage />} />
                            <Route path="knowledge/folders/:id" element={<FolderPage />} />
                            <Route path="knowledge/trash" element={<TrashPage />} />
                            <Route
                              path="knowledge/duplicates"
                              element={<Navigate to="/knowledge?tab=duplicates" replace />}
                            />
                            <Route
                              path="privacy"
                              element={<Navigate to="/knowledge?tab=privacy" replace />}
                            />
                            <Route path="knowledge/new" element={<KnowledgeCreatePage />} />
                            <Route path="knowledge/:id/edit" element={<KnowledgeEditPage />} />
                          </Route>
                          <Route path="forbidden" element={<ForbiddenPage />} />
                          <Route path="*" element={<NotFound />} />
                        </Route>
                      </Route>
                    </Route>
                  </Route>
                </Routes>
              </BrowserRouter>
            </SessionThemeProvider>
          </SessionProvider>
        </ServicesProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
