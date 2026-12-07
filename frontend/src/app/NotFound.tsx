import { ArrowLeft20Regular as ArrowLeft } from '../components/ui/appIcons';
import { Link } from 'react-router-dom';
import { Surface } from '../components/ui/Surface';

export function NotFound() {
  return (
    <Surface className="empty-state">
      <p className="eyebrow">404</p>
      <h1>That page isn’t here.</h1>
      <p>Return to your workspace to continue.</p>
      <Link className="button button-primary" to="/">
        <ArrowLeft aria-hidden="true" /> Back to workspace
      </Link>
    </Surface>
  );
}
