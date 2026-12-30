import { useState } from 'react';

/**
 * MYK9-3740: the refund policy, venue and premium template each save with their own button, so the
 * panel has to know when one holds unsaved typing: it asks before closing, and holds Save Changes,
 * which would close the panel and drop the typing.
 */
export function useClubSectionDrafts() {
  const [policy, setPolicy] = useState(false);
  const [venue, setVenue] = useState(false);
  const [template, setTemplate] = useState(false);

  const reasons = [
    policy && 'Unsaved refund policy: press Save policy on Basic Info first.',
    venue && 'Unsaved venue: press Save venue or Cancel on the Premium tab first.',
    template && 'Unsaved premium template: press Save or Cancel on the Premium tab first.',
  ].filter(Boolean);

  return {
    policy,
    venue,
    any: reasons.length > 0,
    saveBlockedReason: reasons.length > 0 ? reasons.join(' ') : undefined,
    setPolicy,
    setVenue,
    setTemplate,
  };
}

export type ClubSectionDrafts = ReturnType<typeof useClubSectionDrafts>;
