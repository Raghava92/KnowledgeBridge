/** From one named group to the nearest populated group, keeping the row where possible. */
export function adjacentColumn<T>(
  columns: ReadonlyArray<readonly T[]>,
  current: T | undefined,
  direction: -1 | 1,
): T | undefined {
  if (current === undefined) return undefined;
  const column = columns.findIndex((items) => items.includes(current));
  if (column === -1) return undefined;
  const row = columns[column]!.indexOf(current);
  for (let index = column + direction; index >= 0 && index < columns.length; index += direction) {
    const options = columns[index]!;
    if (options.length) return options[Math.min(row, options.length - 1)];
  }
  return undefined;
}
