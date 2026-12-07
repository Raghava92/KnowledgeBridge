import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownload20Regular, ArrowLeft20Regular } from '../../components/ui/appIcons';
import { Brand } from '../../components/ui/Brand';
import { LoadingState } from '../../components/ui/Feedback';
import { ThemeToggle } from '../../components/layout/ThemeToggle';
import { useTheme } from '../../app/ThemeProvider';
import { themeCatalog } from '../../domain/themes';
import { viewableDocuments } from '../../domain/projectLinks';
import './home.css';

type PdfState = 'loading' | 'ready' | 'missing';

/**
 * Shows a PDF served by the web app inside the page, framed from its own address so the browser's PDF viewer saves it
 * under its real file name. A missing file comes back as the app's index.html (the single-page fallback), so anything
 * that is not a PDF is treated as "not published yet". The web server allows framing /project/ files on its own pages only.
 */
function PdfFrame({ src, title }: { src: string; title: string }) {
  const [state, setState] = useState<PdfState>('loading');
  useEffect(() => {
    const abort = new AbortController();
    fetch(src, { method: 'HEAD', signal: abort.signal })
      .then((response) => {
        const type = response.headers.get('content-type') ?? '';
        setState(response.ok && type.includes('pdf') ? 'ready' : 'missing');
      })
      .catch(() => {
        if (!abort.signal.aborted) setState('missing');
      });
    return () => abort.abort();
  }, [src]);
  if (state === 'loading') return <LoadingState label="Opening PDF…" />;
  if (state === 'missing')
    return <p className="project-viewer-missing">This document is not published yet.</p>;
  return <iframe className="project-viewer-frame" title={title} src={`${src}#toolbar=1`} />;
}

/** Plays a video in the page; a missing file shows the same note as a missing PDF. */
function VideoFrame({ src, title }: { src: string; title: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="project-viewer-missing">This video is not published yet.</p>;
  return (
    <video
      className="project-viewer-frame"
      controls
      preload="metadata"
      src={src}
      aria-label={title}
      onError={() => setMissing(true)}
    />
  );
}

/**
 * The public viewer for the guides on the home page (/home/view/:id): they open here instead of downloading, with a
 * Download button beside the title.
 */
export function ProjectViewer() {
  const { id } = useParams();
  const { resolvedTheme } = useTheme();
  const link = viewableDocuments.find((item) => item.id === id);
  const fileName = link ? (link.url.split('/').pop() ?? '') : '';
  const pageTitle = `${link ? link.title : 'Document not found'} · KnowledgeBridge`;
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);
  return (
    <div
      className="home-page public-page project-viewer"
      data-public-mode={themeCatalog[resolvedTheme].mode}
    >
      <header className="home-header">
        <Link className="home-brand" to="/home" aria-label="KnowledgeBridge home">
          <Brand />
        </Link>
        <div className="home-header-actions">
          <ThemeToggle showError />
        </div>
      </header>
      <main className="project-viewer-main">
        <div className="project-viewer-bar">
          <Link className="button button-secondary" to="/home">
            <ArrowLeft20Regular aria-hidden="true" />
            Back
          </Link>
          <h1>{link ? link.title : 'Document not found'}</h1>
          {link && (
            <a className="button button-secondary" href={link.url} download={fileName}>
              <ArrowDownload20Regular aria-hidden="true" />
              Download
            </a>
          )}
        </div>
        {!link ? (
          <p className="project-viewer-missing">There is no project document with this name.</p>
        ) : link.url.endsWith('.mp4') ? (
          <VideoFrame src={link.url} title={link.title} />
        ) : (
          <PdfFrame src={link.url} title={link.title} />
        )}
      </main>
    </div>
  );
}
