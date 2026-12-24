import { Fragment, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import { ensureHeadlineFontsLoaded } from '../fonts';
import { headlineColors, headlineTypography } from '../tokens';

export interface HeadlineEntryReceivedProps extends HeritageEntryReceivedProps {
  logoUrl?: string | null | undefined;
  /** The show's accent color, for the labels, total and full stop. */
  accentColor?: string | null | undefined;
  /** "Tulsa, OK". */
  place?: string | null | undefined;
}

const { ink: INK, paper: PAPER, hair: HAIR, marker: MARKER } = headlineColors;
const DISPLAY = { fontFamily: headlineTypography.display, fontWeight: 800 } as const;
const BUTTON = {
  fontFamily: headlineTypography.body,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 0,
  padding: '15px 18px',
  height: 'auto',
} as const;
const DOUBLE_RULE = { borderBottom: `4px double ${INK}` } as const;

/** Headline "entry submitted" screen (MYK9-3404). */
export function HeadlineEntryReceived({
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
  place,
}: HeadlineEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureHeadlineFontsLoaded();
  }, []);
  const accent = clubTheme(accentColor, headlineColors.accent, PAPER).ink;
  const rule = clubTheme(accentColor, headlineColors.rule, PAPER).fill;
  const label = {
    margin: 0,
    fontFamily: headlineTypography.mono,
    fontSize: 14,
    fontWeight: 600,
    color: accent,
  } as const;

  return (
    <div
      data-headline
      style={{
        background: PAPER,
        color: INK,
        fontFamily: headlineTypography.body,
        borderTop: `8px solid ${rule}`,
        padding: '18px 18px 20px',
      }}
    >
      <p
        style={{
          ...DISPLAY,
          ...DOUBLE_RULE,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          margin: 0,
          paddingBottom: 14,
          fontSize: 18,
        }}
      >
        <ClubEmblem
          logoUrl={logoUrl}
          clubName={clubName}
          className="h-9 w-9 flex-none object-contain"
        />
        {clubName}
      </p>

      <h2 style={{ ...DISPLAY, fontSize: 38, lineHeight: 1.1, margin: '18px 0 6px' }}>
        Entry{' '}
        <span style={{ background: `linear-gradient(transparent 64%, ${MARKER} 64%)` }}>
          submitted
        </span>
        <span style={{ color: rule }}>.</span>
      </h2>
      {registrationNumber && (
        <p style={{ margin: 0, fontSize: 19, overflowWrap: 'anywhere' }}>
          {formatConfirmationNumberLabel(registrationNumber)}
        </p>
      )}
      <p style={{ margin: '8px 0 0', fontSize: 16, lineHeight: 1.5 }}>{showName}</p>
      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>
        {[dateRange, place].filter(Boolean).join(' · ')}
      </p>

      <div
        style={{ ...DOUBLE_RULE, borderTop: `2px solid ${INK}`, marginTop: 14, padding: '12px 0' }}
      >
        <p style={label}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
        {dogs.map(dog => (
          <Fragment key={dog.id}>
            <p style={{ ...DISPLAY, fontSize: 25, lineHeight: 1.2, margin: 0 }}>
              {dog.registeredName}
            </p>
            {dog.callName && (
              <p style={{ fontStyle: 'italic', margin: 0 }}>&ldquo;{dog.callName}&rdquo;</p>
            )}
            <p style={{ fontSize: 16, lineHeight: 1.5, margin: '8px 0 12px' }}>
              {dog.classSummary}
            </p>
          </Fragment>
        ))}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 12,
            borderTop: `1px solid ${HAIR}`,
            paddingTop: 10,
          }}
        >
          <span style={label}>{totalLabel}</span>
          <span style={{ ...DISPLAY, fontSize: 34, color: accent }}>{totalFeesFormatted}</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
        {entryBlankActions ?? (
          <Button
            onClick={onPrintEntryBlank}
            disabled={!onPrintEntryBlank}
            style={{ ...BUTTON, background: INK, color: PAPER, border: 'none' }}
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
            style={{ ...BUTTON, background: 'transparent', color: INK, border: `2px solid ${INK}` }}
            className="w-full"
            aria-label="Return to dashboard"
          >
            Return to dashboard
          </Button>
        )}
      </div>

      {fullConfirmationNote && (
        <p style={{ margin: '12px 0 0', textAlign: 'center', fontSize: 14, lineHeight: 1.6 }}>
          {fullConfirmationNote}
        </p>
      )}
    </div>
  );
}
