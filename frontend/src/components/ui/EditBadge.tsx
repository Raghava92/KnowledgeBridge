import { Edit20Regular } from './appIcons';

/** A small pencil on the corner of an icon that is itself a button, so it reads as "change this icon". */
export function EditBadge() {
  return (
    <span className="edit-badge" aria-hidden="true">
      <Edit20Regular />
    </span>
  );
}
