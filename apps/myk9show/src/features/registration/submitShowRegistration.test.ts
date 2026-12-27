import { describe, expect, it, vi } from 'vitest';
import { submitShowRegistration } from './submitShowRegistration';
import type { SubmitShowRegistrationParams } from './submitShowRegistration';
import { fromAny } from '@total-typescript/shoehorn';

function makeParams(
  overrides: Partial<SubmitShowRegistrationParams> = {}
): SubmitShowRegistrationParams {
  return {
    showId: 'show-1',
    userId: 'user-1',
    registrationId: 'local-reg-1',
    ownerResolution: { ok: true, ownerId: 'owner-1' },
    paymentMethod: 'check',
    paymentDetails: { paymentReference: 'check-1' },
    classSelections: [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
      },
    ],
    handlerAssignments: {
      'dog-1|class-1': { handlerId: 'handler-1', handlerName: 'Pat Handler', isOwner: false },
    },
    classes: [{ id: 'class-1' }],
    showFeeInfo: {
      preEntryFee: '25',
      dayOfShowFee: '30',
      startDate: '2026-05-01',
    },
    submissionSource: 'organizer',
    canRecordDeskPayment: true,
    deps: {
      submitRegistration: vi.fn().mockResolvedValue(undefined),
      createShowRegistration: vi.fn().mockResolvedValue({
        data: { id: 'db-reg-2', confirmationNumber: 'MK9-000002' },
        error: null,
      }),
      submitShowEntries: vi.fn().mockResolvedValue({
        entries: [{ entryId: 'entry-1', dogId: 'dog-1' }],
        outcomes: [
          {
            dogId: 'dog-1',
            classId: 'class-1',
            outcome: 'created',
            entryId: 'entry-1',
            waitlistEntryId: null,
            waitlistPosition: null,
            feeCents: 3000,
            capacityOverride: false,
          },
        ],
        registrationId: 'db-reg-1',
        submissionId: 'submission-1',
      }),
      leaveWaitlistOnceEntered: vi.fn().mockResolvedValue(0),
      claimNextArmband: vi.fn().mockResolvedValue({ armband: '101' }),
      createSubmissionId: () => 'submission-1',
    },
    ...overrides,
  };
}

