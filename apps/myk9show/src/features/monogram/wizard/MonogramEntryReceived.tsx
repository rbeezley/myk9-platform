import { Fragment, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import { MonogramGoldRule } from '../components/MonogramGoldRule';
import { MonogramMark } from '../components/MonogramMark';
import { ensureMonogramFontsLoaded, MONOGRAM_BODY_FAMILY, MONOGRAM_DISPLAY_FAMILY } from '../fonts';
import { MONOGRAM_CLUB_COLOR, monogramColors } from '../tokens';
import { buildMonogram } from '../utils/buildMonogram';
import '../monogram.css';

export interface MonogramEntryReceivedProps extends HeritageEntryReceivedProps {
  /** The club's logo, shown in place of the initials. */
  logoUrl?: string | null | undefined;
  /** The show's accent color, for the initials and the main button. */
  accentColor?: string | null | undefined;
}

const INK = monogramColors.ink;
const PAPER = monogramColors.paper;
const BRONZE = monogramColors.bronze;

const DISPLAY = { fontFamily: MONOGRAM_DISPLAY_FAMILY, fontWeight: 400 } as const;
const RULE = `1px solid ${INK}`;
const EYEBROW = { margin: 0, fontWeight: 700, fontSize: 14, color: BRONZE } as const;
const BUTTON = {
  fontFamily: MONOGRAM_BODY_FAMILY,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;

/** Monogram "entry submitted" screen, styled like the public Monogram page (MYK9-3400). */
export function MonogramEntryReceived({
  showName,
  clubName,
  dateRange,
  dogs,
  totalFeesFormatted,
  totalLabel,
  registrationNumber,
  fullConfirmationNote,
  entryBlankActions,
  onPrintEntryBlank,
  hideReturnToDashboard = false,
  logoUrl,
  accentColor,
}: MonogramEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => ensureMonogramFontsLoaded(), []);
  const letters = buildMonogram(clubName, 4);
  const club = clubTheme(accentColor, MONOGRAM_CLUB_COLOR, PAPER);

  return (
    <div
      data-monogram
      className="rounded-sm"
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: PAPER,
        color: INK,
        fontFamily: MONOGRAM_BODY_FAMILY,
        textAlign: 'center',
        padding: '24px 22px 28px',
      }}
    >
      {!logoUrl && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 8,
            left: 0,
            right: 0,
            fontFamily: "'Italiana', serif",
            fontSize: 220,
            lineHeight: 1,
            opacity: 0.04,
            pointerEvents: 'none',
          }}
        >
          {letters.slice(0, 2)}
        </span>
      )}
      <div style={{ position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <MonogramMark
            letters={letters}
            clubName={clubName}
            logoUrl={logoUrl}
            size={64}
            color={club.ink}
          />
        </div>
        <p style={{ ...DISPLAY, fontStyle: 'italic', fontSize: 18, margin: '10px 0 0' }}>
          {clubName}
        </p>
        <h2 style={{ ...DISPLAY, fontSize: 42, lineHeight: 1.05, margin: '18px 0 12px' }}>
          Entry submitted
        </h2>
        <MonogramGoldRule />
        <div style={{ marginTop: 12, fontSize: 16, lineHeight: 1.45 }}>
          <p style={{ margin: 0 }}>{showName}</p>
          <p style={{ margin: 0 }}>{dateRange}</p>
          {registrationNumber && (
            <p style={{ margin: 0 }}>{formatConfirmationNumberLabel(registrationNumber)}</p>
          )}
        </div>

        <div style={{ borderTop: RULE, borderBottom: RULE, margin: '18px 0', padding: '14px 0' }}>
          <p style={EYEBROW}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
          {dogs.map(dog => (
            <Fragment key={dog.id}>
              <p style={{ ...DISPLAY, fontSize: 24, lineHeight: 1.2, margin: '4px 0 0' }}>
                {dog.registeredName}
              </p>
              {dog.callName && (
                <p style={{ ...DISPLAY, fontStyle: 'italic', fontSize: 14, margin: 0 }}>
                  &ldquo;{dog.callName}&rdquo;
                </p>
              )}
              <p style={{ margin: '10px 0 14px', fontSize: 15, lineHeight: 1.5 }}>
                {dog.classSummary}
              </p>
            </Fragment>
          ))}
          <p style={EYEBROW}>{totalLabel}</p>
          <p style={{ ...DISPLAY, fontSize: 34, lineHeight: 1.2, margin: 0 }}>
            {totalFeesFormatted}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {entryBlankActions ?? (
            <Button
              onClick={onPrintEntryBlank}
              disabled={!onPrintEntryBlank}
              style={{ ...BUTTON, background: club.fill, color: club.onFill, border: 'none' }}
              className="w-full"
              aria-label="Print my entry blank"
            >
              <Download className="mr-2 h-4 w-4" />
              Print my entry blank
            </Button>
          )}
          {!hideReturnToDashboard && (
            <Button
              variant="outline"
              onClick={() => navigate('/')}
              style={{ ...BUTTON, background: 'transparent', color: INK, borderColor: INK }}
              className="w-full"
              aria-label="Return to dashboard"
            >
              Return to dashboard
            </Button>
          )}
        </div>

        {fullConfirmationNote && (
          <p style={{ margin: '14px 0 0', fontSize: 14, lineHeight: 1.6 }}>
            {fullConfirmationNote}
          </p>
        )}
      </div>
    </div>
  );
}
