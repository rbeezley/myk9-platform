import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { ReportProps } from '@/lib/reports/types';
import { getAtShowUrl } from '@/utils/passcodes';
import { ReportBrand } from './ReportBrand';

// ─── Page 1: QR code + passcode ───────────────────────────────────────────

interface FlyerPage1Props {
  showName: string;
  clubName?: string | undefined;
  showDates?: string | undefined;
  /** Undefined when the code could not be read: the flyer then prints none. */
  exhibitorCode?: string | undefined;
  dayOfEntry?: ReportProps['dayOfEntry'] | undefined;
}

function FlyerPage1({ showName, clubName, showDates, exhibitorCode, dayOfEntry }: FlyerPage1Props) {
  const metaParts = [clubName, showDates].filter(Boolean);

  return (
    <div className="flyer-page">
      <div className="flyer-brand">
        <ReportBrand size="flyer" />
        <div className="flyer-brand-tagline">Powered by myK9Show</div>
      </div>

      <h1 className="flyer-show-title">{showName}</h1>
      {metaParts.length > 0 && <p className="flyer-show-meta">{metaParts.join(' · ')}</p>}

      <div className="flyer-qr-section">
        <div className="flyer-qr-block">
          <QRCodeSVG value={getAtShowUrl(exhibitorCode)} size={160} />
          <div className="flyer-qr-label">Scan to log in</div>
        </div>

        <div className="flyer-passcode-block">
          <div className="flyer-passcode-label">Exhibitor Passcode</div>
          {exhibitorCode ? (
            <>
              <div className="flyer-passcode-value">{exhibitorCode}</div>
              <div className="flyer-passcode-hint">
                Scan the QR code or visit <strong>myk9show.com/at-show</strong> and enter this
                passcode to open the show on any device.
              </div>
            </>
          ) : (
            <div className="flyer-passcode-hint">
              Ask the show secretary for the passcode. Scan the QR code or visit{' '}
              <strong>myk9show.com/at-show</strong> and enter it to open the show on any device.
            </div>
          )}
          <div className="flyer-passcode-url">myk9show.com/at-show</div>
        </div>
      </div>

      {dayOfEntry && (
        <div className="flyer-dayof">
          <div className="flyer-qr-block">
            <QRCodeSVG value={dayOfEntry.enterUrl} size={160} />
            <div className="flyer-qr-label">Scan to enter today</div>
          </div>
          <div>
            <h2 className="flyer-dayof-title">Not entered yet? Enter today.</h2>
            <p className="flyer-dayof-hint">
              Scan the QR code to open the entry form on your phone. Entries for this show close{' '}
              {dayOfEntry.closes ?? 'at the published closing time'}. After that, the form no longer
              takes entries.
            </p>
          </div>
        </div>
      )}

      <hr className="flyer-divider" />

      <div className="flyer-footer-note">
        Questions? Ask the show secretary. &mdash; myK9Show &middot; myk9show.com
      </div>
    </div>
  );
}

// ─── Page 2: Getting-started guide ────────────────────────────────────────

function FlyerPage2({ hasCode }: { hasCode: boolean }) {
  return (
    <div className="flyer-page">
      <div className="flyer-brand">
        <ReportBrand size="flyer" />
      </div>

      <h2 className="flyer-guide-heading">Getting Started at the Show</h2>
      <p className="flyer-guide-subheading">
        The free ringside experience for exhibitors — check in, track your scores, and stay in the
        loop.
      </p>

      <div className="flyer-guide-section">
        <div className="flyer-guide-section-title">What you can do</div>
        <ul className="flyer-guide-list">
          <li>View your run order and armband number</li>
          <li>Check yourself in at the gate</li>
          <li>See your scores and results as they&apos;re posted</li>
          <li>Track Q counts and title progress across shows</li>
          <li>View the class schedule and judge assignments</li>
        </ul>
      </div>

      <div className="flyer-guide-section">
        <div className="flyer-guide-section-title">How to get in</div>
        <ol className="flyer-guide-steps">
          <li>
            <span>
              Open <strong>myk9show.com/at-show</strong> on your phone or tablet (no download
              required)
            </span>
          </li>
          <li>
            <span>
              Enter the <strong>Exhibitor Passcode</strong>{' '}
              {hasCode ? 'shown on page 1' : 'from the show secretary'}
            </span>
          </li>
          <li>
            <span>Find your dog&apos;s name in the roster and tap to check in</span>
          </li>
          <li>
            <span>Scores and results update automatically as classes run</span>
          </li>
        </ol>
      </div>

      <div className="flyer-guide-section">
        <div className="flyer-guide-section-title">Tips</div>
        <ul className="flyer-guide-list">
          <li>Works on any smartphone, tablet, or laptop — no app store required</li>
          <li>Add it to your home screen for quick access throughout the day</li>
          <li>The passcode is unique to this show — keep it handy</li>
        </ul>
      </div>

      <div className="flyer-footer-note">myK9Show &middot; myk9show.com</div>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

export const ShowFlyerReport: React.FC<ReportProps> = ({
  showId,
  showName,
  clubName,
  showDates,
  dayOfEntry,
  exhibitorPasscode,
}) => {
  if (!showId) {
    return (
      <div className="report-page">
        <p style={{ color: '#888', textAlign: 'center', paddingTop: '2in' }}>
          Show ID is required to generate the flyer.
        </p>
      </div>
    );
  }

  return (
    <>
      <FlyerPage1
        showName={showName}
        clubName={clubName ?? undefined}
        showDates={showDates ?? undefined}
        exhibitorCode={exhibitorPasscode}
        dayOfEntry={dayOfEntry}
      />
      <FlyerPage2 hasCode={Boolean(exhibitorPasscode)} />
    </>
  );
};
