import { Settings20Regular, Person20Regular } from '../ui/appIcons';
import { useSession } from '../../features/auth/SessionProvider';
import { ActionLink } from '../ui/ActionLink';
import { useProfile } from '../../app/useProfile';

export function SidebarFooter({
  onNavigate,
  collapsed,
  attention = false,
}: {
  onNavigate: () => void;
  collapsed: boolean;
  attention?: boolean;
}) {
  const { user } = useSession();
  const { profile } = useProfile(user?.id);
  return (
    <nav className="sidebar-utilities" aria-label="Workspace utilities">
      <ActionLink
        to="/settings"
        title={attention ? 'Settings: security setup is unfinished' : 'Settings'}
        iconOnly={false}
        tooltip={collapsed}
        className={'sidebar-utility' + (attention ? ' has-attention' : '')}
        onClick={onNavigate}
      >
        <span className="nav-icon">
          <Settings20Regular aria-hidden="true" />
          {attention && <span className="attention-dot" aria-hidden="true" />}
        </span>
        <span className="nav-text">Settings</span>
        {attention && <span className="sr-only"> (security setup unfinished)</span>}
      </ActionLink>
      <ActionLink
        to="/account"
        title="Account"
        iconOnly={false}
        tooltip={collapsed}
        className="sidebar-utility account-trigger"
        onClick={onNavigate}
      >
        <span className="user-avatar">
          {profile.photo ? (
            <img src={profile.photo} alt="" />
          ) : (
            <Person20Regular aria-hidden="true" />
          )}
        </span>
        <span className="account-label">
          <strong>{profile.name || user?.name}</strong>
          <small>{profile.title || user?.role}</small>
        </span>
      </ActionLink>
    </nav>
  );
}
