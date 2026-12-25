/**
 * The blank registry forms a show's paperwork is built on, stored on this device (MYK9-3534).
 *
 * They are not part of the install (MYK9-1356), so "Save for show day" stores them for the show's
 * registries. sw-custom.ts answers every later fetch of one from the same cache.
 */
import { getTrialRegistry } from '@/features/registries';
import { timeoutSignal } from '@/lib/abortSignals';
import { logger } from '@/services/LoggingService';
import { replicatedTrialsTable } from '@/services/replication';
import { FORM_TEMPLATE_CACHE, isFormPdf } from './formTemplateCache';

/** Every blank form of the registries this show's trials run under. */
async function showFormUrls(showId: string): Promise<string[]> {
  const trials = await replicatedTrialsTable.getTrialsByShow(showId);
  const registries = new Set<string>(trials.map(trial => getTrialRegistry(trial).id));
  // Loaded here so the form field lists stay out of the app shell.
  const { ORGANIZATION_FORM_TEMPLATES, getOrganizationFormTemplateUrl } =
    await import('@/features/organization-forms/organizationFormTemplates');
  return ORGANIZATION_FORM_TEMPLATES.filter(form => registries.has(form.registry)).map(form =>
    getOrganizationFormTemplateUrl(form.id)
  );
}

/** Fired on `window` after a download attempt, so every readiness check reads the cache again. */
export const SHOW_FORMS_STORED_EVENT = 'myk9:show-forms-stored';

/** Venue wifi that connects but carries nothing must not hold "Saving to this device" for ever. */
const DOWNLOAD_TIMEOUT_MS = 60_000;

/**
 * Are all of the show's blank forms on this device? A browser without Cache Storage has no offline
 * install either, so there is nothing to wait for. A cache that cannot be read holds nothing.
 */
export async function hasShowForms(showId: string): Promise<boolean> {
  if (typeof caches === 'undefined') return true;
  const urls = await showFormUrls(showId);
  try {
    const cache = await caches.open(FORM_TEMPLATE_CACHE);
    const stored = await Promise.all(urls.map(url => cache.match(url)));
    return stored.every(response => response !== undefined && isFormPdf(response));
  } catch {
    return false;
  }
}

/**
 * Download the forms this device does not hold yet. Never throws: `hasShowForms` is the verdict,
 * so a failed download simply leaves the device not ready.
 */
export async function storeShowForms(showId: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const urls = await showFormUrls(showId);
    const cache = await caches.open(FORM_TEMPLATE_CACHE);
    await Promise.all(
      urls.map(async url => {
        const held = await cache.match(url);
        if (held && isFormPdf(held)) return;
        // Drop a bad copy first: the service worker would answer the fetch with it.
        if (held) await cache.delete(url);
        const response = await fetch(url, { signal: timeoutSignal(DOWNLOAD_TIMEOUT_MS) });
        if (isFormPdf(response)) await cache.put(url, response);
      })
    );
  } catch (error) {
    logger.warn('Could not save the official forms for offline use', 'app', {
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    window.dispatchEvent(new Event(SHOW_FORMS_STORED_EVENT));
  }
}
