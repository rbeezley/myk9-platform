import { Fragment, useEffect, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { HeritageEntryReceivedProps } from '@/features/heritage/wizard/HeritageEntryReceived';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import {
  ensureFieldGuideParkFontsLoaded,
  FIELD_GUIDE_BODY_FAMILY,
  FIELD_GUIDE_HEAD_FAMILY,
} from '../fonts';
import { Emblem } from '../landing/sections/Emblem';
import { CREAM, fieldGuideClubTheme, INK, PINE, RUST, TAN } from '../theme';
// The park emblem's classes live with the public page's styles, all scoped to `.fgl-*`.
import '../landing/fieldGuideLanding.css';

export interface FieldGuideEntryReceivedProps extends HeritageEntryReceivedProps {
  /** The show's accent color, club logo and town, as the public page uses them. */
  accentColor?: string | null | undefined;
  logoUrl?: string | null | undefined;
  place?: string | null | undefined;
}

const HEAD = { fontFamily: FIELD_GUIDE_HEAD_FAMILY, fontWeight: 800, lineHeight: 1.1 } as const;
const LABEL = { margin: 0, fontWeight: 700, fontSize: 14, color: RUST } as const;
const BUTTON = {
  fontFamily: FIELD_GUIDE_BODY_FAMILY,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 8,
  padding: '14px 18px',
  height: 'auto',
} as const;

/** Field Guide "entry submitted" screen, headed like the public Field Guide page (MYK9-3399). */
export function FieldGuideEntryReceived({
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
  place,
}: FieldGuideEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureFieldGuideParkFontsLoaded();
  }, []);
  const theme = fieldGuideClubTheme(accentColor);
  const vars = {
    '--fgl-paper': CREAM,
    '--fgl-club': theme.fill,
    '--fgl-on-club': theme.onFill,
    '--fgl-head': FIELD_GUIDE_HEAD_FAMILY,
  } as CSSProperties;

  return (
    <div
      data-field-guide
      style={{
        ...vars,
        background: CREAM,
        color: INK,
        fontFamily: FIELD_GUIDE_BODY_FAMILY,
        overflow: 'hidden',
        overflowWrap: 'break-word',
        borderRadius: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '14px 16px',
          background: theme.fill,
          backgroundImage:
            'repeating-radial-gradient(ellipse 90% 140% at 12% 30%, transparent 0 20px, rgb(255 255 255 / 7%) 20px 21px)',
          color: theme.onFill,
        }}
      >
        <Emblem logoUrl={logoUrl} clubName={clubName} place={null} className="h-14 w-14 shrink-0" />
        <span style={{ ...HEAD, fontSize: 19, minWidth: 0 }}>{clubName}</span>
      </div>

      <div style={{ padding: '18px 16px' }}>
        {registrationNumber && (
          <p style={LABEL}>{formatConfirmationNumberLabel(registrationNumber)}</p>
        )}
        <h2 style={{ ...HEAD, margin: '4px 0 6px', fontSize: 36, color: theme.ink }}>
          Entry submitted
        </h2>
        <p style={{ margin: 0 }}>
          <strong style={{ display: 'block' }}>{showName}</strong>
          {[dateRange, place].filter(Boolean).join(' · ')}
        </p>

        <div
          style={{
            background: '#ffffff',
            border: `1px solid ${TAN}`,
            borderRadius: 10,
            padding: 14,
            marginTop: 16,
          }}
        >
          <p style={LABEL}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
          {dogs.map(dog => (
            <Fragment key={dog.id}>
              <p style={{ ...HEAD, margin: '4px 0', fontSize: 23, color: PINE }}>
                {dog.registeredName}
              </p>
              {dog.callName && <p style={{ margin: 0 }}>&ldquo;{dog.callName}&rdquo;</p>}
              <p style={{ margin: '8px 0 12px', lineHeight: 1.55 }}>{dog.classSummary}</p>
            </Fragment>
          ))}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              flexWrap: 'wrap',
              columnGap: 16,
              borderTop: `2px dashed ${TAN}`,
              paddingTop: 10,
            }}
          >
            <span style={LABEL}>{totalLabel}</span>
            <span style={{ ...HEAD, fontSize: 30, color: PINE }}>{totalFeesFormatted}</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          {entryBlankActions ?? (
            <Button
              onClick={onPrintEntryBlank}
              disabled={!onPrintEntryBlank}
              style={{ ...BUTTON, background: RUST, color: '#ffffff', border: 'none' }}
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
                color: PINE,
                border: `2px solid ${PINE}`,
              }}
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
  );
}
