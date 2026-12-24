import { Fragment, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { BANNER_BODY_FAMILY, BANNER_DISPLAY_FAMILY, ensureBannerFontsLoaded } from '../fonts';
import { bannerColors } from '../tokens';
import { deriveBannerBrandColors } from '../hooks/useBannerBrandColor';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import '../bannerFront.css';

export interface BannerEntryReceivedProps extends HeritageEntryReceivedProps {
  /** The club's color (`bannerFlagInput`); teal when absent or malformed. */
  brandColor?: string | null | undefined;
  logoUrl?: string | null | undefined;
  /** "City, ST" where the show is held. */
  place?: string | null | undefined;
}

const DISPLAY = { fontFamily: BANNER_DISPLAY_FAMILY, fontWeight: 900 } as const;
const BUTTON = {
  fontFamily: BANNER_BODY_FAMILY,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;

/** Banner "entry submitted" screen: the club's color band over one plain card (MYK9-3403). */
export function BannerEntryReceived({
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
  brandColor,
  logoUrl,
  place,
  hideReturnToDashboard = false,
}: BannerEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureBannerFontsLoaded();
  }, []);
  const colors = deriveBannerBrandColors(brandColor);
  const label = { margin: 0, fontWeight: 700, fontSize: 14, color: colors.flagText } as const;

  return (
    <div
      data-banner
      style={{
        background: bannerColors.paper,
        color: bannerColors.ink,
        fontFamily: BANNER_BODY_FAMILY,
        overflowWrap: 'anywhere',
      }}
    >
      <header style={{ background: colors.flag, color: colors.textOnFlag, padding: '20px 18px' }}>
        <p className="bn-mast__club">
          <ClubEmblem logoUrl={logoUrl} clubName={clubName} className="bn-mast__emblem" />
          <span>{clubName}</span>
        </p>
        <h2 style={{ ...DISPLAY, margin: 0, fontSize: 40, lineHeight: 1.1 }}>Entry submitted</h2>
        {registrationNumber && (
          <p style={{ margin: '6px 0 0', fontSize: 19 }}>
            {formatConfirmationNumberLabel(registrationNumber)}
          </p>
        )}
        <p style={{ margin: '10px 0 0', fontSize: 16, lineHeight: 1.5 }}>
          {showName}
          <br />
          {[dateRange, place].filter(Boolean).join(' · ')}
        </p>
      </header>

      <div style={{ padding: '18px 18px 0' }}>
        <div style={{ borderBottom: `2px solid ${bannerColors.ink}`, paddingBottom: 12 }}>
          <p style={label}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
          {dogs.map(dog => (
            <Fragment key={dog.id}>
              <p style={{ ...DISPLAY, margin: 0, fontSize: 25, lineHeight: 1.2 }}>
                {dog.registeredName}
              </p>
              {dog.callName && (
                <p style={{ margin: 0, fontStyle: 'italic', fontSize: 16 }}>
                  &ldquo;{dog.callName}&rdquo;
                </p>
              )}
              <p style={{ margin: '10px 0 14px', fontSize: 17, lineHeight: 1.5 }}>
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
              columnGap: 16,
            }}
          >
            <span style={label}>{totalLabel}</span>
            <span style={{ ...DISPLAY, fontSize: 36, color: colors.flagText }}>
              {totalFeesFormatted}
            </span>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '16px 18px 0' }}>
        {entryBlankActions ?? (
          <Button
            onClick={onPrintEntryBlank}
            disabled={!onPrintEntryBlank}
            style={{ ...BUTTON, background: colors.flag, color: colors.textOnFlag, border: 'none' }}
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
            style={{
              ...BUTTON,
              background: 'transparent',
              color: bannerColors.ink,
              border: `2px solid ${colors.flagText}`,
            }}
            className="w-full"
            aria-label="Return to dashboard"
          >
            Return to dashboard
          </Button>
        )}
      </div>

      {fullConfirmationNote && (
        <p style={{ margin: 0, padding: '14px 18px 22px', fontSize: 14, lineHeight: 1.6 }}>
          {fullConfirmationNote}
        </p>
      )}
    </div>
  );
}
