import type { SecretaryCockpitAttention } from '@/features/show-map/cockpit/secretaryCockpitTypes';

/** The show tabs by the path segment they live at, named as the secretary reads them. */
const TAB_NAMES: Readonly<Record<string, string>> = {
  attention: 'Needs Attention',
  entries: 'Entry Forms',
  results: 'Finish',
  reports: 'Reports',
  about: 'Details',
};

/**
 * MYK9-3254: the page a Needs Attention row opens, for its Open link ("Open Finish"). A row names
 * its own destination when the label alone does not say it; otherwise the page comes from the
 * link, and a class command runs on Show Desk. Null when the row opens nothing.
 */
export function attentionDestinationName(item: SecretaryCockpitAttention): string | null {
  if (item.destinationName) return item.destinationName;
  const destination = item.destination;
  if (!destination) return null;
  if (destination.kind === 'command') return 'Show Desk';
  const segments = new URL(destination.href, 'https://show.invalid').pathname
    .split('/')
    .filter(Boolean);
  // /shows/<id>/<tab>: the segment after the id names the tab; the bare show address is Show Desk.
  return segments[0] === 'shows' ? (TAB_NAMES[segments[2] ?? ''] ?? 'Show Desk') : null;
}
