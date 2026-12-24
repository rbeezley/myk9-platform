import { Fragment, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { ReceiptDog } from '@/features/_shared/receiptDogs';
import { ensureGazetteFontsLoaded } from '../fonts';
import { gazetteColors, gazetteTypography } from '../tokens';

export interface GazetteEntryReceivedProps {
  showName: string;
  clubName: string;
  dateRange: string;
  /** Every dog in the entry with its classes (MYK9-2474). */
  dogs: readonly ReceiptDog[];
  totalFeesFormatted: string;
  /** MYK9-2235: says whether the total is paid or still due (`receiptTotalLabel`). */
  totalLabel: string;
  registrationNumber: string | null;
  /** What happens next by email (MYK9-1999): the full confirmation once the entry is accepted. */
  fullConfirmationNote: string;
  /** Entry-specific download controls rendered in the existing primary CTA slot. */
  entryBlankActions?: ReactNode;
  /** Called when "Print my entry blank" is clicked. Disabled when omitted. */
  onPrintEntryBlank?: (() => void) | undefined;
  /** Staff flows: the wizard footer already carries the exits, so the card hides its own. */
  hideReturnToDashboard?: boolean | undefined;
  logoUrl?: string | null | undefined;
  /** The show's accent color, for the labels and the main button. */
  accentColor?: string | null | undefined;
  /** "Tulsa, OK". */
  place?: string | null | undefined;
}

const INK = gazetteColors.ink;
const PAPER = gazetteColors.paper;
const DISPLAY = { fontFamily: gazetteTypography.display, fontWeight: 800 } as const;
const BUTTON = {
  fontFamily: gazetteTypography.body,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;
const DOUBLE = { borderTop: `3px solid ${INK}`, borderBottom: `1px solid ${INK}` } as const;

/** Gazette "entry submitted" screen, set as the front page is (MYK9-3402). */
export function GazetteEntryReceived({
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
}: GazetteEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureGazetteFontsLoaded();
  }, []);
  const ink = clubTheme(accentColor, INK, PAPER);
  const accent = clubTheme(accentColor, gazetteColors.brown, PAPER).ink;
  const label = { margin: 0, fontWeight: 700, fontSize: 14, color: accent } as const;

  return (
    <div data-gazette style={{ background: PAPER, color: INK, padding: 16, textAlign: 'center' }}>
      <p
        style={{
          ...DISPLAY,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          margin: '0 0 10px',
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
      <div style={{ ...DOUBLE, height: 6 }} />
      <p
        style={{
          display: 'flex',
          justifyContent: place ? 'space-between' : 'center',
          gap: 12,
          margin: 0,
          padding: '4px 0',
          borderBottom: `1px solid ${INK}`,
          fontWeight: 700,
          fontSize: 14,
        }}
      >
        {place && <span>{place}</span>}
        <span>{dateRange}</span>
      </p>
      <h2
        style={{ ...DISPLAY, fontWeight: 900, fontSize: 40, lineHeight: 1.1, margin: '16px 0 4px' }}
      >
        Entry submitted
      </h2>
      <p style={{ margin: 0, fontStyle: 'italic', fontSize: 17 }}>{showName}</p>
      {registrationNumber && (
        <p style={{ margin: '4px 0 0', fontSize: 19 }}>
          {formatConfirmationNumberLabel(registrationNumber)}
        </p>
      )}

      <div style={{ ...DOUBLE, marginTop: 14, padding: '12px 0', textAlign: 'left' }}>
        <p style={label}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
        {dogs.map(dog => (
          <Fragment key={dog.id}>
            <p style={{ ...DISPLAY, fontSize: 25, lineHeight: 1.2, margin: 0 }}>
              {dog.registeredName}
            </p>
            {dog.callName && (
              <p style={{ fontStyle: 'italic', margin: 0 }}>&ldquo;{dog.callName}&rdquo;</p>
            )}
            <p style={{ fontSize: 16, margin: '8px 0 12px' }}>{dog.classSummary}</p>
          </Fragment>
        ))}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 12,
            borderTop: `1px dashed ${INK}`,
            paddingTop: 8,
          }}
        >
          <span style={label}>{totalLabel}</span>
          <span style={{ ...DISPLAY, fontSize: 32 }}>{totalFeesFormatted}</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
        {entryBlankActions ?? (
          <Button
            onClick={onPrintEntryBlank}
            disabled={!onPrintEntryBlank}
            style={{ ...BUTTON, background: ink.fill, color: ink.onFill, border: 'none' }}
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
        <p style={{ margin: '12px 0 0', fontSize: 14, lineHeight: 1.6 }}>{fullConfirmationNote}</p>
      )}
    </div>
  );
}
