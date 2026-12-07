import { BookOpenTextIcon } from '@phosphor-icons/react/dist/csr/BookOpenText';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/csr/GithubLogo';
import { useState } from 'react';
import type { FocusEvent, PointerEvent } from 'react';
import { Button } from '../../components/primitives';
import { useTooltip } from '../../components/ui/Tooltip';
import { sourceCodeUrl } from '../../domain/projectLinks';
import { DocumentationDialog } from './DocumentationDialog';

/**
 * The GitHub icon: a link that opens the source code in a new tab, or, until the address is set, a dimmed button
 * marked unavailable (a link without an address may not carry a label, so it would be invisible to screen readers).
 */
function SourceCodeLink() {
  const title = sourceCodeUrl ? 'Source code on GitHub' : 'Source code: link coming soon';
  const hint = useTooltip(title);
  const shared = {
    className: 'button button-ghost button-icon',
    'aria-describedby': hint.descriptionId,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => hint.show(event.currentTarget),
    onPointerLeave: hint.leave,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(':focus-visible')) hint.show(event.currentTarget, true);
    },
    onBlur: hint.hide,
  };
  const icon = <GithubLogoIcon size={20} aria-hidden="true" />;
  return (
    <>
      {sourceCodeUrl ? (
        <a
          {...shared}
          href={sourceCodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${title} (opens in a new tab)`}
        >
          {icon}
        </a>
      ) : (
        <button {...shared} type="button" aria-disabled="true" aria-label={title}>
          {icon}
        </button>
      )}
      {hint.tooltip}
    </>
  );
}

/** The home page header's two icons before Sign in: Documentation (its two guides in a dialog) and GitHub. */
export function HeaderLinks() {
  const [docsOpen, setDocsOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        iconOnly
        title="Documentation"
        aria-haspopup="dialog"
        onClick={() => setDocsOpen(true)}
      >
        <BookOpenTextIcon size={20} aria-hidden="true" />
      </Button>
      <SourceCodeLink />
      <DocumentationDialog open={docsOpen} onClose={() => setDocsOpen(false)} />
    </>
  );
}
