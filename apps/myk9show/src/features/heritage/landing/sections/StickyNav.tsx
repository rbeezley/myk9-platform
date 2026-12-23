import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { notifications } from '@/lib/notifications';
import { heritageOrnaments } from '../../tokens';

interface StickyNavProps {
  clubName: string;
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'judges', label: 'Judges' },
  { id: 'plan', label: 'Plan' },
  { id: 'day', label: 'On the Day' },
] as const;

export function StickyNav({
  clubName,
  entryWizardUrl,
  canEnterOnline = true,
  entryClosed = false,
}: StickyNavProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();
  const [activeId, setActiveId] = useState<string>('overview');

  // Track active section via IntersectionObserver
  useEffect(() => {
    const sectionEls = SECTIONS.map(s => document.getElementById(s.id)).filter(
      Boolean
    ) as HTMLElement[];
    if (!sectionEls.length) return;

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveId(entry.target.id);
        }
      },
      { rootMargin: '-40% 0px -55% 0px', threshold: 0 }
    );
    sectionEls.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);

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
    <>
      <nav
        aria-label="Show sections"
        className="sticky top-[var(--app-top-inset,3rem)] z-50 flex h-16 items-center justify-between border-b px-6"
        style={{
          background: 'var(--hl-paper)',
          borderColor: 'var(--hl-ink)',
        }}
      >
        {/* Left: club identity */}
        <span
          className="text-sm font-medium tracking-widest uppercase"
          style={{ color: 'var(--hl-ink)', fontFamily: "'EB Garamond', Georgia, serif" }}
        >
          {clubName}
        </span>

        {/* Center: section anchors — hidden on mobile */}
        <div className="hidden items-center gap-6 md:flex">
          {SECTIONS.map(s => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className={cn(
                'inline-flex min-h-[44px] items-center text-xs tracking-widest transition-colors',
                'font-["EB_Garamond",Georgia,serif] uppercase'
              )}
              style={{
                color: activeId === s.id ? 'var(--hl-claret)' : 'var(--hl-quill)',
                fontStyle: activeId === s.id ? 'italic' : 'normal',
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

        {/* Right: share + CTA */}
        <div className="flex items-center gap-3">
          <button
            onClick={handleShare}
            className="hidden min-h-[44px] items-center text-xs tracking-wide md:inline-flex"
            style={{ color: 'var(--hl-quill)', fontFamily: "'EB Garamond', Georgia, serif" }}
          >
            share {heritageOrnaments.diamond}
          </button>
          {canEnterOnline ? (
            <a
              href={entryWizardUrl}
              className="inline-flex min-h-[44px] items-center justify-center border px-4 py-1.5 text-xs uppercase tracking-widest transition-colors hover:bg-[var(--hl-ink)] hover:text-[var(--hl-paper)]"
              style={{
                borderColor: 'var(--hl-claret)',
                color: 'var(--hl-claret)',
                fontFamily: "'EB Garamond', Georgia, serif",
              }}
            >
              {enterLabel}
            </a>
          ) : (
            <span
              className="border px-4 py-1.5 text-xs uppercase tracking-widest"
              style={{
                borderColor: 'var(--hl-quill)',
                color: 'var(--hl-quill)',
                fontFamily: "'EB Garamond', Georgia, serif",
              }}
            >
              {entryClosed ? 'Entries closed' : pending.nav}
            </span>
          )}
        </div>
      </nav>
    </>
  );
}
