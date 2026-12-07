import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Dismiss20Regular as X } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { DocumentView } from './DocumentView';
type Tab = { window: Window; file: File; target: HTMLElement };
export function DocumentTab({
  tab,
  name,
  downloadAllowed,
  onClose,
}: {
  tab: Tab;
  name: string;
  downloadAllowed: boolean;
  onClose: () => void;
}) {
  const close = useRef(onClose);
  const cleanupTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    window.clearTimeout(cleanupTimer.current);
    const syncAppearance = () => {
      if (tab.window.closed) return;
      const root = tab.window.document.documentElement;
      for (const attr of [...root.attributes]) root.removeAttribute(attr.name);
      for (const attr of [...document.documentElement.attributes])
        root.setAttribute(attr.name, attr.value);
      tab.window.document.body.style.fontSize = getComputedStyle(document.body).fontSize;
    };
    syncAppearance();
    const observer = new MutationObserver(syncAppearance);
    observer.observe(document.documentElement, { attributes: true });
    const timer = window.setInterval(() => {
      if (tab.window.closed || !tab.target.isConnected) close.current();
    }, 500);
    const parentLeaving = () => {
      if (!tab.window.closed) tab.window.close();
    };
    window.addEventListener('pagehide', parentLeaving);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      window.removeEventListener('pagehide', parentLeaving);
      cleanupTimer.current = window.setTimeout(parentLeaving, 0);
    };
  }, [tab]);
  return createPortal(
    <div className="document-tab-viewer">
      <header className="document-tab-header">
        <div>
          <h1>{name}</h1>
          <p className="muted">Document reading view</p>
        </div>
        <Button
          iconOnly
          type="button"
          variant="ghost"
          aria-label="Close document tab"
          title="Close document tab"
          onClick={() => {
            tab.window.close();
            close.current();
          }}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className="document-viewer-content">
        <DocumentView file={tab.file} downloadAllowed={downloadAllowed} />
      </div>
    </div>,
    tab.target,
  );
}
