import { MetadataHost } from '../ui/MetadataDialog';
import { ActivityPanel } from './ActivityPanel';
import { QueryHistoryProvider, useQueryHistory } from '../../features/ask/QueryHistory';
import { BotSparkle20Regular, Dismiss20Regular } from '../ui/appIcons';
import { Suspense, useEffect, useRef, useState } from 'react';
import {
  BookOpen20Regular as BookOpen,
  Library20Regular as Collections,
  PlugConnected20Regular as Plug,
  People20Regular as People,
  ChartMultiple20Regular as ChartNoAxesColumn,
  Edit20Regular as SquarePen,
  PanelLeftExpand20Regular as PanelLeftOpen,
} from '../ui/appIcons';
import { Outlet, useLocation } from 'react-router-dom';
import { ActionLink } from '../ui/ActionLink';
import { Button } from '../primitives';
import { Brand } from '../ui/Brand';

import { ErrorNotice, LoadingState } from '../ui/Feedback';
import { useSession } from '../../features/auth/SessionProvider';
import { useServices } from '../../services/ServicesProvider';
import { SidebarFooter } from './SidebarFooter';
import { ThemeToggle } from './ThemeToggle';
import { PersonalizationProvider } from '../../app/PersonalizationProvider';
import { prefetchPage, warmPages } from '../../app/prefetch';
import { useSecurityReminder } from '../../features/security/useSecurityReminder';
import { UniversalSearchButton } from '../../features/search/UniversalSearch';
import { NotificationToasts } from '../../features/notifications/NotificationToasts';
import { DoNotDisturbToggle } from '../../features/notifications/NotificationSettings';
import { useNotifications } from '../../features/notifications/useNotifications';
import { Alert20Regular } from '../ui/appIcons';

const navigation: Array<{
  to: string;
  label: string;
  icon: typeof SquarePen;
  admin: boolean;
  adminBadge?: boolean;
  group: 'chat' | 'library' | 'quality' | 'connections' | 'insights';
  requires?: 'access';
}> = [
  { to: '/', label: 'New Chat', icon: SquarePen, admin: false, group: 'chat' },
  { to: '/collections', label: 'Collections', icon: Collections, admin: false, group: 'chat' },
  {
    to: '/notifications',
    label: 'Notifications',
    icon: Alert20Regular,
    admin: false,
    group: 'chat',
  },
  { to: '/knowledge', label: 'Knowledge', icon: BookOpen, admin: true, group: 'library' },
  {
    to: '/access',
    label: 'Access',
    icon: People,
    admin: true,
    group: 'connections',
    requires: 'access',
  },
  {
    to: '/models',
    label: 'AI models',
    icon: BotSparkle20Regular,
    admin: true,
    group: 'connections',
  },
  {
    to: '/plugins',
    label: 'Plugins',
    icon: Plug,
    admin: false,
    adminBadge: true,
    group: 'connections',
  },
  { to: '/usage', label: 'Analytics', icon: ChartNoAxesColumn, admin: false, group: 'insights' },
];
function SidebarNavigation({ onClose, collapsed }: { onClose: () => void; collapsed: boolean }) {
  const history = useQueryHistory();
  const { user } = useSession();
  const services = useServices();
  const { unread } = useNotifications();
  const items = navigation.filter(
    (item) =>
      (!item.admin || user?.role === 'ADMIN') &&
      (!item.requires || Boolean(services[item.requires])),
  );
  // Everyday pages load in the background after sign-in; admin and report pages load when pointed at or focused.
  const warmKey = items
    .filter((item) => item.group === 'chat' || item.group === 'library')
    .map((item) => item.to)
    .join(' ');
  useEffect(() => warmPages([...warmKey.split(' '), '/settings', '/account']), [warmKey]);
  return (
    <>
      {items.map(({ to, label, icon: Icon, admin, adminBadge, group }, index) => (
        <div
          key={to}
          className="navigation-item"
          data-group-start={index > 0 && items[index - 1]?.group !== group}
        >
          <ActionLink
            to={to}
            title={label}
            tooltip={collapsed}
            iconOnly={false}
            aria-label={label}
            end={to === '/'}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') prefetchPage(to);
            }}
            onFocus={() => prefetchPage(to)}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              if (to === '/') history.startNew();
              onClose();
            }}
          >
            <span className="nav-icon">
              <Icon aria-hidden="true" />
            </span>
            <span className="nav-text">{label}</span>
            {to === '/notifications' && unread > 0 && (
              <span className="nav-badge" aria-label={unread + ' unread'}>
                {unread > 99 ? '99+' : unread}
              </span>
            )}
            {(admin || (adminBadge && user?.role === 'ADMIN')) && (
              <span className="admin-tag">Admin</span>
            )}
          </ActionLink>
        </div>
      ))}
    </>
  );
}
type SidebarMode = 'icons' | 'expanded';

/** Browser tab names for pages reached from inside other pages, longest path first. */
const PAGE_TITLES: ReadonlyArray<readonly [string, string]> = [
  ['/plugins/trash', 'Plugins in Trash'],
  ['/knowledge/folders', 'Folder'],
  ['/knowledge/trash', 'Trash'],
  ['/knowledge/new', 'Add knowledge'],
  ['/collections/notes', 'Note'],
  ['/sources', 'Source'],
  ['/settings', 'Settings'],
  ['/account', 'Account'],
  ['/help', 'Help'],
  ['/notifications', 'Notifications'],
];

