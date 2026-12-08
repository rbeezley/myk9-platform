import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HelpGuideSlug } from '@/lib/help';

const GUIDE_FILES: Record<HelpGuideSlug, string> = {
  'secretary-guide': 'secretary-guide.md',
  'exhibitor-guide': 'exhibitor-guide.md',
  'club-admin-guide': 'club-admin-guide.md',
  'judge-steward-guide': 'judge-steward-quickstart.md',
};

/** The help site's heading slug (GitHub style): lower case, punctuation dropped, spaces to hyphens. */
const slugOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .replace(/ /g, '-');

/** Every heading slug in a role guide's markdown, read from docs/user-guides. Node-only. */
export function guideAnchors(guide: HelpGuideSlug): string[] {
  const markdown = readFileSync(
    resolve(import.meta.dirname, '../../../../../docs/user-guides', GUIDE_FILES[guide]),
    'utf8'
  );
  const anchors: string[] = [];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) inFence = !inFence;
    const heading = inFence ? null : /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (heading) anchors.push(slugOf(heading[1]));
  }
  return anchors;
}
