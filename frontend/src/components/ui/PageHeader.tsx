import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { TabActions } from './TabActions';

/** A page shown as a tab of another page drops its title and description; its main action joins the parent's tab row. */
export const EmbeddedPageContext = createContext(false);

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const embedded = useContext(EmbeddedPageContext);
  if (embedded) {
    // The main action moves to the right end of the parent's tab row. The description is left out: the tab names the
    // page, and an empty row here would push the page's search lower than on the other tabs.
    return action ? <TabActions>{action}</TabActions> : null;
  }
  return (
    <header className="page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 title={title.length > 60 ? title : undefined}>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action}
    </header>
  );
}
