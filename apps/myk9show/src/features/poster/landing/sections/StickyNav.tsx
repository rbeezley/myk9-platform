import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import type { Ref } from 'react';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';

export interface PosterNavLink {
  href: string;
  label: string;
}

interface StickyNavProps {
  links?: PosterNavLink[];
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the hero's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

/**
 * The Poster navy strip: jumps to the page's sections, then the entry action once the hero's
 * button has scrolled away, or why there is none.
 */
export function StickyNav({
  links = [],
  entryWizardUrl,
  canEnterOnline = true,
  entryClosed = false,
  showCta = true,
  navRef,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();

  return (
    <nav
      ref={navRef}
      aria-label="Show navigation"
      className={`po-sticky-nav${canEnterOnline ? '' : ' po-sticky-nav--status'}`}
    >
      <ul>
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
      {!canEnterOnline ? (
        <span className="po-sticky-nav__status">
          {entryClosed ? 'Entries closed' : pending.nav}
        </span>
      ) : (
        showCta && (
          <a className="po-sticky-nav__enter" href={entryWizardUrl}>
            {enterLabel}
          </a>
        )
      )}
    </nav>
  );
}
