import { brandedEmail, brandedEmailButton } from '../brandedEmail.ts';
export interface PacketShowScope {
  id: string;
  clubId: string | null;
}

export interface PacketRoleScope {
  roleName: string | null;
  showId: string | null;
  clubId: string | null;
}

export interface PacketRecipientRole extends PacketRoleScope {
  email: string | null;
  activeClubMember: boolean;
}

export interface TrialPacketPayload {
  showId: string;
  snapshotId: string;
  storagePath: string;
  generatedAt: string;
  sha256: string;
  pageCount: number;
  byteSize: number;
  /**
   * The trial day this packet covers, when the show runs more than one.
   * Optional: older clients (and whole-show packets) omit it. Without it a
   * weekend's packets arrive as identical emails carrying opaque UUID links.
   */
  trialDate?: string;
}

const OPERATIONAL_ROLES = new Set(['secretary', 'trial_secretary', 'club_admin']);
const MIN_LINK_SECONDS = 7 * 24 * 60 * 60;
const MAX_LINK_SECONDS = 60 * 24 * 60 * 60;
const POST_SHOW_LINK_DAYS = 30;
/**
 * Shape only — deliberately NOT the RFC-4122 version/variant nibbles.
 *
 * The stricter form (`[1-5]` version, `[89ab]` variant) rejected every id this
 * project actually issues: `seed-demo.sql` mints `dededede-…` and `dec1a55e-…`,
 * so the one show on staging is `dededede-0000-0000-0000-000000000010` — version
 * nibble 0, variant 0. That made `deliver-trial-packet` answer 400 for the only
 * show anyone could test with, which is why `trial_packet_snapshots` has never
 * held a row. Postgres accepts any hex-shaped uuid; validating harder than the
 * column does buys nothing and cost the feature its entire test surface.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidShaped(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function payloadContainsRecipientFields(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const keys = new Set(Object.keys(body));
  return ['to', 'cc', 'recipients', 'recipientEmails', 'replyTo'].some(key => keys.has(key));
}

export function isValidTrialDate(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Round-trip the components. `Date.parse` NORMALISES an impossible date —
  // 2026-02-30 becomes March 2 rather than NaN — which would put a day that
  // never existed in the email subject and the download filename.
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function isValidTrialPacketPayload(body: TrialPacketPayload): boolean {
  return (
    UUID_PATTERN.test(body.showId) &&
    UUID_PATTERN.test(body.snapshotId) &&
    storagePathBelongsToSnapshot(body.storagePath, body.showId, body.snapshotId) &&
    Number.isFinite(Date.parse(body.generatedAt)) &&
    /^[a-f0-9]{64}$/.test(body.sha256) &&
    Number.isInteger(body.pageCount) &&
    body.pageCount > 0 &&
    Number.isInteger(body.byteSize) &&
    body.byteSize > 0 &&
    body.byteSize <= 20 * 1024 * 1024 &&
    // Optional, but if present it must be a canonical date: it reaches a
    // Content-Disposition header, and an unvalidated non-string turns a bad
    // request into a 500 inside the filename slugger.
    isValidTrialDate(body.trialDate)
  );
}

export function callerRoleAuthorizesPacket(role: PacketRoleScope, show: PacketShowScope): boolean {
  if (role.roleName === 'site_admin' || role.roleName === 'platform_admin') return true;
  if (!role.roleName || !OPERATIONAL_ROLES.has(role.roleName)) return false;
  return role.showId === show.id || (show.clubId !== null && role.clubId === show.clubId);
}

export function storagePathBelongsToSnapshot(
  storagePath: string,
  showId: string,
  snapshotId: string
): boolean {
  if (!showId || !snapshotId || showId.includes('/') || snapshotId.includes('/')) return false;
  return storagePath === `${showId}/${snapshotId}.pdf`;
}

export function resolvePacketRecipients(
  roles: PacketRecipientRole[],
  show: PacketShowScope
): string[] {
  const byNormalizedEmail = new Map<string, string>();
  for (const role of roles) {
    if (!role.roleName || !OPERATIONAL_ROLES.has(role.roleName)) continue;
    const directShowRole = role.showId === show.id;
    const currentClubRole =
      role.showId === null &&
      show.clubId !== null &&
      role.clubId === show.clubId &&
      role.activeClubMember;
    if (!directShowRole && !currentClubRole) continue;

    const email = role.email?.trim();
    if (!email || !email.includes('@')) continue;
    const normalized = email.toLowerCase();
    if (!byNormalizedEmail.has(normalized)) byNormalizedEmail.set(normalized, email);
  }
  return [...byNormalizedEmail.entries()]
    .sort(([emailA], [emailB]) => emailA.localeCompare(emailB))
    .map(([, email]) => email);
}

export function requirePacketRecipients(recipients: string[]): string[] {
  if (recipients.length === 0) {
    throw new Error('No current secretary or club administrator has an email address.');
  }
  return recipients;
}

export function resolveSignedLinkLifetimeSeconds(showEndDate: string, now = new Date()): number {
  const endOfShow = Date.parse(`${showEndDate}T23:59:59.999Z`);
  const target = Number.isFinite(endOfShow)
    ? endOfShow + POST_SHOW_LINK_DAYS * 24 * 60 * 60 * 1000
    : now.getTime() + MIN_LINK_SECONDS * 1000;
  const seconds = Math.ceil((target - now.getTime()) / 1000);
  return Math.min(MAX_LINK_SECONDS, Math.max(MIN_LINK_SECONDS, seconds));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * What the recipient's browser saves the PDF as.
 *
 * The storage object is `<showId>/<snapshotId>.pdf`, so without a download
 * name every day's packet lands in Downloads as the same opaque UUID and the
 * per-day split buys nothing once the file leaves the mail (MYK9-228).
 *
 * Sanitised hard: this value becomes a Content-Disposition header.
 */
