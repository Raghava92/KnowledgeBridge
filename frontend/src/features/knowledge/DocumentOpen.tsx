import { useEffect, useRef, useState } from 'react';
import { saveBlob } from '../../components/ui/download';
import type { ReactNode } from 'react';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { Dialog } from '../../components/primitives';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import {
  ArrowExpand20Regular as Maximize2,
  Eye20Regular,
  ArrowDownload20Regular,
} from '../../components/ui/appIcons';
import { DocumentView } from './DocumentView';
import { DocumentTab } from './DocumentTab';
export function DocumentOpen({
  id,
  name,
  downloadAllowed = false,
  attachmentId,
  actions,
  metadata,
}: {
  id: string;
  name: string;
  downloadAllowed?: boolean;
  attachmentId?: string;
  actions?: ReactNode;
  metadata?: ReactNode;
}) {
  const { files } = useServices();
  const { user } = useSession();
  const allowed = user?.role === 'ADMIN' || downloadAllowed;
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<{ window: Window; file: File; target: HTMLElement } | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function close() {
    request.current?.abort();
    setOpen(false);
    setFile(null);
    setBusy(false);
  }
  function openTab() {
    if (!file) return;
    setError('');
    if (tab && !tab.window.closed) {
      tab.window.focus();
      return;
    }
    const child = window.open('', '_blank');
    if (!child) {
      setError('Your browser blocked the document tab. Allow popups and try again.');
      return;
    }
    try {
      child.opener = null;
      const doc = child.document;
      doc.title = name;
      doc.head.replaceChildren();
      doc.body.replaceChildren();
      for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
        const cloned = style.cloneNode(true);
        if (cloned instanceof HTMLLinkElement && style instanceof HTMLLinkElement)
          cloned.href = style.href;
        doc.head.appendChild(cloned);
      }
      const viewport = doc.createElement('meta');
      viewport.name = 'viewport';
      viewport.content = 'width=device-width, initial-scale=1';
      doc.head.appendChild(viewport);
      doc.body.className = 'document-tab';
      const target = doc.createElement('main');
      target.className = 'document-tab-root';
      doc.body.appendChild(target);
      setTab({ window: child, file, target });
    } catch {
      child.close();
      setError('Could not create the document tab. Use the in-app viewer.');
    }
  }
  async function read(purpose: 'open' | 'download') {
    if (!files) {
      setError(
        'Original-file access is not connected. Ask your administrator to connect the file service.',
      );
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    if (purpose === 'open') setOpen(true);
    try {
      const original = await files.read(id, purpose, controller.signal, attachmentId);
      if (controller.signal.aborted) return;
      if (purpose === 'open') {
        const view =
          original.name.toLowerCase().endsWith('.docx') && files.render
            ? await files.render(id, controller.signal, attachmentId)
            : original;
        if (!controller.signal.aborted) setFile(view);
      } else {
        saveBlob(original, original.name);
      }
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'Could not open this file.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="document-file">
      <span className="document-file-name">{name}</span>
      <div className="document-file-actions">
        <Button
          iconOnly
          type="button"
          variant="ghost"
          title="Open file"
          aria-label={'Open ' + name}
          disabled={busy}
          onClick={() => {
            void read('open');
          }}
        >
          <Eye20Regular aria-hidden="true" />
        </Button>
        <Button
          iconOnly
          type="button"
          variant="ghost"
          aria-label={'Download ' + name}
          disabled={busy || !allowed}
          title={allowed ? 'Download original file' : 'Downloads disabled by administrator'}
          onClick={() => {
            void read('download');
          }}
        >
          <ArrowDownload20Regular aria-hidden="true" />
        </Button>
        {actions}
      </div>
      {metadata}
      {!allowed && <small className="muted">Downloads disabled by administrator</small>}
      {error && !open && <p role="alert">{error}</p>}
      <Dialog
        open={open}
        className="document-viewer"
        title={name}
        actions={
          <Button
            iconOnly
            type="button"
            variant="ghost"
            aria-label="Open document in new tab"
            title="Open document in new tab"
            disabled={!file || busy}
            onClick={openTab}
          >
            <Maximize2 aria-hidden="true" />
          </Button>
        }
        description={
          file?.name.toLowerCase().endsWith('.docx') ? 'Document reading view' : 'Original document'
        }
        onClose={close}
      >
        <div className="document-viewer-content">
          {error ? (
            <p role="alert">{error}</p>
          ) : file ? (
            <DocumentView file={file} downloadAllowed={allowed} />
          ) : (
            <LoadingState label="Opening document…" />
          )}
        </div>
      </Dialog>
      {tab && (
        <DocumentTab tab={tab} name={name} downloadAllowed={allowed} onClose={() => setTab(null)} />
      )}
    </div>
  );
}
