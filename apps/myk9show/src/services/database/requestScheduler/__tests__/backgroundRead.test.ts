import { describe, expect, it, vi } from 'vitest';
import { asBackgroundRead, asLeadRead, asTelemetryRead } from '../backgroundRead';
import { classifyRequest, PRIORITY_HEADER } from '../requestClass';

describe('tagging a read', () => {
  it('sets the scheduler header on a builder that supports it', () => {
    const builder = { setHeader: vi.fn(() => builder) };
    expect(asBackgroundRead(builder)).toBe(builder);
    expect(builder.setHeader).toHaveBeenCalledWith(PRIORITY_HEADER, 'background');
    asTelemetryRead(builder);
    expect(builder.setHeader).toHaveBeenLastCalledWith(PRIORITY_HEADER, 'telemetry');
  });

  it('tags a lead read, and leaves the query alone when it is not one', () => {
    const builder = { setHeader: vi.fn(() => builder) };
    asLeadRead(builder, false);
    expect(builder.setHeader).not.toHaveBeenCalled();
    asLeadRead(builder);
    expect(builder.setHeader).toHaveBeenCalledWith(PRIORITY_HEADER, 'first');
  });

  it('passes a builder without setHeader through untouched', () => {
    const plain = { select: () => 1 };
    expect(asBackgroundRead(plain)).toBe(plain);
  });

  it('the scheduler reads the tag as the class and strips it before dispatch', () => {
    const url = 'https://x.supabase.co/rest/v1/dogs?select=*';
    const classified = classifyRequest(url, { headers: { [PRIORITY_HEADER]: 'background' } });
    expect(classified.cls).toBe('background');
    expect(new Headers(classified.init?.headers).has(PRIORITY_HEADER)).toBe(false);
  });

  it('a tag cannot turn a write into a queued read', () => {
    const url = 'https://x.supabase.co/rest/v1/entries';
    const classified = classifyRequest(url, {
      method: 'PATCH',
      headers: { [PRIORITY_HEADER]: 'telemetry' },
    });
    expect(classified.cls).toBe('critical');
  });
});
