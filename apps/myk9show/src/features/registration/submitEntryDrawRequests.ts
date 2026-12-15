/**
 * MYK9-3045: an exhibitor's "Enter the draw" on a random-draw show. One `request_entry_draw`
 * per dog and class; nothing is charged and nothing is entered until the secretary runs the draw.
 * A retry is safe: the server returns the request the same exhibitor already filed.
 */
import { supabase } from '@/lib/supabase';
import { makeHandlerKey } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { realHandlerName } from '@/utils/registrationToCartItems';
import { PlainEntryError } from './entrySubmitErrorCopy';

export const DRAW_ENTERED_MESSAGE =
  'You are entered in the draw. Nothing was charged. The secretary runs the draw when entries close, and if you are drawn in your place is offered to you to pay for. Watch Waiting for you and your email.';

export const DISMISS_ACTION = { label: 'Dismiss', onClick: () => {} };

/** Server refusals worded for the exhibitor, shown as they are (the rest get the fixed sentence). */
const WORDED_CODES = new Set(['23505', '55000']);

export interface SubmitEntryDrawRequestsParams {
  exhibitorProfileId: string;
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  /** Called after each request is filed, so a later refusal cannot lose track of the earlier ones. */
  onFiled?: (dogId: string, classId: string) => void;
}

export async function submitEntryDrawRequests({
  exhibitorProfileId,
  classSelections,
  handlerAssignments,
  onFiled,
}: SubmitEntryDrawRequestsParams): Promise<{
  filedClassIds: { dogId: string; classId: string }[];
}> {
  if (!exhibitorProfileId) {
    throw new Error('Cannot determine exhibitor profile for this entry.');
  }
  const filed: { dogId: string; classId: string }[] = [];
  for (const selection of classSelections) {
    for (const { classId } of selection.selectedClasses) {
      const handler = handlerAssignments[makeHandlerKey(selection.dogId, classId)];
      const handlerName = realHandlerName(handler);
      const { error } = await supabase.rpc('request_entry_draw', {
        p_class_id: classId,
        p_exhibitor_id: exhibitorProfileId,
        p_dog_id: selection.dogId,
        ...(handler?.handlerId ? { p_handler_id: handler.handlerId } : {}),
        ...(handlerName ? { p_handler_name: handlerName } : {}),
        p_joined_via: 'online',
      });
      if (error) {
        if (WORDED_CODES.has(error.code) && error.message) {
          throw new PlainEntryError(error.message);
        }
        throw error;
      }
      filed.push({ dogId: selection.dogId, classId });
      onFiled?.(selection.dogId, classId);
    }
  }
  return { filedClassIds: filed };
}