export function AppShell() {
  const { user } = useSession();
  return user ? (
    <PersonalizationProvider userId={user.id}>
      <WorkspaceShell />
    </PersonalizationProvider>
  ) : null;
}
function WorkspaceShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const restoreNavigationFocus = useRef(false);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 800px)');
    const change = (event: MediaQueryListEvent) => setMobile(event.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  // The open panel slides in with CSS (see the overlay section of styles/surfaces.css) and closes at once.
  const peek = menuOpen;
  const sidebar: SidebarMode = peek ? 'expanded' : 'icons';
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: Event) => {
      if (document.querySelector('dialog[open]')) return;
      if (
        event.target instanceof Element &&
        !event.target.closest('#workspace-sidebar') &&
        !mobileToggle.current?.contains(event.target)
      )
        setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('dialog[open]')
      )
        return;
      restoreNavigationFocus.current = true;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (peek || !restoreNavigationFocus.current) return;
    restoreNavigationFocus.current = false;
    (mobile
      ? mobileToggle.current
      : document.querySelector<HTMLButtonElement>('.sidebar-mode-button')
    )?.focus({ preventScroll: true });
  }, [mobile, peek]);

  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const { user, logoutError } = useSession();

  const reminder = useSecurityReminder();
  // While the page scrolls, a pinned transparent shield covers the content, so rows sliding under a still mouse do not each
  // trigger a hover repaint (the main source of scroll jank on long lists). Only the shield restyles when this flips,
  // and hover returns 120 ms after scrolling stops. Wheel input over the shield still scrolls the page.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    let timer = 0;
    const scrolling = () => {
      if (!timer) main.dataset.scrolling = '';
      else window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        delete main.dataset.scrolling;
      }, 120);
    };
    main.addEventListener('scroll', scrolling, { passive: true });
    return () => {
      main.removeEventListener('scroll', scrolling);
      window.clearTimeout(timer);
      delete main.dataset.scrolling;
    };
  }, []);
  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true });
    if (location.pathname !== '/' && mainRef.current) mainRef.current.scrollTop = 0;
    const page = navigation.find(
      (item) =>
        item.to === location.pathname ||
        (item.to !== '/' && location.pathname.startsWith(`${item.to}/`)),
    );
    // Pages that are not in the sidebar get their own name, never a neighbour's.
    const named = PAGE_TITLES.find(
      ([prefix]) => location.pathname === prefix || location.pathname.startsWith(prefix + '/'),
    );
    const specific = named && (!page || named[0].length > page.to.length) ? named[1] : null;
    document.title = `${specific ?? page?.label ?? 'Workspace'} · KnowledgeBridge`;
  }, [location.pathname]);
  const sidebarContent = (
    <>
      <div className="sidebar-heading">
        <Brand className="brand-title" />
        {(!mobile || menuOpen) && (
          <Button
            iconOnly
            className="sidebar-mode-button"
            variant="ghost"
            title={menuOpen ? 'Close navigation panel' : 'Open navigation panel'}
            aria-label={menuOpen ? 'Close navigation panel' : 'Open navigation panel'}
            aria-controls="workspace-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? (
              <Dismiss20Regular aria-hidden="true" />
            ) : (
              <PanelLeftOpen aria-hidden="true" />
            )}
          </Button>
        )}
      </div>
      <div className="sidebar-search-row">
        <UniversalSearchButton collapsed={!mobile && sidebar === 'icons'} />
      </div>
      <nav id="workspace-navigation" aria-label="Main navigation" className="navigation">
        <SidebarNavigation
          collapsed={!mobile && sidebar === 'icons'}
          onClose={() => setMenuOpen(false)}
        />
      </nav>
      <div className="sidebar-footer">
        <SidebarFooter
          collapsed={!mobile && sidebar === 'icons'}
          onNavigate={() => setMenuOpen(false)}
          attention={reminder.attention}
        />
      </div>
    </>
  );
  return (
    <QueryHistoryProvider key={user?.id ?? 'anonymous'} userId={user?.id}>
      <div className="workspace" data-sidebar={sidebar}>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {(!mobile || peek) && (
          <aside
            id="workspace-sidebar"
            data-mode={sidebar}
            className="sidebar surface"
            data-peek={peek ? '' : undefined}
            onDoubleClick={() => {
              if (!mobile && !menuOpen) setMenuOpen(true);
            }}
          >
            <div className="sidebar-content-motion panel-content-motion">{sidebarContent}</div>
          </aside>
        )}
        <div className="content-canvas">
          <div className="workspace-corners">
            <div className="workspace-leading">
              {mobile && (
                <Button
                  ref={mobileToggle}
                  aria-hidden={menuOpen || undefined}
                  tabIndex={menuOpen ? -1 : undefined}
                  iconOnly
                  variant="ghost"
                  title={menuOpen ? 'Close navigation panel' : 'Open navigation panel'}
                  aria-label={menuOpen ? 'Close navigation panel' : 'Open navigation panel'}
                  aria-controls="workspace-sidebar"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(!menuOpen)}
                >
                  {menuOpen ? (
                    <Dismiss20Regular aria-hidden="true" />
                  ) : (
                    <PanelLeftOpen aria-hidden="true" />
                  )}
                </Button>
              )}
              <div id="workspace-leading-slot" className="workspace-leading-slot" />
            </div>
            <ThemeToggle />
          </div>
          {logoutError && <ErrorNotice message={logoutError.message} />}
          <NotificationToasts
            security={{ missing: reminder.missing, due: reminder.due, dismiss: reminder.dismiss }}
          />
          <MetadataHost />
          <DoNotDisturbToggle />
          <div id="knowledge-selection-slot" className="knowledge-selection-slot" />
          <main id="main-content" ref={mainRef} tabIndex={-1}>
            <div className="scroll-shield" aria-hidden="true" />
            <ActivityPanel />
            <Suspense fallback={<LoadingState label="Loading workspace page…" />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </QueryHistoryProvider>
  );
}