export function buildPacketDownloadFilename(input: {
  showName: string;
  trialDate?: string | undefined;
  generatedAt: string;
}): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  const show = slug(input.showName) || 'show';
  const day = slug(input.trialDate ?? input.generatedAt.slice(0, 10)) || 'packet';
  return `${show}-${day}-before-trial-packet.pdf`;
}

export function buildTrialPacketEmailHtml(input: {
  showName: string;
  generatedAt: string;
  signedUrl: string;
  expiresAt: string;
  trialDate?: string | undefined;
}): string {
  const showName = escapeHtml(input.showName);
  const generatedAt = escapeHtml(input.generatedAt);
  const expiresAt = escapeHtml(input.expiresAt);
  const signedUrl = escapeHtml(input.signedUrl);
  return brandedEmail({
    title: `${showName} before-trial packet${
      input.trialDate ? ` — ${escapeHtml(input.trialDate)}` : ''
    }`,
    preview: `Print the before-trial packet for ${showName}${
      input.trialDate ? ` (${escapeHtml(input.trialDate)})` : ''
    } and keep it in the trial box.`,
    body: `<div style="border:2px solid #991b1b;background:#fef2f2;padding:16px;margin:18px 0">
      <strong style="font-size:18px;color:#7f1d1d">PRINT IT AND PUT IT IN THE TRIAL BOX.</strong>
      <p style="margin-bottom:0">A PDF in email is not the final emergency fallback. The printed packet is.</p>
    </div>
    <p>This is a <strong>snapshot, not live data</strong>, generated ${generatedAt}.</p>${
      input.trialDate
        ? `\n    <p>This packet covers <strong>${escapeHtml(input.trialDate)}</strong> only. Each trial day has its own packet — print them separately and keep them apart.</p>`
        : ''
    }
    ${brandedEmailButton(signedUrl, 'Open and print the before-trial packet')}
    <p>The private link opens without a myK9 session and expires ${expiresAt}. Do not forward it outside the show team.</p>
    <p>After printing, use the existing <strong>Mark printed</strong> action in myK9 so the show team knows the paper is physically ready.</p>`,
  });
}
