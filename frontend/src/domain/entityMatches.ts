import type { KnowledgeItem } from './knowledge';
export function entityMatches(items: KnowledgeItem[], query: string) {
  const literal = query.trim().toLowerCase();
  const phone = literal.replace(/\D/g, '');
  const phoneQuery = /^[+()\d\s.-]+$/.test(literal) && phone.length >= 6;
  const groups = new Map<
    string,
    { entity: NonNullable<KnowledgeItem['entities']>[number]; sourceIds: string[] }
  >();
  for (const item of items)
    for (const entity of item.entities ?? []) {
      const names = [
        entity.name,
        entity.email,
        ...(entity.aliases ?? []),
        ...(entity.teams ?? []),
        ...(entity.projects ?? []),
      ].filter((value): value is string => Boolean(value));
      const matched = phoneQuery
        ? Boolean(entity.phone?.replace(/\D/g, '').includes(phone))
        : names.some((name) => {
            const value = name.toLowerCase();
            return (
              literal.length >= 2 &&
              (value === literal ||
                (literal.includes('@')
                  ? value === literal
                  : value.includes(literal) || literal.includes(value)))
            );
          });
      if (!matched) continue;
      const key = JSON.stringify(entity);
      const previous = groups.get(key);
      if (previous) {
        if (!previous.sourceIds.includes(item.id)) previous.sourceIds.push(item.id);
      } else groups.set(key, { entity, sourceIds: [item.id] });
    }
  return [...groups.values()];
}

export function entityProfilesToText(result: {
  matchedEntities?:
    { entity: NonNullable<KnowledgeItem['entities']>[number]; sourceIds: string[] }[] | undefined;
}): string {
  return (
    result.matchedEntities
      ?.map(({ entity, sourceIds }) =>
        [
          entity.name + ' (' + entity.kind + ')',
          entity.email,
          entity.phone,
          entity.teams?.length ? 'Teams: ' + entity.teams.join(', ') : '',
          entity.projects?.length ? 'Projects: ' + entity.projects.join(', ') : '',
          entity.aliases?.length ? 'Aliases: ' + entity.aliases.join(', ') : '',
          'Evidence source IDs: ' + sourceIds.join(', '),
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n') ?? ''
  );
}
