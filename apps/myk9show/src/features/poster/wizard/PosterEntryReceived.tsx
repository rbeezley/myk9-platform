import { Fragment, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import {
  DEFAULT_CLUB_COLOR,
  ensurePosterPageFontsLoaded,
  PAPER,
  POSTER_BODY_FAMILY,
  POSTER_DISPLAY_FAMILY,
  POSTER_MONO_FAMILY,
} from '../landing/pageTheme';

export interface PosterEntryReceivedProps extends HeritageEntryReceivedProps {
  /** The show's accent color and club logo, as the public page uses them. */
  accentColor?: string | null | undefined;
  logoUrl?: string | null | undefined;
}

const NAVY = '#1d2b3a';
const CREAM = '#fbf3df';

const LABEL = {
  margin: 0,
  fontFamily: POSTER_MONO_FAMILY,
  fontWeight: 600,
  fontSize: 12,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
} as const;

const BUTTON = {
  fontFamily: POSTER_MONO_FAMILY,
  fontWeight: 600,
  fontSize: 16,
  border: `2px solid ${NAVY}`,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;

/** Poster "entry submitted" screen, framed like the public Poster page (MYK9-3369). */
export function PosterEntryReceived({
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
  accentColor,
  logoUrl,
}: PosterEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensurePosterPageFontsLoaded();
  }, []);
  const theme = clubTheme(accentColor, DEFAULT_CLUB_COLOR, PAPER);

  return (
    <div style={{ background: PAPER, color: NAVY, fontFamily: POSTER_BODY_FAMILY, padding: 10 }}>
      <div style={{ border: `2px solid ${NAVY}`, background: theme.fill, padding: 4 }}>
        <div
          style={{
            border: `2px solid ${NAVY}`,
            background: PAPER,
            padding: '18px 16px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
            <ClubEmblem className="h-9 w-9 shrink-0" logoUrl={logoUrl} clubName={clubName} />
            <span style={{ ...LABEL, textTransform: 'none', textAlign: 'left' }}>{clubName}</span>
          </div>
          <h2
            style={{
              margin: '14px 0 10px',
              fontFamily: POSTER_DISPLAY_FAMILY,
              fontWeight: 400,
              fontSize: 36,
              lineHeight: 1.15,
              color: theme.ink,
            }}
          >
            Entry Submitted
          </h2>
          {registrationNumber && (
            <p
              style={{
                ...LABEL,
                textTransform: 'none',
                display: 'inline-block',
                background: NAVY,
                color: '#f4e9d2',
                padding: '6px 20px',
              }}
            >
              {formatConfirmationNumberLabel(registrationNumber)}
            </p>
          )}
          <p style={{ margin: '10px 0 0', fontSize: 14 }}>
            <strong style={{ display: 'block' }}>{showName}</strong>
            {dateRange}
          </p>

          <div
            style={{
              background: CREAM,
              border: `2px solid ${NAVY}`,
              marginTop: 14,
              padding: 14,
              textAlign: 'left',
            }}
          >
            <p style={{ ...LABEL, color: theme.ink }}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
            {dogs.map(dog => (
              <Fragment key={dog.id}>
                <p
                  style={{
                    margin: '4px 0',
                    fontFamily: POSTER_DISPLAY_FAMILY,
                    fontSize: 21,
                    lineHeight: 1.2,
                  }}
                >
                  {dog.registeredName}
                </p>
                {dog.callName && (
                  <p style={{ ...LABEL, textTransform: 'none' }}>&ldquo;{dog.callName}&rdquo;</p>
                )}
                <p style={{ margin: '8px 0 12px', fontSize: 14, lineHeight: 1.55 }}>
                  {dog.classSummary}
                </p>
              </Fragment>
            ))}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                flexWrap: 'wrap',
                columnGap: 16,
                borderTop: `4px dashed ${NAVY}`,
                paddingTop: 10,
              }}
            >
              <span style={{ ...LABEL, color: theme.ink }}>{totalLabel}</span>
              <span style={{ fontFamily: POSTER_DISPLAY_FAMILY, fontSize: 30 }}>
                {totalFeesFormatted}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
            {entryBlankActions ?? (
              <Button
                onClick={onPrintEntryBlank}
                disabled={!onPrintEntryBlank}
                style={{ ...BUTTON, background: theme.fill, color: theme.onFill }}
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
                style={{ ...BUTTON, background: 'transparent', color: NAVY }}
                className="w-full"
                aria-label="Return to dashboard"
              >
                Return to dashboard
              </Button>
            )}
          </div>

          {fullConfirmationNote && (
            <p style={{ margin: '12px 0 0', fontSize: 13, lineHeight: 1.6 }}>
              {fullConfirmationNote}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
