export type PendingChecklistIds = Map<string, string>;

export function checklistDraftKey(index: number, text: string): string {
  return `${index}\0${text}`;
}

export function prepareChecklistSubmission(
  pending: ReadonlyMap<string, string>,
  lines: readonly string[],
  newId: () => string = () => crypto.randomUUID(),
): { payload: { id: string; text: string }[]; nextPending: PendingChecklistIds } {
  const nextPending: PendingChecklistIds = new Map();
  const payload = lines.map((text, index) => {
    const key = checklistDraftKey(index, text);
    const id = pending.get(key) ?? newId();
    nextPending.set(key, id);
    return { id, text };
  });
  return { payload, nextPending };
}
