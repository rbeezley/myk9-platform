import type { Ref } from 'react';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { BANNER_BODY_FAMILY, BANNER_DISPLAY_FAMILY } from '../../fonts';
import { bannerColors } from '../../tokens';
import { formatEntryCount } from '@/features/_shared/landing/entryCount';

interface StickyNavProps {
  entryWizardUrl: string;
  entryCount: number | null;
  entryLimit: number | null;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
  /** False while the masthead's Enter button is on screen: the page offers one at a time. */
  showCta?: boolean;
  navRef?: Ref<HTMLElement>;
}

const SECTIONS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'particulars', label: 'Details' },
  { id: 'judges', label: 'Judges' },
  { id: 'plan', label: 'Plan' },
  { id: 'onday', label: 'On the day' },
] as const;

/**
 * The sub-bar, a thin sticky strip under the masthead: section anchors, the live entry status,
 * and the entry action once the masthead's button has scrolled away. Its layout never depends on
 * the longest status string: the status truncates, and the action is last and never shrinks
 * (MYK9-633; see `.bn-subbar` in banner.css).
 */
export function StickyNav({
  entryWizardUrl,
  entryCount,
  entryLimit,
  canEnterOnline = true,
  entryClosed = false,
  showCta = true,
  navRef,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();
  // The status follows the same decision as the CTA: never "Entries open" beside a withheld Enter.
  const openLabel =
    entryCount == null
      ? 'Entries open · count unavailable'
      : entryLimit != null
        ? `Entries open · ${formatEntryCount(entryCount)} / ${entryLimit}`
        : `Entries open · ${formatEntryCount(entryCount)}`;
  const fullOrOpen = useOpenStatusLabel(openLabel);
  const statusLabel = canEnterOnline ? fullOrOpen : entryClosed ? 'Entries closed' : pending.nav;

  return (
    <nav
      ref={navRef}
      aria-label="Show navigation"
      className="bn-subbar"
      style={{
        position: 'sticky',
        // Below the fixed app header, not the viewport top: at 0 this slid
        // under it and lost its top 48px. --app-top-inset is the shared
        // banner + header height (index.css, "App top-chrome offsets").
        top: 'var(--app-top-inset, 3rem)',
        zIndex: 30,
        background: bannerColors.paper,
        borderBottom: `1px solid ${bannerColors.hair}`,
      }}
    >
      <div className="bn-subbar-sections">
        {SECTIONS.map(s => (
          <a
            key={s.id}
            href={`#${s.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              fontFamily: BANNER_BODY_FAMILY,
              fontWeight: 500,
              fontSize: 14,
              letterSpacing: '0.01em',
              color: bannerColors.mute,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
            onClick={e => {
              e.preventDefault();
              document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            {s.label}
          </a>
        ))}
      </div>

      <div
        className="bn-subbar-status"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontFamily: BANNER_DISPLAY_FAMILY,
          fontWeight: 700,
          fontSize: 14,
          letterSpacing: '0.01em',
          // The club's flag, not the default teal token: BannerLandingPage sets
          // --bn-flag-text per show (MYK9-751, a #2329 regression) — the
          // text-safe flag, since a light flag is unreadable on paper (MYK9-765).
          color: 'var(--bn-flag-text)',
        }}
      >
        <span className="bn-status-dot" aria-hidden style={{ flexShrink: 0 }} />
        <span className="bn-subbar-status__text">{statusLabel}</span>
      </div>

      {canEnterOnline ? (
        showCta && (
          <a
            href={entryWizardUrl}
            className="bn-subbar-cta"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              padding: '8px 18px',
              border: `1.5px solid ${bannerColors.ink}`,
              fontFamily: BANNER_BODY_FAMILY,
              fontWeight: 500,
              fontSize: 14,
              letterSpacing: '0.01em',
              color: bannerColors.ink,
              textDecoration: 'none',
            }}
          >
            {enterLabel}
          </a>
        )
      ) : (
        <span
          className="bn-subbar-cta"
          style={{
            fontFamily: BANNER_DISPLAY_FAMILY,
            fontWeight: 700,
            fontSize: 14,
            letterSpacing: '0.01em',
            color: bannerColors.mute,
          }}
        >
          {entryClosed ? 'Entries closed' : pending.nav}
        </span>
      )}
    </nav>
  );
}
