import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getOrganizationFormTemplateUrl } from '@/features/organization-forms/organizationFormTemplates';
import { hasShowForms, SHOW_FORMS_STORED_EVENT, storeShowForms } from './officialFormStore';

const { trials } = vi.hoisted(() => ({ trials: { rows: [] as Array<{ registry_id: string }> } }));

vi.mock('@/services/replication', () => ({
  replicatedTrialsTable: { getTrialsByShow: vi.fn(async () => trials.rows) },
}));

const stored = new Map<string, Response>();
const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const pdf = () => new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } });
const page = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });

describe('officialFormStore', () => {
  beforeEach(() => {
    stored.clear();
    trials.rows = [{ registry_id: 'UKC' }];
    fetchMock.mockReset().mockImplementation(async () => pdf());
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => stored.get(url),
        put: async (url: string, response: Response) => void stored.set(url, response),
        delete: async (url: string) => stored.delete(url),
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores the blank forms of the show's registry, and only those", async () => {
    expect(await hasShowForms('show-1')).toBe(false);

    await storeShowForms('show-1');

    expect(await hasShowForms('show-1')).toBe(true);
    expect(stored.has(getOrganizationFormTemplateUrl('ukc-nosework-trial-report'))).toBe(true);
    expect(stored.has(getOrganizationFormTemplateUrl('akc-scent-work-entry-form'))).toBe(false);
  });

  it('downloads nothing it already holds', async () => {
    await storeShowForms('show-1');
    fetchMock.mockClear();

    await storeShowForms('show-1');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not store a page answered in place of a form', async () => {
    fetchMock.mockImplementation(async () => page());

    await storeShowForms('show-1');

    expect(stored.size).toBe(0);
    expect(await hasShowForms('show-1')).toBe(false);
  });

  it('replaces a page an older service worker stored as a form', async () => {
    const url = getOrganizationFormTemplateUrl('ukc-nosework-trial-report');
    await storeShowForms('show-1');
    stored.set(url, page());
    expect(await hasShowForms('show-1')).toBe(false);

    await storeShowForms('show-1');

    expect(await hasShowForms('show-1')).toBe(true);
  });

  it('tells every readiness check to look again once the download ends', async () => {
    const listener = vi.fn();
    window.addEventListener(SHOW_FORMS_STORED_EVENT, listener);

    await storeShowForms('show-1');

    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(SHOW_FORMS_STORED_EVENT, listener);
  });

  it('counts a cache that cannot be read as holding nothing', async () => {
    vi.stubGlobal('caches', {
      open: async () => {
        throw new Error('SecurityError');
      },
    });

    expect(await hasShowForms('show-1')).toBe(false);
  });

  it('leaves the device not ready, without throwing, when the download fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(storeShowForms('show-1')).resolves.toBeUndefined();
    expect(await hasShowForms('show-1')).toBe(false);
  });
});
