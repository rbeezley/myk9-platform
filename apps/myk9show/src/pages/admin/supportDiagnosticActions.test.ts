import { describe, expect, it } from 'vitest';
import { buildSupportInvestigationModel } from './supportDiagnosticActions';
import type { SupportTicket } from '@/features/support/supportTickets';

function ticket(overrides: Partial<SupportTicket> = {}): SupportTicket {
  return {
    id: 'ticket-1',
    ownerId: 'owner-1',
    subject: 'Can not access the show',
    status: 'open',
    isShowDayPriority: false,
    showId: 'show-1',
    createdAt: '2026-07-06T12:00:00.000Z',
    updatedAt: '2026-07-06T12:00:00.000Z',
    diagnostics: {
      user: { authUserId: 'auth-1', databaseUserId: 'db-1', role: 'secretary' },
      route: '/shows/show-1',
      context: { showId: 'show-1', trialId: 'trial-1', entryId: 'entry-1' },
      app: { version: '1.0.0', capturedAt: '2026-07-06T12:00:00.000Z' },
      connectivity: {
        online: true,
        replication: {
          status: 'synced',
          lastSyncAt: null,
          queueSize: 0,
          conflictCount: 0,
          errorCount: 0,
          watermark: null,
        },
      },
      clientErrors: [],
    },
    ...overrides,
  };
}

describe('buildSupportInvestigationModel', () => {
  it('maps recognized route and entity diagnostics to existing surfaces', () => {
    const model = buildSupportInvestigationModel(ticket());

    expect(model.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'reported-route', href: '/shows/show-1' }),
        expect.objectContaining({ id: 'show-workbench', href: '/shows/show-1' }),
        expect.objectContaining({ id: 'trial-detail', href: '/shows/show-1?anchor=trial-1' }),
        expect.objectContaining({ id: 'entry-management', href: '/shows/show-1/entries' }),
        expect.objectContaining({
          id: 'user-roles',
          href: '/admin/users?userId=owner-1',
        }),
      ])
    );
    expect(model.nextChecks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'permissions-users',
          href: '/admin/users?userId=owner-1',
        }),
      ])
    );
  });

  it('routes sync issues to the health next check without inventing a monitoring surface', () => {
    const model = buildSupportInvestigationModel(
      ticket({
        diagnostics: {
          ...ticket().diagnostics,
          connectivity: {
            online: false,
            replication: {
              status: 'stalled',
              lastSyncAt: null,
              queueSize: 2,
              conflictCount: 1,
              errorCount: 1,
              watermark: null,
            },
          },
        },
      })
    );

    expect(model.actions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ href: '/admin/sync' })])
    );
    expect(model.nextChecks).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'health', href: '/admin/health' })])
    );
  });

  it('routes deleted or missing data clues to deleted items', () => {
    const model = buildSupportInvestigationModel(
      ticket({
        subject: 'Entry is missing after delete',
        diagnostics: {
          ...ticket().diagnostics,
          clientErrors: [
            {
              message: 'entry not found',
              source: 'entry-load',
              timestamp: '2026-07-06T12:00:00.000Z',
            },
          ],
        },
      })
    );

    expect(model.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'deleted-items', href: '/admin/deleted-items' }),
      ])
    );
  });

  it('does not invent a link for unsafe reported routes', () => {
    const model = buildSupportInvestigationModel(
      ticket({
        diagnostics: {
          ...ticket().diagnostics,
          route: 'javascript:alert(1)',
          context: { showId: null, trialId: null, entryId: null },
          user: { authUserId: null, databaseUserId: null, role: null },
        },
        showId: null,
        subject: 'Question',
      })
    );

    expect(model.actions.some(action => action.id === 'reported-route')).toBe(false);
    expect(model.escalationText).toContain('"ticketId": "ticket-1"');
  });

  it('does not link to retired admin routes from ticket diagnostics', () => {
    const model = buildSupportInvestigationModel(
      ticket({
        diagnostics: {
          ...ticket().diagnostics,
          route: '/admin/sync',
          context: { showId: null, trialId: null, entryId: null },
          user: { authUserId: null, databaseUserId: null, role: null },
        },
        showId: null,
        subject: 'Sync monitoring page is unavailable',
      })
    );

    expect(model.actions.some(action => action.id === 'reported-route')).toBe(false);
    expect(model.nextChecks).toEqual(
      expect.arrayContaining([expect.objectContaining({ href: '/admin/health' })])
    );
  });

  it('opens the owner on user access when the diagnostics name someone else', () => {
    const model = buildSupportInvestigationModel(
      ticket({ ownerName: 'Jane Exhibitor', ownerPersonId: 'person-9' })
    );

    expect(model.actions).toContainEqual(
      expect.objectContaining({
        id: 'user-roles',
        label: 'Open user access for Jane Exhibitor',
        href: '/admin/users?userId=person-9',
      })
    );
    expect(model.nextChecks).toContainEqual(
      expect.objectContaining({
        id: 'permissions-users',
        href: '/admin/users?userId=person-9',
      })
    );
  });

  it('opens the sender by auth id, never the diagnostics user, when she has no person record', () => {
    const model = buildSupportInvestigationModel(ticket({ ownerName: 'Jane Exhibitor' }));

    expect(model.actions).toContainEqual(
      expect.objectContaining({
        id: 'user-roles',
        label: 'Open user access for Jane Exhibitor',
        href: '/admin/users?userId=owner-1',
      })
    );
    expect(model.nextChecks).toContainEqual(
      expect.objectContaining({ id: 'permissions-users', href: '/admin/users?userId=owner-1' })
    );
  });

  it('opens the sender summary (MYK9-2400) by person id, or by auth id without a person record', () => {
    const withPerson = buildSupportInvestigationModel(
      ticket({ ownerName: 'Jane Exhibitor', ownerPersonId: 'person-9' })
    );
    expect(withPerson.actions).toContainEqual(
      expect.objectContaining({
        id: 'person-summary',
        label: "Open Jane Exhibitor's summary",
        href: '/admin/users?userId=person-9&panel=summary',
      })
    );

    const withoutPerson = buildSupportInvestigationModel(ticket());
    expect(withoutPerson.actions).toContainEqual(
      expect.objectContaining({
        id: 'person-summary',
        label: 'Open sender summary',
        href: '/admin/users?userId=owner-1&panel=summary',
      })
    );
  });
});