describe('submitShowRegistration', () => {
  // MYK9-567: the handler name the exhibitor typed is printed on the check-in
  // sheet, the running order, the catalog and the registry entry form. Pin the
  // value at the RPC boundary so a future "normalise the name" helper cannot
  // quietly collapse the space the input fix restored.
  it('passes the handler name to submitShowEntries with its spaces intact', async () => {
    const params = makeParams({
      handlerAssignments: {
        'dog-1|class-1': {
          handlerId: 'handler-1',
          handlerName: "Mary-Jane O'Brien",
          isOwner: false,
        },
      },
    });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [expect.objectContaining({ handlerName: "Mary-Jane O'Brien" })],
      })
    );
  });

  it('sends a null handler name, with the id kept, for the Owner placeholder (MYK9-2753)', async () => {
    const params = makeParams({
      handlerAssignments: {
        'dog-1|class-1': { handlerId: 'owner-1', handlerName: 'Owner', isOwner: true },
      },
    });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [expect.objectContaining({ handlerId: 'owner-1', handlerName: null })],
      })
    );
  });

  it('throws when called without a payment method', async () => {
    const params = makeParams({ paymentMethod: undefined });

    await expect(submitShowRegistration(params)).rejects.toThrow(
      'Payment method is required to submit show registration'
    );

    expect(params.deps.submitRegistration).not.toHaveBeenCalled();
    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
  });

  it('throws when an exhibitor submit is called with credit_card (that goes through the cart)', async () => {
    const params = makeParams({ paymentMethod: 'credit_card', submissionSource: 'self_service' });

    await expect(submitShowRegistration(params)).rejects.toThrow(
      'Invariant: submitShowRegistration called with credit_card payment method'
    );

    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
  });

  // MYK9-2931: a secretary's card entry is filed pending, the card taken by payment link after.
  // `credit_card` is the wizard's choice, never a stored method: entries_payment_method_check
  // refuses it, and the Stripe webhook sets `online` once the card is charged (Codex P1, PR 5115).
  it('files a staff card entry pending with no stored method and no money', async () => {
    const params = makeParams({ paymentMethod: 'credit_card', submissionSource: 'organizer' });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMethod: null,
        entries: [expect.objectContaining({ paymentMethod: null })],
      })
    );
    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.not.objectContaining({ payment: expect.anything() })
    );
  });

  it('skips armband assignment for exhibitor self-entries (canAssignArmbands=false)', async () => {
    // Exhibitors are not authorized for the staff-only assign_armband RPC; the
    // submit flow must not call it (otherwise every self-entry fires a 400).
    const params = makeParams({ canAssignArmbands: false });

    const result = await submitShowRegistration(params);

    // Entries still submit; only the armband claim is skipped.
    expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
    expect(params.deps.claimNextArmband).not.toHaveBeenCalled();
    expect(result).toEqual({
      aborted: false,
      registrationNumber: 'MK9-000002',
      dbRegistrationId: 'db-reg-2',
      armbandAssignments: [],
      armbandFailures: [],
      createdEntryOutcomes: [expect.objectContaining({ entryId: 'entry-1' })],
    });
  });

  it('passes the selected non-card payment method through the entry payload', async () => {
    const params = makeParams({ paymentMethod: 'check' });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMethod: 'check',
        entries: [
          expect.objectContaining({
            dogId: 'dog-1',
            classId: 'class-1',
            paymentMethod: 'check',
          }),
        ],
      })
    );
  });

  it('passes the selected handler id and name through the entry payload', async () => {
    const params = makeParams({
      handlerAssignments: {
        'dog-1|class-1': {
          handlerId: 'handler-grace',
          handlerName: 'Grace Hollis',
          isOwner: false,
        },
      },
    });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [
          expect.objectContaining({
            dogId: 'dog-1',
            classId: 'class-1',
            handlerId: 'handler-grace',
            handlerName: 'Grace Hollis',
          }),
        ],
      })
    );
  });

  describe('Secretary Payment (Already Received) names cash or check (MYK9-677)', () => {
    it('sends the received payment in the single submit call, with no second ledger step', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: {
          paymentReference: 'receipt-100',
          paymentDate: '2026-07-07',
          receivedMethod: 'check',
        },
        classes: [{ id: 'class-1' }],
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentMethod: 'check',
          entries: [expect.objectContaining({ paymentMethod: 'check' })],
          payment: {
            method: 'check',
            receivedOn: '2026-07-07',
            reference: 'receipt-100',
            note: null,
          },
        })
      );
      // MYK9-1634: the follow-up enrollment write carries only the payment
      // details; the total, status and paid amount are the database's.
      expect(params.deps.createShowRegistration).toHaveBeenNthCalledWith(
        2,
        'show-1',
        'owner-1',
        expect.objectContaining({ paymentReference: 'receipt-100', paymentDate: '2026-07-07' })
      );
    });

    it('leaves the received date to the server (today on the show calendar) when none was typed', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: { receivedMethod: 'cash' },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: {
            method: 'cash',
            receivedOn: null,
            reference: null,
            note: null,
          },
        })
      );
    });

    it('refuses money received with no method before writing anything', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: { paymentReference: 'receipt-100' },
      });

      await expect(submitShowRegistration(params)).rejects.toThrow(
        'Choose whether the payment was received as cash or check.'
      );

      expect(params.deps.submitRegistration).not.toHaveBeenCalled();
      expect(params.deps.createShowRegistration).not.toHaveBeenCalled();
      expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
    });

    describe('MYK9-3666: a class staff put on the waitlist', () => {
      const waiting = {
        dogId: 'dog-1',
        classId: 'class-2',
        outcome: 'waitlisted' as const,
        entryId: null,
        waitlistEntryId: 'wait-1',
        waitlistPosition: 1,
        feeCents: 0,
        capacityOverride: false,
        denialReason: null,
      };
      const withWaitlist = (own: { classId: string }[]) => {
        const params = makeParams({ paymentMethod: 'secretary_paid', paymentDetails: {} });
        params.paymentDetails = { receivedMethod: 'cash' } as never;
        params.classes = [{ id: 'class-1' }, { id: 'class-2' }];
        params.classSelections = [
          {
            ...params.classSelections[0]!,
            selectedClasses: [...own, { classId: 'class-2', fullClassChoice: 'waitlist' }],
          },
        ];
        params.deps.joinPaperWaitlists = vi.fn().mockResolvedValue([waiting]);
        return params;
      };

      it('takes a dog staff entered off that waitlist, and reports one it could not', async () => {
        const params = withWaitlist([{ classId: 'class-1' }]);
        params.deps.leaveWaitlistOnceEntered = vi.fn().mockResolvedValue(1);
        const result = await submitShowRegistration(params);

        expect(params.deps.leaveWaitlistOnceEntered).toHaveBeenCalledWith([
          expect.objectContaining({ dogId: 'dog-1', classId: 'class-1', outcome: 'created' }),
        ]);
        expect(result).toMatchObject({ waitlistNotCleared: 1 });
      });

      it('is never sent with the entries the money pays for', async () => {
        const params = withWaitlist([{ classId: 'class-1' }]);
        const result = await submitShowRegistration(params);

        const sent = vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0];
        expect(sent.entries.map(entry => entry.classId)).toEqual(['class-1']);
        expect(sent.payment?.method).toBe('cash');
        expect(params.deps.joinPaperWaitlists).toHaveBeenCalledWith([
          expect.objectContaining({ dogId: 'dog-1', classId: 'class-2' }),
        ]);
        expect(result).toMatchObject({
          entryOutcomes: [{ classId: 'class-1', outcome: 'created' }, waiting],
        });
      });

      it('alone, sends no entry and claims no armband', async () => {
        const params = withWaitlist([]);
        const result = await submitShowRegistration(params);

        expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
        expect(params.deps.claimNextArmband).not.toHaveBeenCalled();
        expect(result).toMatchObject({ entryOutcomes: [waiting] });
        expect(result).not.toHaveProperty('createdEntryOutcomes');
      });
    });

    it('sends no payment for a $0 entry and keeps the secretary_paid label', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: {},
        classes: [{ id: 'class-1', entryFee: 0 }],
        showFeeInfo: { preEntryFee: '0', dayOfShowFee: '0', startDate: '2026-05-01' },
      });

      await submitShowRegistration(params);

      const call = vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0];
      expect(call.paymentMethod).toBe('secretary_paid');
      expect(call).not.toHaveProperty('payment');
    });

    it('MYK9-3131: a club or group payment is recorded as the cash or check it came as', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        // The wizard's snapshot always carries the blank receipt field.
        paymentDetails: {
          groupReference: 'Club batch 7',
          paymentReference: '',
          receivedMethod: 'check',
        },
        classes: [{ id: 'class-1' }],
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentMethod: 'check',
          entries: [expect.objectContaining({ paymentMethod: 'check' })],
          payment: {
            method: 'check',
            receivedOn: null,
            reference: null,
            note: 'Club or group reference: Club batch 7',
          },
        })
      );
    });

    it('MYK9-3140: a club or group payment with no reference sends no note', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        paymentDetails: { groupReference: '  ', receivedMethod: 'cash' },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: { method: 'cash', receivedOn: null, reference: null, note: null },
        })
      );
    });

    it('MYK9-3131: a receipt number left behind by another choice is not filed on a group payment', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        paymentDetails: {
          groupReference: 'Club batch 7',
          paymentReference: '4411',
          receivedMethod: 'check',
        },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: {
            method: 'check',
            receivedOn: null,
            reference: null,
            note: 'Club or group reference: Club batch 7',
          },
        })
      );
    });

    it('MYK9-3131: a group reference left over from another choice is not filed on cash received', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: {
          groupReference: 'Club batch 7',
          paymentReference: '',
          receivedMethod: 'cash',
        },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: {
            method: 'cash',
            receivedOn: null,
            reference: null,
            note: null,
          },
        })
      );
    });

    it('MYK9-3131: a date left behind by "Cash or check received" is not filed on a group payment', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        paymentDetails: {
          groupReference: 'Club batch 7',
          paymentDate: '2026-11-02',
          receivedMethod: 'check',
        },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: {
            method: 'check',
            receivedOn: null,
            reference: null,
            note: 'Club or group reference: Club batch 7',
          },
        })
      );
    });

    it('MYK9-3131: a pay-at-show check number left behind is not filed on cash received', async () => {
      const params = makeParams({
        paymentMethod: 'secretary_paid',
        paymentDetails: {
          checkNumber: '1042',
          paymentReference: '',
          paymentDate: '2026-11-02',
          receivedMethod: 'cash',
        },
      });

      await submitShowRegistration(params);

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          payment: {
            method: 'cash',
            receivedOn: '2026-11-02',
            reference: null,
            note: null,
          },
        })
      );
    });

    it('MYK9-3131: refuses a club or group payment with no cash or check before writing anything', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        paymentDetails: { groupReference: 'Club batch 7' },
      });

      await expect(submitShowRegistration(params)).rejects.toThrow(
        'Choose whether the payment was received as cash or check.'
      );

      expect(params.deps.submitRegistration).not.toHaveBeenCalled();
      expect(params.deps.createShowRegistration).not.toHaveBeenCalled();
      expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
    });

    it('MYK9-3131: a $0 club or group entry needs no method and records no payment', async () => {
      const params = makeParams({
        paymentMethod: 'group_payment',
        paymentDetails: {},
        classes: [{ id: 'class-1', entryFee: 0 }],
        showFeeInfo: { preEntryFee: '0', dayOfShowFee: '0', startDate: '2026-05-01' },
      });

      await submitShowRegistration(params);

      const call = vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0];
      expect(call.paymentMethod).toBe('group_payment');
      expect(call).not.toHaveProperty('payment');
    });

    it('sends no payment for any other method, so other callers are unchanged', async () => {
      const params = makeParams({ paymentMethod: 'check' });

      await submitShowRegistration(params);

      expect(vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0]).not.toHaveProperty(
        'payment'
      );
    });
  });

  it('does not persist enrollment payment totals when entry submission fails', async () => {
    const params = makeParams({
      paymentMethod: 'secretary_paid',
      paymentDetails: {
        paymentReference: 'receipt-100',
        paymentDate: '2026-07-07',
        receivedMethod: 'check',
      },
    });
    vi.mocked(params.deps.submitShowEntries!).mockRejectedValue(new Error('fee mismatch'));

    await expect(submitShowRegistration(params)).rejects.toThrow('fee mismatch');

    expect(params.deps.createShowRegistration).toHaveBeenCalledTimes(1);
    expect(params.deps.createShowRegistration).toHaveBeenCalledWith('show-1', 'owner-1');
  });

  // MYK9-1634: the RPC sets the form's total and status in the same transaction as
  // the entries, so with no payment details there is nothing left to write.
  it('makes no second enrollment write when there are no payment details', async () => {
    const params = makeParams({ paymentMethod: 'check', paymentDetails: undefined });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
    expect(params.deps.createShowRegistration).toHaveBeenCalledTimes(1);
    expect(params.deps.createShowRegistration).toHaveBeenCalledWith('show-1', 'owner-1');
  });

  it("makes no second enrollment write for an exhibitor's own submit", async () => {
    const params = makeParams({
      submissionSource: 'self_service',
      paymentMethod: 'check',
      paymentDetails: { checkNumber: '1001' },
    });

    await submitShowRegistration(params);

    expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
    expect(params.deps.createShowRegistration).toHaveBeenCalledTimes(1);
  });

  // MYK9-1518: the ordinary path surfaces no entryOutcomes (the receipt reads that as
  // "nothing unusual"), so the created entries travel in their own field for the
  // Receipt step's entry-blank downloads.
  it('carries the created entries separately on an ordinary submission', async () => {
    const params = makeParams({ classes: [{ id: 'class-1' }] });

    const result = await submitShowRegistration(params);

    expect(result).toEqual(
      expect.objectContaining({
        createdEntryOutcomes: [
          expect.objectContaining({ dogId: 'dog-1', classId: 'class-1', entryId: 'entry-1' }),
        ],
      })
    );
    expect(result).not.toHaveProperty('entryOutcomes');
  });

  it('records payment and claims armbands only for created capacity outcomes', async () => {
    const params = makeParams({
      paymentMethod: 'secretary_paid',
      paymentDetails: { paymentReference: 'check-1', receivedMethod: 'check' },
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
        },
        {
          dogId: 'dog-2',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-2', jumpHeight: '16' }],
        },
      ],
      handlerAssignments: {
        'dog-1|class-1': { handlerId: 'handler-1', handlerName: 'Pat Handler', isOwner: false },
        'dog-2|class-2': { handlerId: 'handler-2', handlerName: 'Lee Handler', isOwner: false },
      },
      classes: [{ id: 'class-1' }, { id: 'class-2' }],
    });
    vi.mocked(params.deps.submitShowEntries!).mockResolvedValue({
      entries: [{ entryId: 'entry-1', dogId: 'dog-1' }],
      outcomes: [
        {
          dogId: 'dog-1',
          classId: 'class-1',
          outcome: 'created',
          entryId: 'entry-1',
          waitlistEntryId: null,
          feeCents: 3000,
          capacityOverride: false,
        },
        {
          dogId: 'dog-2',
          classId: 'class-2',
          outcome: 'waitlisted',
          entryId: null,
          waitlistEntryId: 'wait-2',
          feeCents: 0,
          capacityOverride: false,
        },
      ],
      registrationId: 'db-reg-1',
      submissionId: 'submission-1',
    } as Awaited<ReturnType<NonNullable<typeof params.deps.submitShowEntries>>>);

    const result = await submitShowRegistration(params);

    // MYK9-2149: only the details the final choice saves (receivedMethod was never a column).
    expect(params.deps.createShowRegistration).toHaveBeenNthCalledWith(2, 'show-1', 'owner-1', {
      paymentReference: 'check-1',
    });
    expect(params.deps.claimNextArmband).toHaveBeenCalledTimes(1);
    expect(params.deps.claimNextArmband).toHaveBeenCalledWith('show-1', 'dog-1', {
      entryIds: ['entry-1'],
    });
    expect(result).toEqual(
      expect.objectContaining({
        entryOutcomes: expect.arrayContaining([
          expect.objectContaining({ dogId: 'dog-2', outcome: 'waitlisted' }),
        ]),
      })
    );
  });

  it('reports enrollment payment persistence failures after entries submit', async () => {
    const params = makeParams({
      paymentMethod: 'secretary_paid',
      paymentDetails: {
        paymentReference: 'receipt-100',
        paymentDate: '2026-07-07',
        receivedMethod: 'cash',
      },
    });
    vi.mocked(params.deps.createShowRegistration!)
      .mockResolvedValueOnce(
        fromAny({
          data: { id: 'db-reg-2', confirmationNumber: 'MK9-000002' },
          error: null,
        })
      )
      .mockResolvedValueOnce({
        data: null,
        error: new Error('payment update failed'),
      });

    await expect(submitShowRegistration(params)).rejects.toThrow('payment update failed');

    expect(params.deps.submitShowEntries).toHaveBeenCalledTimes(1);
    expect(params.deps.createShowRegistration).toHaveBeenCalledTimes(2);
    expect(params.deps.claimNextArmband).not.toHaveBeenCalled();
  });

  it('throws when enrollment creation fails instead of reporting an empty success', async () => {
    // MYK9-302: createShowRegistration returns { data: null, error } on RLS,
    // offline, or the registration_confirmation_seq 42501. Swallowing it left
    // the wizard on the confirmation step with zero entries and an empty cart.
    const params = makeParams();
    vi.mocked(params.deps.createShowRegistration!).mockResolvedValueOnce(
      fromAny({
        data: null,
        error: {
          name: 'DatabaseError',
          message: 'permission denied for sequence registration_confirmation_seq',
        },
      })
    );

    await expect(submitShowRegistration(params)).rejects.toMatchObject({
      message: 'permission denied for sequence registration_confirmation_seq',
    });

    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
    expect(params.deps.claimNextArmband).not.toHaveBeenCalled();
  });

  it('throws when enrollment creation returns no row and no error', async () => {
    // The unique-violation race path re-reads the concurrent row and can return
    // { data: null, error: null } when that read comes back empty.
    const params = makeParams();
    vi.mocked(params.deps.createShowRegistration!).mockResolvedValueOnce(
      fromAny({ data: null, error: null })
    );

    await expect(submitShowRegistration(params)).rejects.toThrow(
      /enrollment could not be created/i
    );

    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
    expect(params.deps.claimNextArmband).not.toHaveBeenCalled();
  });

  it('does not duplicate claim-next armband patches through generic entry updates', async () => {
    const params = makeParams();

    const result = await submitShowRegistration(params);

    expect(params.deps.claimNextArmband).toHaveBeenCalledWith('show-1', 'dog-1', {
      entryIds: ['entry-1'],
    });
    expect(result).toEqual({
      aborted: false,
      registrationNumber: 'MK9-000002',
      dbRegistrationId: 'db-reg-2',
      armbandAssignments: [{ dogId: 'dog-1', armband: '101' }],
      armbandFailures: [],
      createdEntryOutcomes: [expect.objectContaining({ entryId: 'entry-1' })],
    });
  });

  it('reports claim-next armband sync errors instead of swallowing them', async () => {
    const params = makeParams();
    vi.mocked(params.deps.claimNextArmband!).mockResolvedValue({
      armband: null,
      error: new Error('replicated entry patch failed'),
    });

    const result = await submitShowRegistration(params);

    expect(result).toEqual({
      aborted: false,
      registrationNumber: 'MK9-000002',
      dbRegistrationId: 'db-reg-2',
      armbandAssignments: [],
      armbandFailures: [{ dogId: 'dog-1', error: 'replicated entry patch failed' }],
      createdEntryOutcomes: [expect.objectContaining({ entryId: 'entry-1' })],
    });
  });

  it('reports armband claim failures without failing the submission', async () => {
    const params = makeParams();
    vi.mocked(params.deps.claimNextArmband!).mockRejectedValue(new Error('P0001: not staff'));

    const result = await submitShowRegistration(params);

    expect(result).toEqual({
      aborted: false,
      registrationNumber: 'MK9-000002',
      dbRegistrationId: 'db-reg-2',
      armbandAssignments: [],
      armbandFailures: [{ dogId: 'dog-1', error: 'P0001: not staff' }],
      createdEntryOutcomes: [expect.objectContaining({ entryId: 'entry-1' })],
    });
  });

  it('rejects non-credit-card submission when selected dogs cannot resolve to one owner', async () => {
    const params = makeParams({
      paymentMethod: 'check',
      ownerResolution: { ok: false, owners: ['owner-1', 'owner-2'] },
    });

    await expect(submitShowRegistration(params)).rejects.toThrow('unresolved enrollment owner');
    expect(params.deps.createShowRegistration).not.toHaveBeenCalled();
  });

  it('stops after local submission when the caller is no longer active', async () => {
    const params = makeParams({ isActive: () => false });

    const result = await submitShowRegistration(params);

    expect(result).toEqual({ aborted: true });
    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
  });

  it('sends lines entered over the limit last, so none takes another dog’s spot (MYK9-3666)', async () => {
    const params = makeParams({
      submissionSource: 'organizer',
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', fullClassChoice: 'enter' }],
        },
        { dogId: 'dog-2', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
      ],
    });
    await submitShowRegistration(params);

    const sent = vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0].entries;
    expect(sent.map(entry => entry.dogId)).toEqual(['dog-2', 'dog-1']);
  });
});
