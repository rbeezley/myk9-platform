import type { Ref } from 'react';
import { notifications } from '@/lib/notifications';
import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { heritageOrnaments } from '../../tokens';

export interface HeritageNavLink {
  href: string;
  label: string;
}

interface StickyNavProps {
  links?: HeritageNavLink[];
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the hero's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

/**
 * The strip under the app header: jumps to the page's sections, then the entry action once the
 * hero's button has scrolled away, or why there is none.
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

  const handleShare = () => {
    navigator.clipboard
      ?.writeText(window.location.href)
      .then(() =>
        notifications.success(`Link copied to clipboard ${heritageOrnaments.diamond}`, {
          duration: 1800,
        })
      )
      .catch(() => {});
  };

  return (
    <nav
      ref={navRef}
      aria-label="Show sections"
      className={`hl-nav ${canEnterOnline ? '' : 'hl-nav--status'}`}
    >
      <ul className="hl-nav__links">
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
      <div className="hl-nav__action">
        <button type="button" onClick={handleShare} className="hl-nav__share">
          Share
        </button>
        {!canEnterOnline ? (
          <span>{entryClosed ? 'Entries closed' : pending.nav}</span>
        ) : (
          showCta && (
            <a
              href={entryWizardUrl}
              className="inline-flex min-h-[44px] items-center border px-4"
              style={{ borderColor: 'var(--hl-claret)', color: 'var(--hl-claret)' }}
            >
              {enterLabel}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
