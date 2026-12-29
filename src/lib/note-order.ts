export function reorderNotes<T extends { id: string }>(rows: T[], id: string, target: string, after: boolean) {
  const source = rows.find(row => row.id === id);
  if (!source || id === target) return null;
  const next = rows.filter(row => row !== source);
  const index = next.findIndex(row => row.id === target);
  if (index < 0) return null;
  next.splice(index + Number(after), 0, source);
  return next;
}
