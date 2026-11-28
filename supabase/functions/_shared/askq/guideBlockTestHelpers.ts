import { ASKQ_GUIDES } from './documentAssets.ts';
import { getGuideBlocks } from './guideBlocks.ts';

/** The id of the one block of a guide whose printed text contains `needle`; throws if not one. */
export function blockIdFor(guideId: string, needle: string): string {
  const guide = ASKQ_GUIDES.find(g => g.id === guideId);
  if (!guide) throw new Error(`no guide ${guideId}`);
  const hits = getGuideBlocks(guide).filter(block => block.display.includes(needle));
  if (hits.length !== 1) throw new Error(`${hits.length} blocks in ${guideId} contain: ${needle}`);
  return hits[0].id;
}

/** A model reply in the support format: the marker, then one pick line per block id. */
export function pickReply(...ids: string[]): string {
  return ['SUPPORT_ANSWER', ...ids.map(id => `SUPPORT_BLOCK [${id}]`)].join('\n');
}
