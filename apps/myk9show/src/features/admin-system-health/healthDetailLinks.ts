/**
 * MYK9-2558: some checks name the records that are wrong. The runner puts them
 * in the detail text (`uuid "name"` for a stray show, `(e.g. uuid, uuid)` for
 * drifted people), so the row turns them into links to the page that already
 * shows that record. A detail that does not parse yields no links and the row
 * shows the raw text as before.
 */

export interface DetailLink {
  label: string;
  href: string;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

function strayShowLinks(detail: string): DetailLink[] {
  const pairs = detail.matchAll(new RegExp(`(${UUID}) "([^"]*)"`, 'gi'));
  return [...pairs].map(([, id, name]) => ({
    label: name?.trim() || 'Untitled show',
    href: `/shows/${id}`,
  }));
}

function driftedPersonLinks(detail: string): DetailLink[] {
  const sample = /\(e\.g\. ([^)]*)\)/.exec(detail)?.[1];
  if (!sample) return [];
  const ids = sample.match(new RegExp(UUID, 'gi')) ?? [];
  return ids.map((id, index) => ({ label: `Person ${index + 1}`, href: `/people/${id}` }));
}

export function getDetailLinks(checkKey: string, detail: string): DetailLink[] {
  if (checkKey === 'stray_published_shows') return strayShowLinks(detail);
  if (checkKey === 'sign_in_email_drift') return driftedPersonLinks(detail);
  return [];
}
