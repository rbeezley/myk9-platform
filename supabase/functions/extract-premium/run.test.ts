import { describe, expect, it, vi } from 'vitest';

import { parsePremiumExtraction } from '../_shared/premiumImport';
import { buildModelRequest, readPremiumWithModel } from './model';
import { MAX_PDF_BYTES, runReadPremium, type ReadPremiumDeps } from './run';

const clubId = '11111111-1111-4111-8111-111111111111';
const pdf = btoa('%PDF-1.7 premium');
const reading = parsePremiumExtraction({ is_premium: true });

function deps(overrides: Partial<ReadPremiumDeps> = {}): ReadPremiumDeps {
  return {
    mayManageClub: vi.fn(async () => true),
    countPages: vi.fn(async () => 8),
    reserve: vi.fn(async () => ({ attemptId: 'attempt-1' })),
    readWithModel: vi.fn(async () => reading),
    markFinished: vi.fn(async () => {}),
    ...overrides,
  };
}

const run = (d: ReadPremiumDeps, pdfBase64: unknown = pdf) =>
  runReadPremium({ clubId, pdfBase64 }, d);

describe('runReadPremium', () => {
  it('reads, then counts the success', async () => {
    const d = deps();
    await expect(run(d)).resolves.toBe(reading);
    expect(d.markFinished).toHaveBeenCalledWith('attempt-1', true);
  });

  it.each<[string, Partial<ReadPremiumDeps>, unknown, string]>([
    [
      'someone who does not manage the club',
      { mayManageClub: async () => false },
      pdf,
      'not_allowed',
    ],
    ['a file that is not a PDF', {}, btoa('PK zip'), 'bad_file'],
    ['a file over 10 MB', {}, 'A'.repeat(MAX_PDF_BYTES * 2), 'file_too_large'],
    [
      'a PDF that cannot be opened',
      { countPages: () => Promise.reject(new Error('locked')) },
      pdf,
      'bad_file',
    ],
    ['a PDF over 30 pages', { countPages: async () => 31 }, pdf, 'too_many_pages'],
  ])('refuses %s without spending a reading', async (_name, overrides, file, code) => {
    const d = deps(overrides);
    await expect(run(d, file)).rejects.toMatchObject({ code });
    expect(d.reserve).not.toHaveBeenCalled();
    expect(d.readWithModel).not.toHaveBeenCalled();
  });

  it('never calls the model when the reservation is refused', async () => {
    const d = deps({ reserve: async () => ({ refused: 'platform_daily' }) });
    await expect(run(d)).rejects.toMatchObject({ code: 'platform_daily', status: 429 });
    expect(d.readWithModel).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<ReadPremiumDeps>, string]>([
    ['a failed read', { readWithModel: () => Promise.reject(new Error('529')) }, 'read_failed'],
    [
      'a file that is not a premium',
      { readWithModel: async () => parsePremiumExtraction({}) },
      'not_a_premium',
    ],
  ])('does not count %s toward the club total', async (_name, overrides, code) => {
    const d = deps(overrides);
    await expect(run(d)).rejects.toMatchObject({ code });
    expect(d.markFinished).toHaveBeenCalledWith('attempt-1', false);
  });
});

describe('the model call', () => {
  const reply = (body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

  it('gives the model no tools and a fixed output shape', () => {
    const request = buildModelRequest(pdf);
    expect(request).not.toHaveProperty('tools');
    expect(request.output_config.format.type).toBe('json_schema');
  });

  it('parses a finished reply', async () => {
    const fetcher = reply({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: '{"is_premium":true,"club_name":"Test Club"}' }],
    });
    await expect(readPremiumWithModel(pdf, 'key', fetcher)).resolves.toMatchObject({
      is_premium: true,
      club_name: 'Test Club',
    });
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])(
    'rejects a reply that stopped with %s',
    async stop_reason => {
      const fetcher = reply({ stop_reason, content: [{ type: 'text', text: '{}' }] });
      await expect(readPremiumWithModel(pdf, 'key', fetcher)).rejects.toThrow(stop_reason);
    }
  );
});
