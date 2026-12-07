import { ArrowDownload20Regular } from '../../components/ui/appIcons';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/csr/BookOpenText';
import { WrenchIcon } from '@phosphor-icons/react/dist/csr/Wrench';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/ui/Dialog';
import { documentationGuides } from '../../domain/projectLinks';
import type { ProjectGuide } from '../../domain/projectLinks';

const icons: Record<ProjectGuide['id'], typeof BookOpenTextIcon> = {
  'setup-guide': WrenchIcon,
  'user-manual': BookOpenTextIcon,
};

/** One guide: what it covers, its size, and View (the in-app viewer) or Download. */
function GuideRow({ guide }: { guide: ProjectGuide }) {
  const Glyph = icons[guide.id];
  return (
    <li className="team-row guide-row">
      <span className="guide-icon" aria-hidden="true">
        <Glyph size={22} weight="duotone" />
      </span>
      <div className="team-row-text">
        <h3>{guide.title}</h3>
        <p className="team-role">{guide.summary}</p>
        <p className="guide-note">{guide.note}</p>
      </div>
      <div className="guide-actions">
        <Link className="button button-secondary" to={`/home/view/${guide.id}`}>
          View
        </Link>
        <a
          className="button button-secondary"
          href={guide.url}
          download={guide.url.split('/').pop()}
          aria-label={`Download ${guide.title} (PDF)`}
        >
          <ArrowDownload20Regular aria-hidden="true" />
          Download
        </a>
      </div>
    </li>
  );
}

/** The Documentation box's choice: the Setup Guide and the Complete User Manual, each to view or download. */
export function DocumentationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      title="Documentation"
      description="Choose a guide to read in the browser or download as PDF."
      onClose={onClose}
      lightDismiss
      className="team-dialog"
      closeLabel="Close documentation"
    >
      <ul className="team-list">
        {documentationGuides.map((guide) => (
          <GuideRow key={guide.id} guide={guide} />
        ))}
      </ul>
    </Dialog>
  );
}
