import type { Ref } from 'react';
import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';

export interface MagazineNavLink {
  href: string;
  label: string;
}

interface StickyNavProps {
  links?: MagazineNavLink[];
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the cover's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

/**
 * The Magazine section strip: jumps to the page's sections, then the entry action once the
 * cover's button has scrolled away, or why there is none.
 */
export function StickyNav({
  links = [],
  entryWizardUrl,
  canEnterOnline = true,
  entryClosed = false,
  showCta = true,
  navRef,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter the trial');
  const pending = usePendingEntryCopy();

  return (
    <nav
      ref={navRef}
      aria-label="Show sections"
      className={`mz-strip${canEnterOnline ? '' : ' mz-strip--status'}`}
    >
      <ul>
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
      {!canEnterOnline ? (
        <span className="mz-strip__status">{entryClosed ? 'Entries closed' : pending.nav}</span>
      ) : (
        showCta && (
          <a className="mz-strip__enter" href={entryWizardUrl}>
            {enterLabel}
          </a>
        )
      )}
    </nav>
  );
}
