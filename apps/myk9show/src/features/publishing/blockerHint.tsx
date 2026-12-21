import { FIX_LINK_CLASS } from './FixItRow';
import type { ClubAdminEmail } from './clubAdminContacts';

/**
 * The muted lines under a publish blocker: who it waits on (with "Email them the link" when the
 * club admins are named), then the blocker's aside (`publishBlockerAside`). Null when there is
 * neither, so the row draws no empty line.
 */
export function blockerHint(
  waiting: string | null,
  named: ClubAdminEmail | undefined,
  aside: string | null
) {
  if (!waiting && !aside) return null;
  return (
    <>
      {waiting}
      {named && waiting ? (
        <a href={named.mailto} className={`${FIX_LINK_CLASS} ml-2`}>
          Email them the link
        </a>
      ) : null}
      {aside ? <span className="block">{aside}</span> : null}
    </>
  );
}
