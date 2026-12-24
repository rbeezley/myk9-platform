import { Fragment, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { HeritageCrest } from '../components/HeritageCrest';
import { ensureHeritageFontsLoaded, HERITAGE_BODY_FAMILY, HERITAGE_DISPLAY_FAMILY } from '../fonts';
import { heritageColors, heritageOrnaments } from '../tokens';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { ReceiptDog } from '@/features/_shared/receiptDogs';

// ─── Props ────────────────────────────────────────────────────────────────────

export interface HeritageEntryReceivedProps {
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
  /** Called when "Print my entry blank" is clicked. If omitted, button is disabled. */
  onPrintEntryBlank?: (() => void) | undefined;
  /** Staff flows: the wizard footer already carries the exits, so the card hides its own. */
  hideReturnToDashboard?: boolean | undefined;
  /** The club's logo, shown in place of the crest of initials. */
  logoUrl?: string | null | undefined;
  /** The show's accent color, for the red accents and the main button. */
  accentColor?: string | null | undefined;
}

// ─── Shared style constants ───────────────────────────────────────────────────

const INK = heritageColors.ink;
const PAPER = heritageColors.paper;
const RULE = `1px solid ${INK}`;
const DISPLAY = { fontFamily: HERITAGE_DISPLAY_FAMILY, fontWeight: 600 } as const;
const BUTTON = {
  fontFamily: HERITAGE_BODY_FAMILY,
  fontWeight: 600,
  fontSize: 18,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;

// ─── Component ────────────────────────────────────────────────────────────────

/** Heritage "entry submitted" screen, inside the public page's double-line frame (MYK9-3401). */
export function HeritageEntryReceived({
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
}: HeritageEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureHeritageFontsLoaded();
  }, []);
  const club = clubTheme(accentColor, heritageColors.claret, PAPER);
  const label = { ...DISPLAY, margin: 0, fontSize: 17, color: club.ink } as const;

  return (
    <div
      data-heritage
      style={{
        background: PAPER,
        color: INK,
        fontFamily: HERITAGE_BODY_FAMILY,
        textAlign: 'center',
        padding: 12,
      }}
    >
      <div style={{ border: RULE, padding: 6 }}>
        <div style={{ border: RULE, padding: '18px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <HeritageCrest clubName={clubName} logoUrl={logoUrl} size={64} color={club.ink} />
          </div>
          <p style={{ ...DISPLAY, fontSize: 20, margin: '8px 0 0' }}>{clubName}</p>
          <h2 style={{ ...DISPLAY, fontSize: 40, lineHeight: 1.1, margin: '10px 0 4px' }}>
            Entry submitted
          </h2>
          {registrationNumber && (
            <p style={{ margin: 0, fontSize: 19 }}>
              {formatConfirmationNumberLabel(registrationNumber)}
            </p>
          )}
          <p aria-hidden="true" style={{ margin: '4px 0', color: club.ink, fontSize: 13 }}>
            {heritageOrnaments.diamond}
          </p>
          <div style={{ fontSize: 17, lineHeight: 1.45 }}>
            <p style={{ margin: 0 }}>{showName}</p>
            <p style={{ margin: 0 }}>{dateRange}</p>
          </div>

          <div style={{ borderTop: RULE, borderBottom: RULE, margin: '14px 0', padding: '12px 0' }}>
            <p style={label}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
            {dogs.map(dog => (
              <Fragment key={dog.id}>
                <p style={{ ...DISPLAY, fontSize: 25, lineHeight: 1.2, margin: '2px 0 0' }}>
                  {dog.registeredName}
                </p>
                {dog.callName && (
                  <p style={{ fontStyle: 'italic', margin: 0 }}>&ldquo;{dog.callName}&rdquo;</p>
                )}
                <p style={{ fontSize: 17, margin: '8px 0 12px' }}>{dog.classSummary}</p>
              </Fragment>
            ))}
            <p style={label}>{totalLabel}</p>
            <p style={{ ...DISPLAY, fontWeight: 700, fontSize: 36, margin: 0, color: club.ink }}>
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
            <p style={{ margin: '12px 0 0', fontSize: 14, lineHeight: 1.6 }}>
              {fullConfirmationNote}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
