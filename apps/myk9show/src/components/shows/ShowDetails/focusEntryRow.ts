/**
 * Brings one run's row into view once the tab holding it has drawn it. The list may still be
 * loading, so it looks again for a few seconds, and does nothing if the row never appears.
 */
export function focusEntryRow(entryId: string, tries = 180): void {
  const row = document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(entryId)}"]`);
  if (!row) {
    if (tries > 0) requestAnimationFrame(() => focusEntryRow(entryId, tries - 1));
    return;
  }
  row.scrollIntoView({ block: 'center' });
  const target = row.querySelector<HTMLElement>('a, button') ?? row;
  target.focus({ preventScroll: true });
}
