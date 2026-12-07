import { useEffect, useState } from 'react';
import { LoadingState } from '../../components/ui/Feedback';
import { markdownHtml, safeDocumentHtml, csvRows } from '../../services/richDocument';
export function DocumentView({ file, downloadAllowed }: { file: File; downloadAllowed: boolean }) {
  const [url, setUrl] = useState('');
  const [html, setHtml] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const extension = file.name.split('.').pop()?.toLowerCase();
  useEffect(() => {
    let live = true;
    const objectUrl = URL.createObjectURL(
      extension === 'pdf' ? new Blob([file], { type: 'application/pdf' }) : file,
    );
    setUrl(objectUrl);
    async function render() {
      try {
        if (extension === 'docx') {
          const mammoth = await import('mammoth');
          const result = await mammoth.convertToHtml(
            { arrayBuffer: await file.arrayBuffer() },
            {
              externalFileAccess: false,
              convertImage: mammoth.images.dataUri,
              idPrefix: 'kb-document-',
            },
          );
          if (live) setHtml(safeDocumentHtml(result.value));
        } else if (
          [
            'md',
            'txt',
            'csv',
            'vtt',
            'srt',
            'log',
            'json',
            'yaml',
            'yml',
            'xml',
            'html',
            'htm',
          ].includes(extension ?? '')
        ) {
          const content = await file.text();
          if (live) {
            setText(content);
            if (extension === 'md') setHtml(markdownHtml(content));
          }
        }
      } catch {
        if (live) setError('Could not render this file. Replace it with a valid document.');
      }
    }
    void render();
    return () => {
      live = false;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file, extension]);
  if (error) return <p role="alert">{error}</p>;
  if (extension === 'pdf')
    return url ? (
      <iframe
        className="original-pdf"
        title={file.name}
        src={url + (downloadAllowed ? '#toolbar=1' : '#toolbar=0')}
      />
    ) : (
      <LoadingState label="Opening PDF…" />
    );
  if (extension === 'docx' || extension === 'md')
    return html ? (
      <article className="rich-document" dangerouslySetInnerHTML={{ __html: html }} />
    ) : (
      <LoadingState label="Rendering document…" />
    );
  if (extension === 'csv') {
    const rows = csvRows(text);
    return (
      <div className="rich-document table-scroll">
        <table>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, column) =>
                  index === 0 ? <th key={column}>{cell}</th> : <td key={column}>{cell}</td>,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (file.type.startsWith('image/'))
    return (
      <div className="rich-document">
        <img src={url} alt={file.name} />
      </div>
    );
  if (file.type.startsWith('audio/')) return <audio controls src={url} aria-label={file.name} />;
  if (file.type.startsWith('video/')) return <video controls src={url} aria-label={file.name} />;
  if (
    !['txt', 'vtt', 'srt', 'log', 'json', 'yaml', 'yml', 'xml', 'html', 'htm'].includes(
      extension ?? '',
    )
  )
    return <p className="muted">No preview for this file type. Download it to view.</p>;
  return (
    <article className="rich-document document-plain">
      <pre>{text}</pre>
    </article>
  );
}
