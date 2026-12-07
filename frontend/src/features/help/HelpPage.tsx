import { Navigate } from 'react-router-dom';
export function HelpPage() {
  return <Navigate to="/settings?section=guide" replace />;
}
