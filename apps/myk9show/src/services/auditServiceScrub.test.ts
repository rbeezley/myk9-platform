// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditService } from '@/services/AuditService';
import { AuditAction } from '@/types/audit-types';
import { scrubStoredAuditEntries } from '@/services/error/scrubUrl';

// MYK9-2967: audit entries kept on the device hold the route only.
const stored = () => localStorage.getItem('auditEntries') ?? '';

describe('audit entries exclude sign-in link data', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(
      {},
      '',
      '/auth/callback?token_hash=SECRET-TOKEN#access_token=SECRET-FRAG'
    );
    Object.defineProperty(document, 'referrer', {
      value: 'https://myk9show.test/auth/callback?token_hash=SECRET-REFERRER',
      configurable: true,
    });
  });

  it('stores the route and no referrer for a new entry', async () => {
    await new AuditService({ enableConsoleLogging: false }).log({
      action: AuditAction.UPDATE,
      entityType: 'entry',
      entityId: 'e1',
    });
    expect(stored()).toContain('/auth/callback');
    expect(stored()).not.toContain('SECRET');
    expect(stored()).not.toContain('referrer');
  });

  it('cleans stored entries without dropping them', () => {
    localStorage.setItem(
      'auditEntries',
      JSON.stringify([
        {
          id: 'a1',
          action: 'update',
          timestamp: '2026-01-01T00:00:00.000Z',
          metadata: {
            note: 'kept',
            url: 'https://myk9show.test/auth/callback?token_hash=SECRET-TOKEN',
            referrer: 'https://myk9show.test/auth/callback?token_hash=SECRET-REFERRER',
          },
        },
        { id: 'a2', action: 'create', timestamp: '2026-01-01T00:00:01.000Z' },
      ])
    );
    scrubStoredAuditEntries(localStorage);
    const entries = JSON.parse(stored()) as Array<{
      id: string;
      metadata?: Record<string, unknown>;
    }>;
    expect(entries.map(e => e.id)).toEqual(['a1', 'a2']);
    expect(entries[0]?.metadata).toEqual({
      note: 'kept',
      url: 'https://myk9show.test/auth/callback',
    });
    expect(stored()).not.toContain('SECRET');
  });
});
