import { associatedEntities } from '../domain/associatedEntities';
import type { Entity } from '../domain/entities';
import type { KnowledgeItem } from '../domain/knowledge';
import { createEntityService } from '../services/entityService';

const demoEntityDictionary: Entity[] = [
  { id: 'avery-chen', name: 'Avery Chen', kind: 'person' },
  { id: 'jordan-patel', name: 'Jordan Patel', kind: 'person' },
  { id: 'morgan-lee', name: 'Morgan Lee', kind: 'person' },
  { id: 'phoenix', name: 'Project Phoenix', kind: 'project' },
  { id: 'platform', name: 'Platform team', kind: 'team' },
];
function mentions(document: KnowledgeItem, entity: Entity) {
  const name = entity.name?.trim().toLowerCase();
  return Boolean(
    name &&
    (associatedEntities(document.entities).some(
      (tag) => tag.kind === entity.kind && tag.name?.toLowerCase() === name,
    ) ||
      `${document.title} ${document.description ?? ''} ${document.content}`
        .toLowerCase()
        .includes(name)),
  );
}
export function createDemoEntityService(
  authorize: (signal?: AbortSignal) => Promise<unknown>,
  readDocuments: () => KnowledgeItem[],
  getSource: (id: string) => KnowledgeItem,
) {
  const visible = () =>
    readDocuments().filter((document) => !document.hidden && document.status === 'completed');
  const dictionary = (documents: KnowledgeItem[]) => {
    const entries = new Map(
      demoEntityDictionary.map((entity) => [
        entity.kind + ':' + entity.name?.toLowerCase(),
        entity,
      ]),
    );
    for (const document of documents)
      for (const tag of associatedEntities(document.entities)) {
        const key = tag.kind + ':' + (tag.name ?? '').toLowerCase();
        if (!entries.has(key))
          entries.set(key, { id: 'tag:' + key, name: tag.name, kind: tag.kind });
      }
    return [...entries.values()];
  };
  const withCount = (entity: Entity, documents: KnowledgeItem[]) => ({
    ...entity,
    sourceCount: documents.filter((document) => mentions(document, entity)).length,
  });
  return createEntityService({
    async forSource(id, signal) {
      await authorize(signal);
      const source = getSource(id);
      if (source.hidden || source.status !== 'completed') return [];
      const documents = visible();
      return dictionary(documents)
        .filter((entity) => mentions(source, entity))
        .map((entity) => withCount(entity, documents));
    },
    async choices(signal) {
      await authorize(signal);
      const documents = visible();
      return dictionary(documents)
        .filter((entity) => entity.name)
        .map((entity) => ({
          id: entity.id,
          name: entity.name ?? '',
          kind: entity.kind,
          items: documents.filter((document) => mentions(document, entity)).length,
          folders: 0,
        }));
    },
  });
}
