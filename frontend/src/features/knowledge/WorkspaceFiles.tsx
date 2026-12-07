import { Delete20Regular, ArrowUndo20Regular } from '../../components/ui/appIcons';
import { useState } from 'react';
import { Button } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import type { KnowledgeItem } from '../../domain/knowledge';
import { DocumentOpen } from './DocumentOpen';
import { matchesSearch } from '../../domain/search';

export function WorkspaceFiles({
  item,
  showNotes = true,
  removing = [],
  disabled = false,
  onToggleRemove,
}: {
  item: KnowledgeItem;
  showNotes?: boolean;
  removing?: string[];
  disabled?: boolean;
  onToggleRemove?: (id: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  if (!item.attachments?.length) return null;
  const matched = item.attachments.filter((file) => matchesSearch(file.name, filter));
  const last = Math.max(0, Math.ceil(matched.length / 20) - 1);
  const current = Math.min(page, last);
  const visible = matched.slice(current * 20, current * 20 + 20);
  return (
    <section className="workspace-files" aria-label="Workspace files">
      <h2>
        Files <span className="muted">{item.attachments.length}</span>
      </h2>
      <p className="muted">
        All files share this knowledge workspace's entities and access policy.
      </p>
      {showNotes && item.workspaceNotes && (
        <section>
          <h3>Workspace notes</h3>
          <p className="document-content">{item.workspaceNotes}</p>
        </section>
      )}
      <SearchField
        label="Find a file"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setPage(0);
        }}
      />
      {!matched.length && <p className="muted">No files match this name.</p>}
      <div className="workspace-file-list">
        {visible.map((file) => {
          const staged = removing.includes(file.id);
          const actionLabel = (staged ? 'Undo removal of ' : 'Remove file ') + file.name;
          return (
            <article key={file.id} className="workspace-file-row" data-removing={staged}>
              <DocumentOpen
                id={item.id}
                attachmentId={file.id}
                name={file.name}
                downloadAllowed={item.downloadAllowed ?? false}
                metadata={
                  <div className="workspace-file-meta">
                    <span>
                      {(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })}{' '}
                      KB
                    </span>
                    <span>
                      {file.status === 'ready'
                        ? 'Text extracted'
                        : file.status === 'stored'
                          ? 'Stored · not searchable'
                          : 'Extraction failed'}
                    </span>
                    {file.message && <span>{file.message}</span>}
                  </div>
                }
                actions={
                  onToggleRemove && (
                    <Button
                      iconOnly
                      className={staged ? undefined : 'destructive-action'}
                      title={actionLabel}
                      variant="ghost"
                      disabled={disabled}
                      onClick={() => onToggleRemove(file.id)}
                    >
                      {staged ? (
                        <ArrowUndo20Regular aria-hidden="true" />
                      ) : (
                        <Delete20Regular className="action-glyph" aria-hidden="true" />
                      )}
                    </Button>
                  )
                }
              />
            </article>
          );
        })}
      </div>
      {matched.length > 20 && (
        <div className="page-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            Previous files
          </Button>
          <span aria-live="polite">
            Page {current + 1} of {last + 1}
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next files
          </Button>
        </div>
      )}
    </section>
  );
}
