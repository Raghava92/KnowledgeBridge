import { LockClosed20Regular as LockKeyhole } from '../../components/ui/appIcons';
import { Link } from 'react-router-dom';
import { Surface } from '../../components/ui/Surface';

export function ForbiddenPage() {
  return (
    <Surface className="empty-state">
      <div className="icon-tile">
        <LockKeyhole aria-hidden="true" />
      </div>
      <p className="eyebrow">Access restricted</p>
      <h1>This area requires an admin.</h1>
      <p>Your current account can ask questions and browse entities.</p>
      <Link className="button button-primary" to="/">
        Return to Ask
      </Link>
    </Surface>
  );
}
