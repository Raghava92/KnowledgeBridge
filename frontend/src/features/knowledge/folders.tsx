import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../components/primitives';
import { Folder20Regular, ChevronDown16Regular } from '../../components/ui/appIcons';
import { FolderDestinationDialog } from './FolderDestinationDialog';
import type { ServiceError } from '../../services/errors';
import { excludeFolderTrees, foldersByParent } from '../../services/folderService';
import type { Folder } from '../../services/folderService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';

/** The knowledge folders this person may see; empty where the backend has no folders. */
export function useFolders() {
  const { folders } = useServices();
  const { user } = useSession();
  return useQuery<Folder[], ServiceError>({
    queryKey: ['folders', user?.id],
    enabled: Boolean(folders),
    queryFn: ({ signal }) => (folders ? folders.list(signal) : Promise.resolve([])),
    staleTime: 15_000,
  });
}

/**
 * Refreshes folders and, unless {@code foldersOnly}, the knowledge roster too (item counts and placements change
 * together). Callers that already refreshed knowledge through its own careful path pass true.
 */
export function useRefreshFolders(foldersOnly = false) {
  const client = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['folders'] }),
      client.invalidateQueries({ queryKey: ['metadata'] }),
      client.invalidateQueries({ queryKey: ['metadata-recent'] }),
      client.invalidateQueries({ queryKey: ['scope-knowledge-files'] }),
      ...(foldersOnly ? [] : [client.invalidateQueries({ queryKey: ['knowledge'] })]),
    ]);
  }, [client, foldersOnly]);
}

/** Every folder in tree order with its depth, for pickers; {@code exclude} drops a folder and everything under it. */
export function flattenFolders(
  folders: Folder[],
  exclude?: string,
): Array<{ folder: Folder; depth: number }> {
  const children = foldersByParent(folders);
  const out: Array<{ folder: Folder; depth: number }> = [];
  const visit = (parent: string, depth: number) => {
    for (const folder of children.get(parent) ?? []) {
      if (folder.id === exclude) continue;
      out.push({ folder, depth });
      visit(folder.id, depth + 1);
    }
  };
  visit('', 0);
  return out;
}

/** A folder picker: "Top level" plus every folder, indented by depth. */
export function FolderSelect({
  label,
  value,
  onChange,
  folders,
  exclude,
  disabled = false,
  topLabel = 'Top level (no folder)',
}: {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  folders: Folder[];
  exclude?: string;
  disabled?: boolean;
  topLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const refresh = useRefreshFolders();
  const choices = exclude ? excludeFolderTrees(folders, [exclude]) : folders;
  return (
    <>
      <Button
        variant="secondary"
        className="folder-picker-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
      >
        <Folder20Regular aria-hidden="true" />
        <span>{folders.find((folder) => folder.id === value)?.path ?? topLabel}</span>
        <ChevronDown16Regular aria-hidden="true" />
      </Button>
      {createPortal(
        <FolderDestinationDialog
          open={open}
          title={label}
          folders={choices}
          value={draft}
          onChange={setDraft}
          busy={false}
          error={null}
          actionLabel="Use folder"
          onCreated={refresh}
          onClose={() => setOpen(false)}
          onMove={() => {
            onChange(draft);
            setOpen(false);
          }}
        />,
        document.body,
      )}
    </>
  );
}
