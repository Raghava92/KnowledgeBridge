import { openMetadata } from '../../components/ui/MetadataDialog';
import { associatedEntities } from '../../domain/associatedEntities';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown16Filled as ChevronDown,
  LockClosed20Regular,
  LockOpen20Regular,
  Delete20Regular,
  ArrowClockwise20Regular,
  Edit20Regular,
  FolderArrowRight20Regular,
  Info20Regular,
} from '../../components/ui/appIcons';
import { knowledgeTypeLabels } from '../../domain/knowledge';
import { Link, useNavigate } from 'react-router-dom';
import type { KnowledgeListItem } from '../../domain/knowledge';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { isMediaType } from '../../domain/media';
import { MediaRowStatus } from '../media/MediaRowStatus';

export type KnowledgeAction = {
  kind: 'lock' | 'unlock' | 'delete' | 'retry' | 'move';
  item: KnowledgeListItem;
};

type RowProps = {
  item: KnowledgeListItem;
  selectable: boolean;
  selected: boolean;
  expanded: boolean;
  busy: boolean;
  lockAvailable: boolean;
  canMove: boolean;
  folderLabel: string;
  onAction: (action: KnowledgeAction) => void;
  onToggle: (id: string) => void;
  onExpand: (id: string) => void;
};

/** The people, projects and teams found in one item, shown in a row under it. */
function EntityRows({ item }: { item: KnowledgeListItem }) {
  const entities = associatedEntities(item.entities);
  const kinds = ['person', 'project', 'team'] as const;
  return (
    <div className="entity-roster" aria-label={'Entities for ' + item.title}>
      {kinds.map((kind) => {
        const tags = item.entities?.filter((tag) => tag.kind === kind) ?? [];
        for (const entity of entities) {
          const known = tags.some((tag) => tag.name.toLowerCase() === entity.name?.toLowerCase());
          if (entity.kind === kind && entity.name && !known) tags.push({ kind, name: entity.name });
        }
        if (!tags.length) return null;
        const heading = kind === 'person' ? 'People' : kind === 'project' ? 'Projects' : 'Teams';
        return (
          <section key={kind}>
            <h3>
              {heading} <span>{tags.length}</span>
            </h3>
            <div className="entity-roster-scroll">
              <table className="entity-roster-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    {kind === 'person' && <th scope="col">Contact</th>}
                    <th scope="col">Aliases</th>
                  </tr>
                </thead>
                <tbody>
                  {tags.map((tag) => (
                    <tr key={tag.name}>
                      <th scope="row">
                        <span className="roster-avatar" aria-hidden="true">
                          {tag.name.slice(0, 1).toUpperCase()}
                        </span>
                        {tag.name}
                      </th>
                      {kind === 'person' && (
                        <td>
                          <div className="roster-contact">
                            {tag.email && <span>{tag.email}</span>}
                            {tag.phone && <span>{tag.phone}</span>}
                            {!tag.email && !tag.phone && <span className="muted">—</span>}
                          </div>
                        </td>
                      )}
                      <td>{tag.aliases?.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * One knowledge row. It is memoised and gets only plain values and stable callbacks, so ticking, expanding or a refetch
 * redraws the rows that changed, not the whole page of 25.
 */
const KnowledgeRow = memo(function KnowledgeRow(props: RowProps) {
  const {
    item,
    selectable,
    selected,
    expanded,
    busy,
    lockAvailable,
    canMove,
    folderLabel,
    onAction,
    onToggle,
    onExpand,
  } = props;
  const navigate = useNavigate();
  const entityCount = item.entities?.length ? associatedEntities(item.entities).length : 0;
  const files = item.attachments?.length ?? 0;
  const kind = files
    ? `Workspace · ${files} ${files === 1 ? 'file' : 'files'}`
    : knowledgeTypeLabels[item.type];
  return (
    <>
      <tr role="row" data-knowledge-id={item.id} data-selected={selected || undefined}>
        {selectable && (
          <td role="cell" className="roster-check">
            <input
              type="checkbox"
              className="row-check"
              aria-label={'Select ' + item.title}
              checked={selected}
              onChange={() => onToggle(item.id)}
            />
          </td>
        )}
        <td role="cell">
          <Link className="text-link" to={`/sources/${encodeURIComponent(item.id)}`}>
            {item.title}
          </Link>
          <p className="source-meta">
            {kind}
            {item.fileName ? ' · ' + item.fileName : ''}
            {folderLabel ? ' · in ' + folderLabel : ''}
          </p>
          {entityCount > 0 && (
            <button
              type="button"
              className="entity-count-badge entity-roster-toggle"
              aria-label={`Entities for ${item.title}`}
              aria-expanded={expanded}
              aria-controls={`entities-${item.id}`}
              onClick={() => onExpand(item.id)}
            >
              {entityCount} {entityCount === 1 ? 'entity' : 'entities'}{' '}
              <ChevronDown aria-hidden="true" />
            </button>
          )}
        </td>
        <td role="cell">{item.owner}</td>
        <td role="cell">{new Date(item.createdAt).toLocaleDateString()}</td>
        <td role="cell">
          <StatusBadge status={item.status} />
          {item.hidden && <span className="retrieval-lock-label">Locked</span>}
          {isMediaType(item.type) && <MediaRowStatus id={item.id} />}
        </td>
        <td role="cell">
          <div className="table-actions">
            <OverflowMenu
              variant="ghost"
              disabled={busy}
              label={'Actions for ' + item.title}
              items={[
                {
                  label: 'Edit',
                  icon: <Edit20Regular aria-hidden="true" />,
                  onSelect: () => navigate(`/knowledge/${encodeURIComponent(item.id)}/edit`),
                },
                {
                  label: 'Details',
                  icon: <Info20Regular aria-hidden="true" />,
                  onSelect: () => openMetadata('item', item.id),
                },
                ...(item.status === 'failed'
                  ? [
                      {
                        label: 'Retry ingestion',
                        icon: <ArrowClockwise20Regular aria-hidden="true" />,
                        onSelect: () => onAction({ kind: 'retry', item }),
                      },
                    ]
                  : []),
                ...(canMove
                  ? [
                      {
                        label: 'Move to folder',
                        icon: <FolderArrowRight20Regular aria-hidden="true" />,
                        onSelect: () => onAction({ kind: 'move', item }),
                      },
                    ]
                  : []),
                {
                  label: item.hidden ? 'Unlock retrieval' : 'Lock retrieval',
                  disabled: !lockAvailable,
                  hint: 'Retrieval locks need the full server',
                  icon: item.hidden ? (
                    <LockOpen20Regular aria-hidden="true" />
                  ) : (
                    <LockClosed20Regular aria-hidden="true" />
                  ),
                  onSelect: () => onAction({ kind: item.hidden ? 'unlock' : 'lock', item }),
                },
                {
                  label: 'Move to Trash',
                  icon: <Delete20Regular aria-hidden="true" />,
                  danger: true,
                  onSelect: () => onAction({ kind: 'delete', item }),
                },
              ]}
            />
          </div>
        </td>
      </tr>
      {entityCount > 0 && expanded && (
        <tr role="row" id={`entities-${item.id}`} className="knowledge-entities-row">
          <td role="cell" colSpan={selectable ? 6 : 5}>
            <EntityRows item={item} />
          </td>
        </tr>
      )}
    </>
  );
});

/**
 * The knowledge list. It keeps real table markup (with explicit roles) but lays each row out as a grid, so every row can
 * be skipped while off screen (content-visibility) and repainted on its own (containment); see styles/surfaces.css.
 */
export const KnowledgeTable = memo(function KnowledgeTable({
  items,
  busy,
  lockAvailable = false,
  onAction,
  canMove = false,
  folderPath,
  selected,
  onToggle,
  onToggleAll,
}: {
  items: KnowledgeListItem[];
  busy: boolean;
  lockAvailable?: boolean;
  onAction: (action: KnowledgeAction) => void;
  canMove?: boolean;
  folderPath?: (folderId: string) => string;
  /** Ticked rows and how to change them; without these the table has no tick boxes. */
  selected?: ReadonlySet<string>;
  onToggle?: (id: string) => void;
  onToggleAll?: (on: boolean) => void;
}) {
  const selectable = Boolean(selected && onToggle && onToggleAll);
  const allTicked = selectable && items.length > 0 && items.every((item) => selected!.has(item.id));
  const someTicked = selectable && items.some((item) => selected!.has(item.id));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // The page passes new callback objects on each render; the rows get stable wrappers that call the latest ones.
  const latest = useRef({ onAction, onToggle });
  useLayoutEffect(() => {
    latest.current = { onAction, onToggle };
  });
  const act = useCallback((action: KnowledgeAction) => latest.current.onAction(action), []);
  const tick = useCallback((id: string) => latest.current.onToggle?.(id), []);
  const expand = useCallback(
    (id: string) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  return (
    <div className="table-scroll">
      <table
        className="knowledge-table knowledge-table--roster"
        role="table"
        data-selectable={selectable || undefined}
      >
        <caption className="sr-only">Knowledge items and ingestion status</caption>
        <thead role="rowgroup">
          <tr role="row">
            {selectable && (
              <th role="columnheader" scope="col" className="roster-check">
                <input
                  type="checkbox"
                  className="row-check"
                  aria-label="Select every item on this page"
                  checked={allTicked}
                  ref={(element) => {
                    if (element) element.indeterminate = someTicked && !allTicked;
                  }}
                  onChange={(event) => onToggleAll!(event.target.checked)}
                />
              </th>
            )}
            <th role="columnheader" scope="col">
              Knowledge
            </th>
            <th role="columnheader" scope="col">
              Owner
            </th>
            <th role="columnheader" scope="col">
              Added
            </th>
            <th role="columnheader" scope="col">
              Status
            </th>
            <th role="columnheader" scope="col">
              Actions
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.map((item) => (
            <KnowledgeRow
              key={item.id}
              item={item}
              selectable={selectable}
              selected={selected?.has(item.id) ?? false}
              expanded={expanded.has(item.id)}
              busy={busy}
              lockAvailable={lockAvailable}
              canMove={canMove}
              folderLabel={item.folderId && folderPath ? folderPath(item.folderId) : ''}
              onAction={act}
              onToggle={tick}
              onExpand={expand}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
});
