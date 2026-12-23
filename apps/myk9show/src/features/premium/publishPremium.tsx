import { pdf } from '@react-pdf/renderer';
import { supabase } from '@/services/database/supabaseClient';
import { AKCPremiumTemplate } from './pdf/AKCPremiumTemplate';
import { UKCPremiumTemplate } from './pdf/UKCPremiumTemplate';
import { ASCAPremiumTemplate } from './pdf/ASCAPremiumTemplate';
import type { GeneratedPremium } from '@/types/premium-types';
import { PHOTO_COVER_STYLES, resolvePdfCoverImageSrc } from './coverImageDataUrl';
import { classifyPremiumPublishError } from './premiumPublishErrors';
import { appendAkcEntryForm, premiumHasAkcEntryForm } from './akcEntryFormAppendix';

const BUCKET = 'premium-published';

export interface PublishPremiumOptions {
  inkSaver?: boolean;
  /** Stable for one publish attempt so an atomic commit can be retried. */
  artifactId?: string;
}

export interface StagedPremiumArtifact {
  path: string;
}

/**
 * Render the premium PDF in the browser and stage it in private Storage.
 * Database publication is deliberately performed by publishExperience's
 * atomic RPC after the complete snapshot has been built.
 *
 * Browser-side render avoids paying the LLM cost on every visitor request —
 * the edge function (which calls Anthropic) runs once per publish, not once
 * per page-load. Each staged artifact is immutable, so a failed republish
 * cannot replace the last-good committed bytes.
 */
export async function publishPremium(
  showId: string,
  premium: GeneratedPremium,
  opts?: PublishPremiumOptions
): Promise<StagedPremiumArtifact> {
  const inkSaver = opts?.inkSaver ?? false;
  const blob = await renderPremiumPdf(showId, premium, inkSaver);

  const artifactId = opts?.artifactId ?? crypto.randomUUID();
  const path = `${showId}/${artifactId}.pdf`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: 'application/pdf',
    upsert: false,
    cacheControl: '3600',
  });
  if (uploadError && !isAlreadyStagedError(uploadError)) {
    console.error('[premium-publish] PDF upload failed', { showId, path, error: uploadError });
    throw classifyPremiumPublishError(uploadError, 'pdf-upload');
  }
  if (uploadError) {
    console.info('[premium-publish] PDF artifact already staged; retrying its commit', {
      showId,
      path,
    });
  }

  return { path };
}

const PREMIUM_TEMPLATES = {
  AKC: AKCPremiumTemplate,
  UKC: UKCPremiumTemplate,
  ASCA: ASCAPremiumTemplate,
} as const;

export async function renderPremiumPdf(
  showId: string,
  premium: GeneratedPremium,
  inkSaver: boolean
): Promise<Blob> {
  const Template = PREMIUM_TEMPLATES[premium.org];
  try {
    const printable = await withLoadedCover(premium);
    const blob = await pdf(<Template premium={printable} inkSaver={inkSaver} />).toBlob();
    return premiumHasAkcEntryForm(premium) ? await appendAkcEntryForm(blob, premium) : blob;
  } catch (err) {
    console.error('[premium-publish] PDF render failed', {
      showId,
      style: premium.style,
      org: premium.org,
      inkSaver,
      error: err instanceof Error ? err.message : String(err),
    });
    throw classifyPremiumPublishError(err, 'pdf-render');
  }
}

/**
 * The cover photo as a data URL, so the covers judge it by what it holds: an upload is stored
 * as `cover.webp` whatever its format. A photo that will not load leaves the cover's artwork.
 */
async function withLoadedCover(premium: GeneratedPremium): Promise<GeneratedPremium> {
  const url = premium.supplemental?.coverImageUrl?.trim();
  if (!url || !PHOTO_COVER_STYLES.includes(premium.style)) return premium;
  const coverImageUrl = await resolvePdfCoverImageSrc(url);
  return { ...premium, supplemental: { ...premium.supplemental, coverImageUrl } };
}

function isAlreadyStagedError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '');
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : undefined;
  const statusCode =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode)
      : undefined;
  return (
    status === 409 ||
    statusCode === 409 ||
    /already exists|duplicate|already uploaded/i.test(message)
  );
}
