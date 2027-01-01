/**
 * MYK9-3040: the order of checks for one upload. Everything that can refuse for free runs
 * before the reservation, and the reservation runs before the paid call.
 */
import type { PremiumExtraction } from '../_shared/premiumImport.ts';

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 30;

export type RefusalCode =
  | 'not_allowed'
  | 'bad_file'
  | 'file_too_large'
  | 'too_many_pages'
  | 'club_not_approved'
  | 'club_has_shows'
  | 'user_daily'
  | 'platform_daily'
  | 'club_total'
  | 'read_failed'
  | 'not_a_premium';

export class PremiumRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: RefusalCode
  ) {
    super(code);
  }
}

export interface ReadPremiumDeps {
  /** Club admin or secretary of this club, or a site admin, as the database judges it. */
  mayManageClub(clubId: string): Promise<boolean>;
  countPages(bytes: Uint8Array): Promise<number>;
  reserve(clubId: string): Promise<{ attemptId: string } | { refused: RefusalCode }>;
  readWithModel(pdfBase64: string): Promise<PremiumExtraction>;
  /** Only a successful reading counts toward the club's total; a failed one frees its place. */
  markFinished(attemptId: string, succeeded: boolean): Promise<void>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodePdf(pdfBase64: unknown): Uint8Array {
  if (typeof pdfBase64 !== 'string' || pdfBase64 === '') throw new PremiumRefusal(400, 'bad_file');
  if (pdfBase64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4) {
    throw new PremiumRefusal(413, 'file_too_large');
  }
  let binary: string;
  try {
    binary = atob(pdfBase64);
  } catch {
    throw new PremiumRefusal(400, 'bad_file');
  }
  if (binary.length > MAX_PDF_BYTES) throw new PremiumRefusal(413, 'file_too_large');
  if (!binary.startsWith('%PDF-')) throw new PremiumRefusal(400, 'bad_file');
  // A plain loop: Uint8Array.from would walk 10 MB through an iterator.
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function runReadPremium(
  input: { clubId: unknown; pdfBase64: unknown },
  deps: ReadPremiumDeps
): Promise<PremiumExtraction> {
  const { clubId, pdfBase64 } = input;
  if (typeof clubId !== 'string' || !UUID_RE.test(clubId)) {
    throw new PremiumRefusal(400, 'not_allowed');
  }
  if (!(await deps.mayManageClub(clubId))) throw new PremiumRefusal(403, 'not_allowed');

  const bytes = decodePdf(pdfBase64);
  let pages: number;
  try {
    pages = await deps.countPages(bytes);
  } catch {
    throw new PremiumRefusal(400, 'bad_file');
  }
  if (pages > MAX_PDF_PAGES) throw new PremiumRefusal(413, 'too_many_pages');

  const reservation = await deps.reserve(clubId);
  if ('refused' in reservation) throw new PremiumRefusal(429, reservation.refused);

  let extraction: PremiumExtraction;
  try {
    extraction = await deps.readWithModel(pdfBase64 as string);
  } catch (error) {
    console.error('extract-premium: model read failed', String(error));
    await deps.markFinished(reservation.attemptId, false);
    throw new PremiumRefusal(502, 'read_failed');
  }
  await deps.markFinished(reservation.attemptId, extraction.is_premium);
  if (!extraction.is_premium) throw new PremiumRefusal(422, 'not_a_premium');
  return extraction;
}
