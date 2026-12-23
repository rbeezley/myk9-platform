import { Fragment, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { ReceiptDog } from '@/features/_shared/receiptDogs';
import {
  BODY,
  DISPLAY,
  ensureReceiptFontsLoaded,
  GOLD,
  GREEN,
  INK,
  PANEL,
  PAPER,
  RUST,
  RUST_DEEP,
} from './receiptTheme';

// ─── Props ────────────────────────────────────────────────────────────────────
//
// Reuses the same prop shape as `HeritageEntryReceivedProps` per the
// reconciliation notes (§"Wizard completion: prop-interface parity"). The
// Magazine style adds only the club logo for its masthead.

export interface MagazineEntryReceivedProps {
  showName: string;
  clubName: string;
  dateRange: string;
  /** Every dog in the entry with its classes (MYK9-2474). */
  dogs: readonly ReceiptDog[];
  totalFeesFormatted: string;
  /** MYK9-2235: says whether the total is paid or still due (`receiptTotalLabel`). */
  totalLabel: string;
  registrationNumber: string | null;
  /** Formatted confirmation date, e.g. "6 June 2026". Null if none set. */
  /** What happens next by email (MYK9-1999): the full confirmation once the entry is accepted. */
  fullConfirmationNote: string;
  /** Entry-specific download controls rendered in the existing primary CTA slot. */
  entryBlankActions?: ReactNode;
  /** Called when "Print my entry blank" is clicked. If omitted, button is
   *  disabled. */
  onPrintEntryBlank?: (() => void) | undefined;
  /** Staff flows: the wizard footer already carries the exits, so the card hides its own. */
  hideReturnToDashboard?: boolean | undefined;
  /** The club's logo, as the public page shows it. */
  logoUrl?: string | null | undefined;
}

const SERIF_ITALIC = {
  fontFamily: DISPLAY,
  fontStyle: 'italic',
  fontWeight: 500,
  fontSize: 16,
  color: RUST_DEEP,
} as const;

const BUTTON = {
  fontFamily: BODY,
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 0,
  padding: '14px 18px',
  height: 'auto',
} as const;

const RULED_ROW = {
  display: 'grid',
  gridTemplateColumns: '70px 1fr',
  gap: 6,
  alignItems: 'baseline',
  borderBottom: `1px solid ${GOLD}`,
  padding: '7px 0',
} as const;

/** Magazine "entry submitted" screen, styled like the public Magazine page (MYK9-3369). */
export function MagazineEntryReceived({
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
}: MagazineEntryReceivedProps) {
  const navigate = useNavigate();
  useEffect(() => {
    ensureReceiptFontsLoaded();
  }, []);

  const kicker = registrationNumber
    ? `Submitted · ${formatConfirmationNumberLabel(registrationNumber)}`
    : 'Submitted';

  return (
    <div style={{ background: PAPER, color: INK, fontFamily: BODY }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: 16,
          background: GREEN,
          color: PAPER,
          borderBottom: `4px double ${GOLD}`,
        }}
      >
        <ClubEmblem className="h-10 w-10 shrink-0" logoUrl={logoUrl} clubName={clubName} />
        <span style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 19, lineHeight: 1.2 }}>
          {clubName}
        </span>
      </div>

      <div style={{ padding: '20px 22px' }}>
        <p
          style={{
            display: 'inline-block',
            margin: 0,
            fontWeight: 700,
            fontSize: 12,
            color: RUST_DEEP,
            borderBottom: `2px solid ${RUST}`,
            paddingBottom: 2,
          }}
        >
          {kicker}
        </p>
        <h2
          style={{
            margin: '10px 0',
            fontFamily: DISPLAY,
            fontWeight: 600,
            fontSize: 36,
            lineHeight: 1.1,
            color: GREEN,
          }}
        >
          Your entry is <span style={{ fontStyle: 'italic', color: RUST_DEEP }}>submitted</span>.
        </h2>

        <dl style={{ margin: 0, fontSize: 14, borderTop: `1px solid ${GOLD}` }}>
          {[
            ['Show', showName],
            ['Dates', dateRange],
          ].map(([term, value]) => (
            <div key={term} style={RULED_ROW}>
              <dt style={SERIF_ITALIC}>{term}</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{value}</dd>
            </div>
          ))}
        </dl>

        <div
          style={{
            background: PANEL,
            border: `1px solid ${GOLD}`,
            padding: '14px 16px',
            marginTop: 16,
          }}
        >
          <p style={{ ...SERIF_ITALIC, margin: 0 }}>{dogs.length > 1 ? 'The dogs' : 'The dog'}</p>
          {dogs.map(dog => (
            <Fragment key={dog.id}>
              <p
                style={{
                  margin: '2px 0 0',
                  fontFamily: DISPLAY,
                  fontWeight: 600,
                  fontSize: 22,
                  lineHeight: 1.25,
                  color: GREEN,
                }}
              >
                {dog.registeredName}
              </p>
              {dog.callName && (
                <p style={{ ...SERIF_ITALIC, fontSize: 15, color: INK, margin: 0 }}>
                  called &ldquo;{dog.callName}&rdquo;
                </p>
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
              borderTop: `1px solid ${GOLD}`,
              paddingTop: 8,
            }}
          >
            <span style={SERIF_ITALIC}>{totalLabel}</span>
            <span style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 30, color: RUST_DEEP }}>
              {totalFeesFormatted}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18 }}>
          {entryBlankActions ?? (
            <Button
              onClick={onPrintEntryBlank}
              disabled={!onPrintEntryBlank}
              style={{ ...BUTTON, background: RUST, color: '#fff', border: 'none' }}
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
                color: GREEN,
                border: `1.5px solid ${GREEN}`,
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
