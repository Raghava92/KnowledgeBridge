import type { KnowledgeItem } from './knowledge';
export function knowledgeSearchText(item: KnowledgeItem, includeEntities = true): string {
  return [
    item.title,
    item.fileName,
    ...(item.attachments ?? []).map((file) => file.name),
    item.owner,
    item.createdAt,
    new Date(item.createdAt).toLocaleDateString(),
    item.description,
    item.content,
    ...(includeEntities ? (item.entities ?? []) : []).flatMap((tag) => [
      tag.name,
      tag.email,
      tag.phone,
      tag.phone?.replace(/\D/g, ''),
      ...(tag.aliases ?? []),
      ...(tag.teams ?? []),
      ...(tag.projects ?? []),
    ]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
export function knowledgeExcerpt(item: KnowledgeItem, words: string[]): string {
  const lower = item.content.toLowerCase();
  const matches = [...words]
    .sort((a, b) => b.length - a.length)
    .map((word) => lower.indexOf(word))
    .filter((index) => index >= 0);
  const start = matches.length ? Math.max(0, matches[0]! - 100) : 0;
  const excerpt = item.content.slice(start, start + 500);
  return (start ? '…' : '') + excerpt + (start + 500 < item.content.length ? '…' : '');
}
