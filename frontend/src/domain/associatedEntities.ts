import type { KnowledgeItem } from './knowledge';
import type { Entity } from './entities';
export function associatedEntities(tags: KnowledgeItem['entities']): Entity[] {
  const entries = new Map<string, Entity>();
  function add(kind: Entity['kind'], name: string) {
    const clean = name.trim();
    if (!clean) return;
    const key = kind + ':' + clean.toLowerCase();
    if (!entries.has(key)) entries.set(key, { id: 'tag:' + key, kind, name: clean });
  }
  for (const tag of tags ?? []) {
    add(tag.kind, tag.name);
    for (const team of tag.teams ?? []) add('team', team);
    for (const project of tag.projects ?? []) add('project', project);
  }
  return [...entries.values()];
}
