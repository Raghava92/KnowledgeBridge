import { describe, expect, it, vi } from 'vitest';
import { createDemoServices } from '../src/mocks/services';
import { markdownHtml, safeDocumentHtml, csvRows } from '../src/services/richDocument';
function readableFile(parts: BlobPart[], name: string, options?: FilePropertyBag) {
  const file = new File(parts, name, options);
  if (typeof file.text !== 'function')
    Object.defineProperty(file, 'text', {
      value: () =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsText(file);
        }),
    });
  return file;
}
const admin = { email: 'admin@knowledgebridge.example', password: 'knowledgebridge' };
const user = { email: 'user@knowledgebridge.example', password: 'knowledgebridge' };
describe('Original documents and permissions', () => {
  it('retains original bytes, denies USER downloads, and replaces a stable source id', async () => {
    const services = createDemoServices();
    if (!services.files) throw new Error('File service required');
    await services.session.signIn(admin);
    const file = new File(
      ['# Handbook\n\n| Step | Owner |\n| --- | --- |\n| Review | Avery |'],
      'handbook.md',
      { type: 'text/markdown' },
    );
    const source = await services.knowledge.upload(file, 'upload-original', {
      title: 'Handbook',
      downloadAllowed: false,
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 4000);
    try {
      await services.session.signOut();
      await services.session.signIn(user);
      expect(await services.files.read(source.id, 'open')).toBe(file);
      await expect(services.files.read(source.id, 'download')).rejects.toMatchObject({
        code: 'forbidden',
      });
      await services.session.signOut();
      await services.session.signIn(admin);
      const replacement = readableFile(['Updated handbook'], 'handbook-v2.txt', {
        type: 'text/plain',
      });
      const updated = await services.files.replace(source.id, replacement, 'replace-original', {
        title: 'Handbook',
        downloadAllowed: true,
      });
      expect(updated.id).toBe(source.id);
      expect(updated.fileName).toBe('handbook-v2.txt');
      expect(updated.downloadAllowed).toBe(true);
      expect(await services.files.read(source.id, 'download')).toBe(replacement);
      await services.knowledge.delete(source.id);
      await expect(services.files.read(source.id, 'open')).rejects.toMatchObject({
        code: 'not-found',
      });
    } finally {
      clock.mockRestore();
    }
  }, 15000);
  it('renders tables/links without executing embedded document markup', () => {
    const html = markdownHtml(
      '# Handbook\n\n| Step | Owner |\n| --- | --- |\n| Review | [Avery](https://example.com) |',
    );
    expect(html).toContain('<table>');
    expect(html).toContain('href="https://example.com"');
    const unsafe = safeDocumentHtml(
      '<script>alert(1)</script><a href="javascript:alert(1)">bad</a><img src="data:image/svg+xml;base64,AAAA" onerror="alert(1)"><table><tr><td colspan="2">safe</td></tr></table>',
    );
    expect(unsafe).not.toContain('<script');
    expect(unsafe).not.toContain('javascript:');
    expect(unsafe).not.toContain('onerror');
    expect(unsafe).not.toContain('svg+xml');
    expect(unsafe).toContain('colspan="2"');
    const external = new DOMParser().parseFromString(
      safeDocumentHtml(
        '<a href="https://example.com">Source</a><img src="https://example.com/image.png">',
      ),
      'text/html',
    );
    expect(external.querySelector('a')?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(external.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(external.querySelector('img')?.getAttribute('decoding')).toBe('async');
    expect(csvRows('Name,Details\r\nAvery,"One, two"\r\nJordan,"Two\nlines"')).toEqual([
      ['Name', 'Details'],
      ['Avery', 'One, two'],
      ['Jordan', 'Two\nlines'],
    ]);
  });
});
