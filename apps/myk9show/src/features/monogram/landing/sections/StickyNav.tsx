import type { Ref } from 'react';
import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { MonogramMark } from '../../components/MonogramMark';

export interface MonogramNavLink {
  href: string;
  label: string;
}

interface StickyNavProps {
  clubName: string;
  monogramLetters: string;
  logoUrl?: string | null | undefined;
  links?: MonogramNavLink[];
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the hero's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

/**
 * The masthead strip: emblem and club name, jumps to the page's sections, then the entry action
 * once the hero's button has scrolled away, or why there is none.
 */
export function StickyNav({
  clubName,
  monogramLetters,
  logoUrl,
  links = [],
  entryWizardUrl,
  canEnterOnline = true,
  entryClosed = false,
  showCta = true,
  navRef,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();
  const actionState = !canEnterOnline ? 'status' : showCta ? 'shown' : 'waiting';

  return (
    <nav ref={navRef} aria-label="Show navigation" className="mg-nav">
      <div className="mg-nav__brand">
        <MonogramMark letters={monogramLetters} clubName={clubName} logoUrl={logoUrl} size={40} />
        <span>{clubName}</span>
      </div>
      <ul className="mg-nav__links">
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
      <div className={`mg-nav__action mg-nav__action--${actionState}`}>
        {!canEnterOnline ? (
          <span>{entryClosed ? 'Entries closed' : pending.nav}</span>
        ) : (
          showCta && (
            <a className="mg-nav__cta" href={entryWizardUrl}>
              {enterLabel}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
