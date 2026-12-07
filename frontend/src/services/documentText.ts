import { ServiceError } from './errors';

// Demo extraction only. A live adapter sends the original File to Spring.
export async function extractDocumentText(file: File): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  try {
    if (extension === 'pdf') {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const task = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        isEvalSupported: false,
      });
      try {
        const document = await task.promise;
        const pages: string[] = [];
        for (let number = 1; number <= document.numPages; number += 1) {
          const page = await document.getPage(number);
          const text = await page.getTextContent();
          pages.push(
            text.items
              .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
              .join(''),
          );
          page.cleanup();
        }
        const content = pages.join('\n\n').trim();
        if (!content)
          throw new ServiceError(
            'validation',
            'This PDF has no readable text. Scanned PDFs need backend OCR.',
          );
        return content;
      } finally {
        await task.destroy();
      }
    }
    if (extension === 'docx') {
      const mammoth = await import('mammoth');
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return result.value;
    }
    return await file.text();
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(
      'validation',
      'Could not read this document. Check that it is valid, readable and not password protected.',
    );
  }
}
