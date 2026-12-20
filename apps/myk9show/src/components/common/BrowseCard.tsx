import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ChevronRight, Eye } from 'lucide-react';

interface BrowseCardProps {
  href: string;
  /**
   * Redundant "View X" button label. The whole card is already a click/Enter
   * navigation target (role="link" below), so this is opt-in for consumers
   * that still want a visible action affordance (e.g. Clubs, People). Omit it
   * for card-only surfaces — see design.md D3 and DogsGridView.
   */
  actionLabel?: string;
  badges?: React.ReactNode;
  avatar: React.ReactNode;
  name: string;
  /** A right-hand chevron that says the card opens a record. Decorative: the name is the link. */
  chevron?: boolean;
  /** Full card width under the picture and facts, for content that needs the room (a table). */
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

export function BrowseCard({
  href,
  actionLabel,
  badges,
  avatar,
  name,
  chevron = false,
  footer,
  children,
}: BrowseCardProps) {
  const navigate = useNavigate();

  return (
    // A real <Link> on the name, stretched over the card by its ::after, rather
    // than a div[role=link] driven by navigate(). The old shape had no href, so
    // cmd-click, middle-click, "open in new tab" and the browser's own URL
    // preview all did nothing, and the accessible name came out empty.
    <div className="group relative rounded-xl bg-card shadow-card transition-all hover:shadow-card-hover focus-within:ring-2 focus-within:ring-ring">
      <div
        className={`flex items-center p-4 ${actionLabel ? 'flex-wrap gap-x-4 gap-y-3' : 'gap-4'}`}
      >
        {/* Cover / avatar */}
        <div className="shrink-0">{avatar}</div>

        {/* Facts */}
        <div className={`flex-1 min-w-0 ${actionLabel ? 'basis-48' : ''}`}>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-semibold text-card-foreground line-clamp-2 break-words">
              <Link
                to={href}
                className="after:absolute after:inset-0 after:rounded-xl focus:outline-none"
              >
                {name}
              </Link>
            </h3>
            {badges && <div className="flex flex-wrap gap-1">{badges}</div>}
          </div>
          {children && <div className="mt-1.5">{children}</div>}
        </div>

        {/* Action. `relative z-10` keeps it above the stretched link's ::after
            overlay; without it the overlay would swallow the click. */}
        {actionLabel && (
          <div className="relative z-10 shrink-0 sm:ml-2 ml-auto">
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 text-xs transition-colors group-hover:border-primary/40 group-hover:text-primary"
              onClick={e => {
                e.stopPropagation();
                navigate(href);
              }}
            >
              <Eye className="mr-1.5 h-3.5 w-3.5" />
              {actionLabel}
            </Button>
          </div>
        )}
        {chevron && (
          <ChevronRight
            className="h-5 w-5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
            aria-hidden="true"
          />
        )}
      </div>
      {footer && <div className="px-4 pb-3">{footer}</div>}
    </div>
  );
}

interface BrowseCardAvatarProps {
  src?: string | null | undefined;
  fallback: string;
  alt: string;
  shape?: 'circle' | 'square';
  /** 40, 48 (default) or 56 px. */
  size?: 'sm' | 'md' | 'lg';
}

const AVATAR_SIZE = { sm: 'h-10 w-10', md: 'h-12 w-12', lg: 'h-14 w-14' } as const;

export function BrowseCardAvatar({
  src,
  fallback,
  alt,
  shape = 'circle',
  size = 'md',
}: BrowseCardAvatarProps) {
  const rounded = shape === 'circle' ? 'rounded-full' : 'rounded-lg';
  const box = AVATAR_SIZE[size];
  const initial = size === 'lg' ? 'text-lg' : 'text-sm';

  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        className={`${box} shrink-0 object-cover ring-2 ring-border ${rounded}`}
      />
    );
  }

  return (
    <div
      aria-hidden={alt === '' ? true : undefined}
      className={`flex ${box} shrink-0 items-center justify-center bg-primary/10 ${initial} font-semibold text-primary ring-2 ring-border ${rounded}`}
    >
      {fallback}
    </div>
  );
}

export function BrowseCardDetail({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {icon}
      <span className="truncate">{children}</span>
    </div>
  );
}
