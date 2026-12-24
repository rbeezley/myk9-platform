import type { Ref } from 'react';
import { notifications } from '@/lib/notifications';
import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';

export interface GazetteNavLink {
  href: string;
  label: string;
}

interface StickyNavProps {
  links?: GazetteNavLink[];
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the front page's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

/**
 * The strip under the app header: jumps to the page's sections, then the entry action once the
 * front page's button has scrolled away, or why there is none.
 */
export function StickyNav({
  links = [],
  entryWizardUrl,
  canEnterOnline = true,
  entryClosed = false,
  showCta = true,
  navRef,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter This Show');
  const pending = usePendingEntryCopy();

  const handleShare = () => {
    navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => notifications.success('Link copied', { duration: 1800 }))
      .catch(() => {});
  };

  return (
    <nav
      ref={navRef}
      aria-label="Show sections"
      className={`gz-nav ${canEnterOnline ? '' : 'gz-nav--status'}`}
    >
      <ul className="gz-nav__links">
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
      <div className="gz-nav__action">
        <button type="button" onClick={handleShare} className="gz-nav__share">
          Share
        </button>
        {!canEnterOnline ? (
          <span>{entryClosed ? 'Entries closed' : pending.nav}</span>
        ) : (
          showCta && (
            <a href={entryWizardUrl} className="gz-nav__enter">
              {enterLabel}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
