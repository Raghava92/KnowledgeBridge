import { Presence } from '../../motion/Presence';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { WorkspaceFiles } from './WorkspaceFiles';
import { DocumentOpen } from './DocumentOpen';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Select } from '../../components/ui/Select';
import { MultiSelect } from '../../components/ui/MultiSelect';
import { Dialog } from '../../components/primitives';
import {
  ArrowUpload20Regular as Upload,
  Edit20Regular,
  Delete20Regular,
  Dismiss20Regular,
  ArrowUndo20Regular,
  CloudArrowDown20Regular,
  Document20Regular,
  DocumentArrowUp20Regular,
  Folder20Regular,
  FolderArrowUp20Regular,
} from '../../components/ui/appIcons';
import { FolderSelect, useFolders, useRefreshFolders } from './folders';
import {
  batchEntries,
  folderPick,
  fromDrop,
  fromFolderInput,
  uploadFolder,
  withoutEntry,
} from './uploadFolder';
import { archiveBase, archiveKind, expandArchive } from './archives';
import type { ArchivePick } from './ArchiveRows';
import { addCount, ArchiveRows, archiveFolder, batchSummary, fileSize } from './ArchiveRows';
import type { FolderPick, FolderResult, PickedFile } from './uploadFolder';
import { z } from 'zod';
import { knowledgeTagSchema, knowledgeInputSchema } from '../../domain/knowledge';
import type { KnowledgeInput, KnowledgeItem, KnowledgeMetadata } from '../../domain/knowledge';
import type { ServiceError } from '../../services/errors';
import { ServiceError as RequestError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useRefreshKnowledge } from './queries';
import { alikeLabel } from '../../domain/duplicates';
import type { DuplicateMatch } from '../../domain/duplicates';
import { isMediaFile } from '../../domain/media';
import { endActivity, holdUpload, putActivity } from '../../services/activity';

const uploadFormSchema = knowledgeInputSchema.extend({ content: z.string() });
type Submission = {
  input: KnowledgeInput;
  key: string;
  files: File[];
  removeFileIds: string[];
  removeOriginal: boolean;
  extraGroups: string[];
};
const tagLabels = { person: 'People', project: 'Projects', team: 'Teams' };

/** How long the dialog waits for the lists to refresh before it closes; the lists finish refreshing behind it. */
const REFRESH_WAIT_MS = 1500;

/**
 * Waits for {@code work} or {@code ms}, whichever comes first, and never rejects. A server busy transcribing a long
 * recording can answer list requests slowly; the upload itself is already saved, so the dialog does not wait for them.
 */
function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

