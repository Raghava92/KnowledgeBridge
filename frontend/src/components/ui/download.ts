/**
 * Gives the person a file to keep: the one place the app turns a Blob into a download. The temporary object address is
 * released a moment later, once the browser has started the download.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves plain text (or another text format) as a file. */
export function saveText(filename: string, text: string, type = 'text/plain;charset=utf-8'): void {
  saveBlob(new Blob([text], { type }), filename);
}
