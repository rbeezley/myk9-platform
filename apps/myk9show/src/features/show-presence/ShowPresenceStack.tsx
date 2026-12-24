/**
 * ShowPresenceStack — the avatar cluster wired to the shared presence roster.
 *
 * Drop it anywhere inside a ShowPresenceProvider; it reads the privacy-filtered
 * roster from context and renders nothing when no one (visible) is here.
 */

import { PresenceStack } from './PresenceStack';
import { useShowPresenceRoster } from './showPresenceContext';

export function ShowPresenceStack({
  excludeViewer = false,
  ...props
}: {
  max?: number;
  className?: string;
  /** Show only other people: your own badge says nothing you do not know (MYK9-3428). */
  excludeViewer?: boolean;
}) {
  const { present: roster, viewerId } = useShowPresenceRoster();
  const present = excludeViewer ? roster.filter(p => p.userId !== viewerId) : roster;
  // Spread only the props actually passed (exactOptionalPropertyTypes — never
  // forward an explicit `undefined` to PresenceStack's optional props).
  return <PresenceStack present={present} {...props} />;
}
