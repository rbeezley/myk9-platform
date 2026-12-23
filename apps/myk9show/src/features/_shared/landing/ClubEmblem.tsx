/** The club's logo on a public show page; an emblem of its initials when there is none. */
import { useState, type ReactNode } from 'react';

export function clubInitials(clubName: string): string {
  return clubName
    .split(/\s+/)
    .filter(word => /^[A-Z0-9]/.test(word) && word !== 'Club')
    .map(word => word[0])
    .slice(0, 3)
    .join('');
}

interface ClubEmblemProps {
  logoUrl: string | null | undefined;
  clubName: string;
  className?: string;
  /** A style's own emblem, shown in place of the initials. */
  fallback?: ReactNode;
}

export function ClubEmblem({ logoUrl, clubName, className, fallback }: ClubEmblemProps) {
  // The URL that failed, not a flag: a corrected logo is tried again.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (logoUrl && logoUrl !== failedUrl) {
    return (
      <img
        className={className}
        src={logoUrl}
        alt={`${clubName} logo`}
        onError={() => setFailedUrl(logoUrl)}
      />
    );
  }

  if (fallback !== undefined) return fallback;

  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" data-testid="club-emblem">
      <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" />
      <text x="32" y="38" textAnchor="middle" fontSize="16" fontWeight="700" fill="currentColor">
        {clubInitials(clubName)}
      </text>
    </svg>
  );
}