export function KnowledgeEntry({
  item,
  defaultFolderId = null,
}: {
  item: KnowledgeItem | null;
  defaultFolderId?: string | null;
}) {
  const { knowledge, files, mode, access, duplicates, trash, folders } = useServices();
  const folderList = useFolders();
  // The roster itself is refreshed by refresh(); only folder counts are refreshed here.
  const refreshFolders = useRefreshFolders(true);
  // Where the item is filed; a folder upload builds its folder tree inside this one.
  const [targetFolder, setTargetFolder] = useState<string | null>(
    item ? (item.folderId ?? null) : defaultFolderId,
  );
  const [picked, setPicked] = useState<FolderPick | null>(null);
  // Archives chosen for the batch: opened in the background, then added inside a folder of their own.
  const [archives, setArchives] = useState<ArchivePick[]>([]);
  const openingArchive = archives.some((archive) => archive.status === 'opening');
  const batch = picked !== null || archives.length > 0;
  const [folderRun, setFolderRun] = useState<{
    running: boolean;
    result?: FolderResult;
    error?: string;
  } | null>(null);
  const stopFolder = useRef(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const separateInput = useRef<HTMLInputElement>(null);
  const [warning, setWarning] = useState<{
    submission: Submission;
    matches: DuplicateMatch[];
  } | null>(null);
  const replaceIds = useRef<string[]>([]);
  // Only a backend with account administration offers groups.
  const accessGroups = useQuery({
    queryKey: ['access-groups', 'entry'],
    enabled: Boolean(access),
    queryFn: ({ signal }) => (access ? access.groups(signal) : Promise.resolve([])),
    staleTime: 60_000,
  });
  const refresh = useRefreshKnowledge();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [removeFileIds, setRemoveFileIds] = useState<string[]>([]);
  const [removeOriginal, setRemoveOriginal] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  type Tag = z.infer<typeof knowledgeTagSchema>;
  const [tags, setTags] = useState<Tag[]>(() => item?.entities ?? []);
  const [entityEditor, setEntityEditor] = useState<{ index: number | null; value: Tag } | null>(
    null,
  );
  const [entityError, setEntityError] = useState('');
  function entityField(
    field: 'name' | 'email' | 'phone' | 'aliases' | 'teams' | 'projects',
    value: string,
  ) {
    setEntityError('');
    setEntityEditor((previous) => {
      if (!previous) return previous;
      const tag = { ...previous.value };
      if (field === 'aliases' || field === 'teams' || field === 'projects')
        tag[field] = value.split(',');
      else if (field === 'name') tag.name = value;
      else if (value.trim()) tag[field] = value;
      else delete tag[field];
      return { ...previous, value: tag };
    });
  }
  function saveEntity() {
    if (!entityEditor) return;
    const value = { ...entityEditor.value };
    for (const field of ['aliases', 'teams', 'projects'] as const) {
      const names = value[field];
      if (names) value[field] = names.map((name) => name.trim()).filter(Boolean);
    }
    const parsed = knowledgeTagSchema.safeParse(value);
    if (!parsed.success) {
      setEntityError(
        'Enter a name, a valid email if supplied, and phone up to 40 characters. Lists support up to 20 entries of 120 characters.',
      );
      return;
    }
    if (
      tags.some(
        (tag, index) =>
          index !== entityEditor.index &&
          tag.kind === parsed.data.kind &&
          tag.name.toLowerCase() === parsed.data.name.toLowerCase(),
      )
    ) {
      setEntityError('This entity name is already added. Edit its existing details.');
      return;
    }
    setTags((previous) =>
      entityEditor.index === null
        ? [...previous, parsed.data]
        : previous.map((tag, index) => (index === entityEditor.index ? parsed.data : tag)),
    );
    form.clearErrors('root');
    setEntityEditor(null);
  }
  const lastSubmission = useRef<Submission | null>(null);
  // A new recording uploads in the background: the dialog closes at once and the upload shows under Work in progress.
  const background = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useForm<KnowledgeInput>({
    resolver: zodResolver(uploadFormSchema),
    defaultValues: {
      title: item?.title ?? '',
      description: item?.description ?? '',
      content:
        item?.attachments !== undefined || item?.fileName
          ? (item?.workspaceNotes ?? '')
          : (item?.content ?? ''),
      downloadAllowed: item?.downloadAllowed ?? false,
      ...(item?.accessGroup ? { accessGroup: item.accessGroup } : {}),
    },
  });
  const mutation = useMutation<KnowledgeItem, ServiceError, Submission>({
    mutationFn: async (submission) => {
      /** Saves the knowledge for one group. Groups are separate search indexes, so each chosen group gets its own copy. */
      const saveFor = (
        input: KnowledgeInput,
        key: string,
        existing: boolean,
      ): Promise<KnowledgeItem> => {
        if (item?.attachments !== undefined || item?.fileName || submission.files.length) {
          if (!files?.saveWorkspace)
            throw new RequestError('unavailable', 'Workspace file editing is not connected.');
          const metadata: KnowledgeMetadata = {
            title: input.title,
            description: input.description ?? '',
            entities: input.entities ?? [],
            downloadAllowed: input.downloadAllowed ?? false,
            ...(input.accessGroup ? { accessGroup: input.accessGroup } : {}),
            ...(input.folderId ? { folderId: input.folderId } : {}),
          };
          return files.saveWorkspace(
            {
              ...(item && existing ? { workspaceId: item.id } : {}),
              metadata,
              notes: input.content,
              files: submission.files,
              removeFileIds: existing ? submission.removeFileIds : [],
              removeOriginal: existing ? submission.removeOriginal : false,
            },
            key,
          );
        }
        return item && existing ? knowledge.update(item.id, input) : knowledge.create(input, key);
      };
      const saved = await saveFor(submission.input, submission.key, true);
      // Editing can also move the item to another folder.
      if (item && folders && targetFolder !== (item.folderId ?? null))
        await folders.move([item.id], targetFolder);
      for (const group of submission.extraGroups)
        await saveFor(
          { ...submission.input, accessGroup: group },
          submission.key + ':' + group,
          false,
        );
      return saved;
    },
    onSuccess: async (saved) => {
      if (background.current) {
        // The dialog is already closed: refresh the lists, but never move the person away from where they are now.
        void refresh('addition');
        void refreshFolders();
        return;
      }
      for (const id of replaceIds.current) {
        try {
          await trash?.move(id);
        } catch {
          /* the old copy stays and shows in Duplicates */
        }
      }
      replaceIds.current = [];
      const extra = lastSubmission.current?.extraGroups.length ?? 0;
      const progress =
        saved.status === 'completed'
          ? 'Text extraction completed.'
          : saved.status === 'failed'
            ? 'Text extraction failed.'
            : 'Ingestion is in progress.'; // Refresh first: the roster the person lands on must already contain the new or changed knowledge.
      try {
        await settleWithin(
          Promise.all([refresh(item ? { sourceIds: [item.id] } : 'addition'), refreshFolders()]),
          REFRESH_WAIT_MS,
        );
      } finally {
        navigate(targetFolder ? '/knowledge/folders/' + targetFolder : '/knowledge', {
          state: {
            notice:
              (item
                ? 'Changes saved. '
                : extra
                  ? 'Knowledge added to ' + (extra + 1) + ' groups. '
                  : 'Knowledge added. ') + progress,
          },
        });
      }
    },
    retry: false,
  });
  const checking = useRef(false);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const saving = mutation.isPending || checkingDuplicates || Boolean(folderRun?.running);
  const locked = saving || mutation.isSuccess;
  const [entryOpen, setEntryOpen] = useState(true);
  const closeEntry = () => {
    if (locked) return;
    setEntryOpen(false);
  };
  /**
   * New knowledge is compared with what is stored before it is saved: the same text, or nearly the same. A match asks the person
   * what to do; a check that fails never blocks saving. Only a lone note or a lone file is compared (a mix has no single text).
   */
  async function proceed(submission: Submission) {
    if (checking.current) return;
    lastSubmission.current = submission;
    replaceIds.current = [];
    if (!item && submission.files.some((file) => isMediaFile(file.name))) {
      uploadInBackground(submission);
      return;
    }
    if (item || !duplicates) {
      mutation.mutate(submission);
      return;
    }
    checking.current = true;
    setCheckingDuplicates(true);
    try {
      const { files: chosen, input } = submission;
      const found =
        chosen.length === 1 && !input.content.trim()
          ? await duplicates.checkFile(chosen[0]!)
          : chosen.length === 0 && input.content.trim()
            ? await duplicates.check(input.content)
            : null;
      if (found && found.matches.length > 0) {
        setWarning({ submission, matches: found.matches });
        return;
      }
    } catch {
      // The duplicate check is advisory.
    } finally {
      checking.current = false;
      setCheckingDuplicates(false);
    }
    mutation.mutate(submission);
  }
  /**
   * Starts the upload of a new recording and closes the dialog straight away. One row under Work in progress follows it
   * from the click to the end: the bytes, the server's save, then the transcription steps (the media status is fetched
   * as soon as the save answers, so the panel never empties in between). Recordings skip the text duplicate check (it
   * would send the whole file twice); the server refuses identical bytes itself. A failure stays listed for a minute.
   */
  function uploadInBackground(submission: Submission) {
    background.current = true;
    const recording = submission.files.find((file) => isMediaFile(file.name));
    const name = recording?.name ?? 'the recording';
    const row = recording ? holdUpload(recording) : null;
    setEntryOpen(false);
    navigate(targetFolder ? '/knowledge/folders/' + targetFolder : '/knowledge', {
      state: {
        notice: `Uploading ${name} in the background. Its progress shows under Work in progress; transcription starts when the upload finishes.`,
      },
    });
    mutation
      .mutateAsync(submission)
      .then(() => queryClient.refetchQueries({ queryKey: ['media-statuses'] }))
      .catch((error: unknown) => {
        const id = 'upload-failed-' + name;
        putActivity({
          id,
          kind: 'upload',
          label: 'Not uploaded: ' + name,
          detail: error instanceof Error ? error.message : 'The upload failed.',
          done: 0,
          total: 1,
          failed: 1,
          unit: 'items',
        });
        window.setTimeout(() => endActivity(id), 60_000);
      })
      .finally(() => {
        if (row) endActivity(row);
      });
  }
  function choose(action: 'both' | 'replace' | 'cancel') {
    const pending = warning;
    setWarning(null);
    if (!pending || action === 'cancel') return;
    replaceIds.current = action === 'replace' ? pending.matches.map((match) => match.id) : [];
    mutation.mutate(pending.submission);
  }
  function selectFiles(candidates: File[]) {
    if (locked) return;
    if (mode === 'backend' && selectedFiles.length + candidates.length > 1) {
      setFileError('The local demo supports one document per knowledge item.');
      return;
    }
    mutation.reset();
    setSelectedFiles((previous) => [...previous, ...candidates]);
    setFileError(
      [...selectedFiles, ...candidates].some((file) => !file.size)
        ? 'Empty files cannot be uploaded. Remove them from the list.'
        : null,
    );
    lastSubmission.current = null;
  }
  /** Adds a chosen folder: every supported file becomes its own item inside the same folder tree. */
  async function runFolder(pick: FolderPick) {
    if (!folders) return;
    stopFolder.current = false;
    setFolderRun({ running: true });
    try {
      const group = form.getValues('accessGroup') ?? groupIds[0];
      const result = await uploadFolder(pick, {
        knowledge,
        folders,
        parentId: targetFolder,
        stopped: () => stopFolder.current,
        metadata: {
          downloadAllowed: form.getValues('downloadAllowed') ?? false,
          ...(group ? { accessGroup: group } : {}),
        },
      });
      setFolderRun({ running: false, result });
      await settleWithin(Promise.all([refresh('addition'), refreshFolders()]), REFRESH_WAIT_MS);
      if (!result.failed.length) {
        const notice = `${result.added} file(s) added from ${pick.name}. Ingestion is in progress.`;
        navigate(result.folderId ? '/knowledge/folders/' + result.folderId : '/knowledge', {
          state: { notice },
        });
      }
    } catch (error) {
      setFolderRun({
        running: false,
        error: error instanceof Error ? error.message : 'The folder could not be added.',
      });
    }
  }
  /** Adds folders or separate files to the batch; choosing again adds more instead of replacing what was chosen. */
  function chooseFolder(chosen: PickedFile[]) {
    if (locked || !chosen.length) return;
    setSelectedFiles([]);
    setFileError(null);
    setFolderRun(null);
    // A chosen archive (not one inside a chosen folder) is opened and its files added inside a folder.
    const opened = chosen.filter(
      (entry) => !entry.path.includes('/') && archiveKind(entry.file.name),
    );
    const rest = chosen.filter((entry) => !opened.includes(entry));
    if (rest.length) setPicked((current) => folderPick(rest, current ?? undefined));
    const remote = knowledge.expandArchive
      ? (archive: File) => knowledge.expandArchive!(archive)
      : undefined;
    for (const { file } of opened) {
      const id = crypto.randomUUID();
      setArchives((current) => [
        ...current,
        {
          id,
          name: file.name,
          size: file.size,
          folder: 'archive',
          newName: archiveBase(file.name),
          files: [],
          status: 'opening',
        },
      ]);
      void expandArchive(file, remote).then(
        (files) =>
          setArchives((current) =>
            current.map((entry) =>
              entry.id === id ? { ...entry, files, status: 'ready' } : entry,
            ),
          ),
        (error: unknown) =>
          setArchives((current) =>
            current.map((entry) =>
              entry.id === id
                ? {
                    ...entry,
                    status: 'failed',
                    error:
                      error instanceof Error ? error.message : 'This archive could not be opened.',
                  }
                : entry,
            ),
          ),
      );
    }
  }
  /** Everything in the batch as one upload: chosen folders and files, then each opened archive inside its folder. */
  function batchPick(): FolderPick | null {
    const fromArchives = archives
      .filter((archive) => archive.status === 'ready')
      .flatMap((archive) =>
        archive.files.map((entry) => ({
          file: entry.file,
          path: archiveFolder(archive) + '/' + entry.path,
        })),
      );
    if (!fromArchives.length) return picked;
    return folderPick(fromArchives, picked ?? undefined);
  }
  const errors = form.formState.errors;
  // The group list loads after the form: until someone chooses, the first group (everyone) is what the form submits, as the plain list did.
  useEffect(() => {
    if (!item && groupIds.length === 0 && accessGroups.data?.[0])
      setGroupIds([accessGroups.data[0].id]);
    const first = accessGroups.data?.[0];
    if (first && (accessGroups.data?.length ?? 0) > 1 && !form.getValues('accessGroup'))
      form.setValue('accessGroup', first.id);
  }, [accessGroups.data, form, item, groupIds.length]);
  const fileTitle = (name: string) => name.replace(/\.[^.]+$/, '').slice(0, 120);
  /** The title is optional: when it is left empty the first file's name is used (or, for a note alone, its first line). */
  function fillTitle() {
    if (form.getValues('title').trim()) return;
    const note = form.getValues('content').trim().split(/\r?\n/)[0]?.slice(0, 120) ?? '';
    const fallback = selectedFiles[0]
      ? fileTitle(selectedFiles[0].name)
      : item?.fileName
        ? fileTitle(item.fileName)
        : note;
    if (fallback) form.setValue('title', fallback);
  }
  const entry = (
    <div className="entry-panel">
      {mode === 'backend' && !folders && (
        <p className="muted">
          Upload one TXT, PDF, DOCX, Markdown, JSON or CSV file up to 2 MB. After saving, process
          pending GBrain index jobs in Company knowledge.
        </p>
      )}
      <form
        className="login-form"
        noValidate
        onSubmit={(event) => {
          if (batch) {
            event.preventDefault();
            const all = batchPick();
            if (all && !folderRun?.running && !openingArchive) void runFolder(all);
            return undefined;
          }
          fillTitle();
          return form.handleSubmit((value) => {
            if (locked) return;
            const nonempty = tags.filter(
              (tag) =>
                tag.name.trim() ||
                tag.email?.trim() ||
                tag.phone?.trim() ||
                tag.aliases?.some((alias) => alias.trim()),
            );
            const parsedTags = z.array(knowledgeTagSchema).safeParse(
              nonempty.map((tag) => ({
                ...tag,
                ...(tag.aliases
                  ? { aliases: tag.aliases.map((alias) => alias.trim()).filter(Boolean) }
                  : {}),
              })),
            );
            if (!parsedTags.success) {
              form.setError('root', {
                message:
                  'Each filled entity needs a name (up to 120 characters), a valid email if provided, and a phone number up to 40 characters.',
              });
              return;
            }
            const entities = parsedTags.data;
            const input = {
              ...value,
              entities,
              ...(targetFolder && !item ? { folderId: targetFolder } : {}),
            };
            const previous = lastSubmission.current;
            if (selectedFiles.some((file) => !file.size)) {
              setFileError('Remove empty files before saving.');
              return;
            }
            if (
              !input.content.trim() &&
              !selectedFiles.length &&
              item?.attachments === undefined &&
              !item?.fileName
            ) {
              form.setError('content', { message: 'Enter knowledge or attach a file.' });
              return;
            }
            const key =
              previous &&
              previous.files.length === selectedFiles.length &&
              previous.files.every((file, index) => file === selectedFiles[index]) &&
              previous.removeOriginal === removeOriginal &&
              JSON.stringify(previous.removeFileIds) === JSON.stringify(removeFileIds) &&
              JSON.stringify(previous.input) === JSON.stringify(input)
                ? previous.key
                : crypto.randomUUID();
            const chosen = item ? [] : groupIds;
            if (!item && (accessGroups.data?.length ?? 0) > 1 && chosen.length === 0) {
              form.setError('root', { message: 'Choose at least one group that can read this.' });
              return;
            }
            const submission: Submission = {
              input: chosen.length ? { ...input, accessGroup: chosen[0]! } : input,
              files: [...selectedFiles],
              removeFileIds: [...removeFileIds],
              removeOriginal,
              key,
              extraGroups: chosen.slice(1),
            };
            void proceed(submission);
          })(event);
        }}
      >
        <div className="entry-form-body" data-dialog-scroll={!item || undefined}>
          <fieldset className="form-fields" disabled={locked}>
            <section className="knowledge-content-field" aria-label="Knowledge content">
              {' '}
              <div
                className={'upload-zone ' + (dragging ? 'upload-dragging' : '')}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!locked) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  if (locked) return;
                  const dropped = Array.from(event.dataTransfer.files);
                  // New knowledge: whatever is dropped (files, folders, archives) joins the batch. Editing: files are attachments.
                  if (!folders || item) {
                    selectFiles(dropped);
                    return;
                  }
                  void fromDrop(event.dataTransfer).then((found) =>
                    chooseFolder(found ?? dropped.map((file) => ({ file, path: file.name }))),
                  );
                }}
              >
                <Upload aria-hidden="true" />
                {folders && !item ? (
                  <div className="file-chooser">
                    <OverflowMenu
                      text="Upload knowledge"
                      label="Choose what to add"
                      items={[
                        {
                          label: 'Files',
                          icon: <DocumentArrowUp20Regular aria-hidden="true" />,
                          onSelect: () => separateInput.current?.click(),
                        },
                        {
                          label: 'Folders',
                          icon: <FolderArrowUp20Regular aria-hidden="true" />,
                          onSelect: () => folderInput.current?.click(),
                        },
                        {
                          label: 'From your apps',
                          icon: <CloudArrowDown20Regular aria-hidden="true" />,
                          onSelect: () => {
                            void navigate('/plugins');
                          },
                        },
                      ]}
                    />
                    <input
                      ref={folderInput}
                      className="sr-only"
                      tabIndex={-1}
                      type="file"
                      multiple
                      aria-label="Choose a folder to add"
                      {...{ webkitdirectory: '', directory: '' }}
                      onChange={(event) => {
                        const chosen = fromFolderInput(event.target.files);
                        event.target.value = '';
                        chooseFolder(chosen);
                      }}
                    />
                    <input
                      ref={separateInput}
                      className="sr-only"
                      tabIndex={-1}
                      type="file"
                      multiple
                      aria-label="Choose files to add"
                      onChange={(event) => {
                        const chosen = Array.from(event.target.files ?? []).map((file) => ({
                          file,
                          path: file.name,
                        }));
                        event.target.value = '';
                        chooseFolder(chosen);
                      }}
                    />
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => fileInput.current?.click()}
                  >
                    {item ? 'Choose files' : 'Upload knowledge'}
                  </Button>
                )}
                <label className="sr-only" htmlFor="knowledge-file">
                  Upload document
                </label>
                <input
                  ref={fileInput}
                  className="sr-only"
                  tabIndex={-1}
                  id="knowledge-file"
                  type="file"
                  multiple
                  aria-describedby="upload-help upload-error"
                  onChange={(event) => {
                    selectFiles(Array.from(event.target.files ?? []));
                    event.target.value = '';
                  }}
                />
                <p id="upload-help" className="source-meta">
                  {folders && !item
                    ? 'Drop files, folders or archives (ZIP, 7z, TAR). Each file becomes its own item, up to 2 GB each.'
                    : 'Drop files. Documents, scans, transcripts and recordings up to 2 GB.'}
                </p>
              </div>
              {batch && (
                <div className="folder-pick" role="group" aria-label="Chosen to add">
                  <span className="folder-pick-icon" aria-hidden="true">
                    <Folder20Regular />
                  </span>
                  <div className="folder-pick-body">
                    <strong>{batchSummary(picked, archives)}</strong>
                    <span className="muted">
                      Each file is added as its own item; folders keep their structure.
                    </span>
                    <ul className="batch-list" aria-label="Chosen to add">
                      {picked &&
                        batchEntries(picked).map((row) => (
                          <li key={row.key} className="batch-row">
                            {row.kind === 'folder' ? (
                              <Folder20Regular aria-hidden="true" />
                            ) : (
                              <Document20Regular aria-hidden="true" />
                            )}
                            <span className="batch-row-name" title={row.name}>
                              {row.name}
                            </span>
                            <span className="batch-row-meta muted">
                              {row.kind === 'folder'
                                ? row.files + (row.files === 1 ? ' file · ' : ' files · ')
                                : ''}
                              {fileSize(row.bytes)}
                            </span>
                            {!folderRun?.running && (
                              <Button
                                iconOnly
                                type="button"
                                variant="ghost"
                                title="Remove"
                                aria-label={'Remove ' + row.name}
                                onClick={() => {
                                  setPicked((current) =>
                                    current ? withoutEntry(current, row.key) : null,
                                  );
                                  setFolderRun(null);
                                }}
                              >
                                <Dismiss20Regular aria-hidden="true" />
                              </Button>
                            )}
                          </li>
                        ))}
                      <ArchiveRows
                        archives={archives}
                        disabled={Boolean(folderRun?.running)}
                        onChange={setArchives}
                      />
                    </ul>
                    {!folderRun?.running && (
                      <span className="folder-pick-more">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => separateInput.current?.click()}
                        >
                          <DocumentArrowUp20Regular aria-hidden="true" />
                          Add files
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => folderInput.current?.click()}
                        >
                          <FolderArrowUp20Regular aria-hidden="true" />
                          Add a folder
                        </Button>
                      </span>
                    )}
                    {picked && picked.skipped.length > 0 && (
                      <details>
                        <summary>{picked.skipped.length} file(s) will be skipped</summary>
                        <ul>
                          {picked.skipped.map((file) => (
                            <li key={file.path}>
                              <code>{file.path}</code>: {file.reason}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {folderRun?.result && (
                      <p
                        role="status"
                        className={
                          folderRun.result.failed.length ? 'field-error' : 'success-notice'
                        }
                      >
                        {folderRun.result.added} added
                        {folderRun.result.failed.length
                          ? ', ' + folderRun.result.failed.length + ' not added'
                          : ''}
                        .
                      </p>
                    )}
                    {folderRun?.result && folderRun.result.failed.length > 0 && (
                      <details open>
                        <summary>Not added</summary>
                        <ul>
                          {folderRun.result.failed.map((file) => (
                            <li key={file.path}>
                              <code>{file.path}</code>: {file.message}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {folderRun?.error && (
                      <p className="field-error" role="alert">
                        {folderRun.error}
                      </p>
                    )}
                  </div>
                  {folderRun?.running ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        stopFolder.current = true;
                      }}
                    >
                      Stop after this file
                    </Button>
                  ) : (
                    <Button
                      iconOnly
                      type="button"
                      variant="ghost"
                      title="Clear everything chosen"
                      aria-label="Clear everything chosen"
                      onClick={() => {
                        setPicked(null);
                        setArchives([]);
                        setFolderRun(null);
                      }}
                    >
                      <Dismiss20Regular aria-hidden="true" />
                    </Button>
                  )}
                </div>
              )}
              <ul className="selected-workspace-files">
                {selectedFiles.map((file, index) => (
                  <li key={index}>
                    <span>
                      {file.name} ·{' '}
                      {(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })}{' '}
                      KB
                    </span>
                    <Button
                      iconOnly
                      title={'Remove selected file ' + file.name}
                      type="button"
                      variant="ghost"
                      aria-label={'Remove selected file ' + file.name}
                      onClick={() => {
                        const remaining = selectedFiles.filter((_, position) => position !== index);
                        setSelectedFiles(remaining);
                        setFileError(
                          remaining.some((file) => !file.size)
                            ? 'Empty files cannot be uploaded. Remove them from the list.'
                            : null,
                        );
                      }}
                    >
                      <Dismiss20Regular aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
              <p id="upload-error" className="field-error" role="alert">
                {fileError}
              </p>
              {item && <p className="muted">File additions and removals apply when you save.</p>}
              {item?.attachments !== undefined && (
                <WorkspaceFiles
                  item={item}
                  showNotes={false}
                  removing={removeFileIds}
                  disabled={locked}
                  onToggleRemove={(id) => {
                    setRemoveFileIds((previous) =>
                      previous.includes(id)
                        ? previous.filter((value) => value !== id)
                        : [...previous, id],
                    );
                    mutation.reset();
                  }}
                />
              )}
              {item?.fileName && (
                <div className="workspace-file-row" data-removing={removeOriginal}>
                  <DocumentOpen
                    id={item.id}
                    name={item.fileName}
                    downloadAllowed={item.downloadAllowed ?? false}
                    actions={
                      <Button
                        iconOnly
                        className={removeOriginal ? undefined : 'destructive-action'}
                        title={
                          (removeOriginal ? 'Undo removal of ' : 'Remove file ') + item.fileName
                        }
                        variant="ghost"
                        disabled={locked}
                        onClick={() => {
                          setRemoveOriginal((value) => !value);
                          mutation.reset();
                        }}
                      >
                        {removeOriginal ? (
                          <ArrowUndo20Regular aria-hidden="true" />
                        ) : (
                          <Delete20Regular className="action-glyph" aria-hidden="true" />
                        )}
                      </Button>
                    }
                  />
                </div>
              )}
              {!batch && (
                <div className="form-field">
                  <label htmlFor="knowledge-content">Or write a note</label>
                  <textarea
                    {...form.register('content')}
                    id="knowledge-content"
                    rows={item ? 6 : 2}
                    placeholder="Write or paste knowledge here…"
                    aria-invalid={Boolean(errors.content)}
                    aria-describedby="content-error"
                  />
                  <p id="content-error" className="field-error">
                    {errors.content?.message}
                  </p>
                </div>
              )}
            </section>
            {folders && (
              <div className="form-field">
                <span className="field-label">{batch ? 'Add inside' : 'Save in folder'}</span>
                <FolderSelect
                  label={batch ? 'Add inside' : 'Save in folder'}
                  value={targetFolder}
                  onChange={setTargetFolder}
                  folders={folderList.data ?? []}
                  disabled={locked || Boolean(folderRun?.running)}
                />
                <small className="muted">
                  {batch
                    ? 'Separate files go here; folders and their subfolders are recreated here.'
                    : 'Folders group related knowledge and let people ask about one folder.'}
                </small>
              </div>
            )}
            {!batch && (
              <div className="form-field">
                <label htmlFor="knowledge-title">
                  Title <span className="muted">(optional)</span>
                </label>
                <input
                  {...form.register('title')}
                  id="knowledge-title"
                  maxLength={120}
                  placeholder={
                    selectedFiles[0]
                      ? fileTitle(selectedFiles[0].name)
                      : item?.fileName
                        ? fileTitle(item.fileName)
                        : 'Uses the file name if left empty'
                  }
                  aria-invalid={Boolean(errors.title)}
                  aria-describedby="title-error"
                />
                <p id="title-error" className="field-error">
                  {errors.title?.message}
                </p>
              </div>
            )}
            <details className="entry-more" open={item ? true : undefined}>
              <summary id="entry-more-heading">More options</summary>
              <div className="entry-more-body">
                <div className="form-field">
                  <label htmlFor="knowledge-description">Short description (optional)</label>
                  <textarea
                    {...form.register('description')}
                    id="knowledge-description"
                    rows={2}
                    maxLength={500}
                    aria-invalid={Boolean(errors.description)}
                    aria-describedby="description-error"
                  />
                  <p id="description-error" className="field-error">
                    {errors.description?.message}
                  </p>
                </div>
                {(accessGroups.data?.length ?? 0) > 1 &&
                  (item ? (
                    <div className="form-field">
                      <span className="field-label">Who can read this</span>
                      <Select
                        label="Access group"
                        value={form.watch('accessGroup') ?? accessGroups.data?.[0]?.id ?? ''}
                        onChange={(value) =>
                          form.setValue('accessGroup', value, { shouldDirty: true })
                        }
                        options={(accessGroups.data ?? []).map((group) => ({
                          value: group.id,
                          label: group.system ? group.name + ' (everyone)' : group.name + ' only',
                        }))}
                      />
                      <small className="muted">
                        Changing the group re-indexes this item for its new readers.
                      </small>
                    </div>
                  ) : (
                    <div className="form-field">
                      <span className="field-label">Who can read this</span>
                      <MultiSelect
                        label="Access groups"
                        values={groupIds}
                        onChange={(values) => setGroupIds(values)}
                        empty="Choose at least one group"
                        options={(accessGroups.data ?? []).map((group) => ({
                          value: group.id,
                          label: group.system ? group.name + ' (everyone)' : group.name,
                        }))}
                      />
                      <small className="muted">
                        {groupIds.length > 1
                          ? 'A separate copy is added to each of the ' +
                            groupIds.length +
                            ' groups, so each group can read it.'
                          : 'Choose one or more groups. Each group you choose can read this knowledge.'}
                      </small>
                    </div>
                  ))}
                <label className="setting-row">
                  <span>Allow users to download the original file</span>
                  <input type="checkbox" {...form.register('downloadAllowed')} />
                </label>
                <section className="entity-tag-fields" aria-labelledby="entity-heading">
                  <div className="page-actions">
                    <h2 id="entity-heading">Entities</h2>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={locked}
                      onClick={() => {
                        setEntityError('');
                        setEntityEditor({ index: null, value: { name: '', kind: 'person' } });
                      }}
                    >
                      Add entity
                    </Button>
                  </div>
                  <p className="muted">
                    Optional people, projects or teams associated with this source.
                  </p>
                  <div className="saved-entities">
                    {tags.map((tag, index) => (
                      <article className="saved-entity" key={tag.kind + ':' + tag.name}>
                        <div>
                          <strong>{tag.name}</strong>
                          <small>
                            {tagLabels[tag.kind]}
                            {tag.email ? ' · ' + tag.email : ''}
                            {tag.phone ? ' · ' + tag.phone : ''}
                          </small>
                        </div>
                        <Button
                          iconOnly
                          title={'Edit entity ' + tag.name}
                          type="button"
                          variant="ghost"
                          aria-label={'Edit entity ' + tag.name}
                          onClick={() => {
                            setEntityError('');
                            setEntityEditor({ index, value: { ...tag } });
                          }}
                        >
                          <Edit20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                        <Button
                          iconOnly
                          title={'Remove entity ' + tag.name}
                          type="button"
                          variant="ghost"
                          aria-label={'Remove entity ' + tag.name}
                          onClick={() =>
                            setTags((previous) => previous.filter((_, i) => i !== index))
                          }
                        >
                          <Delete20Regular className="action-glyph" aria-hidden="true" />
                        </Button>
                      </article>
                    ))}
                  </div>
                </section>
              </div>
            </details>
          </fieldset>
        </div>
        {errors.root && (
          <p className="field-error" role="alert">
            {errors.root.message}
          </p>
        )}
        <div className="form-actions">
          <Button variant="secondary" disabled={locked} onClick={closeEntry}>
            Cancel
          </Button>
          <Button
            type="submit"
            busy={saving}
            disabled={
              mutation.isSuccess ||
              Boolean(fileError) ||
              (batch && (openingArchive || addCount(picked, archives) === 0))
            }
          >
            {folderRun?.running
              ? 'Adding…'
              : openingArchive
                ? 'Opening archive…'
                : batch
                  ? 'Add ' +
                    addCount(picked, archives) +
                    (addCount(picked, archives) === 1 ? ' file' : ' files')
                  : mutation.isPending
                    ? 'Processing files and knowledge…'
                    : item
                      ? 'Save changes'
                      : 'Add knowledge'}
          </Button>
        </div>
      </form>
      <Dialog
        open={Boolean(entityEditor)}
        title={entityEditor?.index === null ? 'Add entity' : 'Edit entity'}
        description="Only a name is required."
        onClose={() => setEntityEditor(null)}
      >
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveEntity();
          }}
          noValidate
        >
          <Select
            label="Entity type"
            value={entityEditor?.value.kind ?? 'person'}
            options={[
              { value: 'person', label: 'Person' },
              { value: 'project', label: 'Project' },
              { value: 'team', label: 'Team' },
            ]}
            onChange={(kind) => {
              if (kind === 'person' || kind === 'project' || kind === 'team')
                setEntityEditor((previous) =>
                  previous ? { ...previous, value: { name: previous.value.name, kind } } : previous,
                );
            }}
          />
          <label className="form-field">
            Name
            <input
              value={entityEditor?.value.name ?? ''}
              maxLength={120}
              onChange={(event) => entityField('name', event.target.value)}
            />
          </label>
          {entityEditor?.value.kind === 'person' && (
            <>
              <label className="form-field">
                Email
                <input
                  type="email"
                  value={entityEditor.value.email ?? ''}
                  onChange={(event) => entityField('email', event.target.value)}
                />
              </label>
              <label className="form-field">
                Mobile / phone
                <input
                  type="tel"
                  maxLength={40}
                  value={entityEditor.value.phone ?? ''}
                  onChange={(event) => entityField('phone', event.target.value)}
                />
              </label>
              {(['teams', 'projects'] as const).map((field) => (
                <label className="form-field" key={field}>
                  {field === 'teams' ? 'Teams' : 'Projects'}
                  <input
                    value={entityEditor?.value[field]?.join(',') ?? ''}
                    placeholder="Separate with commas"
                    onChange={(event) => entityField(field, event.target.value)}
                  />
                </label>
              ))}
            </>
          )}
          <label className="form-field">
            Aliases / other names
            <input
              value={entityEditor?.value.aliases?.join(',') ?? ''}
              placeholder="Separate with commas"
              onChange={(event) => entityField('aliases', event.target.value)}
            />
          </label>
          {entityError && (
            <p className="field-error" role="alert">
              {entityError}
            </p>
          )}
          <div className="dialog-actions">
            <Button type="button" variant="secondary" onClick={() => setEntityEditor(null)}>
              Cancel
            </Button>
            <Button type="submit">Save entity</Button>
          </div>
        </form>
      </Dialog>
      {mutation.error && <ServiceFailure error={mutation.error} />}
      <Presence>
        {warning && (
          <Dialog
            key="duplicates"
            open
            title="Possible duplicate"
            onClose={() => choose('cancel')}
            description={
              warning.matches
                .map(
                  (match) =>
                    `"${match.title}" (${match.groupId}), ${match.similarity >= 1 ? 'the same text' : alikeLabel(match.similarity)}`,
                )
                .join('. ') + '.'
            }
          >
            <div className="page-actions">
              <Button variant="secondary" onClick={() => choose('cancel')}>
                Cancel
              </Button>
              <Button variant="secondary" onClick={() => choose('both')}>
                Keep both
              </Button>
              <Button onClick={() => choose('replace')}>Replace the old one</Button>
            </div>
          </Dialog>
        )}
      </Presence>
      {item && (
        <Link className="text-link" to="/knowledge">
          Back to knowledge
        </Link>
      )}
    </div>
  );
  return item ? (
    entry
  ) : (
    <Dialog
      open={entryOpen}
      title="Add company knowledge"
      className="knowledge-entry-dialog"
      // Back to the list once the close has finished, unless the person already went somewhere else meanwhile.
      onAfterClose={() => {
        if (!window.location.pathname.startsWith('/knowledge/new')) return;
        navigate(
          defaultFolderId
            ? '/knowledge/folders/' + encodeURIComponent(defaultFolderId)
            : '/knowledge',
          { replace: true },
        );
      }}
      busy={locked}
      focusHeading
      resizable
      onClose={closeEntry}
    >
      {entry}
    </Dialog>
  );
}
