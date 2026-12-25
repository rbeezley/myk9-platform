import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getOrganizationFormTemplateUrl } from '@/features/organization-forms/organizationFormTemplates';
import { hasShowForms, storeShowForms } from './officialFormStore';

const { trials } = vi.hoisted(() => ({ trials: { rows: [] as Array<{ registry_id: string }> } }));

vi.mock('@/services/replication', () => ({
  replicatedTrialsTable: { getTrialsByShow: vi.fn(async () => trials.rows) },
}));

const stored = new Map<string, Response>();
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

describe('officialFormStore', () => {
  beforeEach(() => {
    stored.clear();
    trials.rows = [{ registry_id: 'UKC' }];
    fetchMock.mockReset().mockImplementation(async () => new Response('%PDF-1.7'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => stored.get(url),
        put: async (url: string, response: Response) => void stored.set(url, response),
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
    fetchMock.mockImplementation(async () => new Response('<!doctype html>'));

    await storeShowForms('show-1');

    expect(stored.size).toBe(0);
    expect(await hasShowForms('show-1')).toBe(false);
  });

  it('leaves the device not ready, without throwing, when the download fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(storeShowForms('show-1')).resolves.toBeUndefined();
    expect(await hasShowForms('show-1')).toBe(false);
  });
});
