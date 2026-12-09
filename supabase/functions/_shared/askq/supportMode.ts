import type { AskQGuideAsset } from './documentContext.ts';
import {
  MAX_BLOCKS,
  SUPPORT_ANSWER_MARKER,
  SUPPORT_BLOCK_MARKER,
  SUPPORT_HANDOFF_MARKER,
  type SupportBlockNote,
  type SupportQuoteRefusal,
  type VerifiedGuideQuote,
  verifySupportAnswerBlocks,
} from './supportBlocks.ts';
import type { ToolDefinition } from './types.ts';

export const SUPPORT_HANDOFF_MESSAGE = 'I need to get a person to help with that.';

const DESTRUCTIVE_ACTION_TERMS = new Set(['delete', 'remove', 'deleted', 'removing', 'deleting']);
const DESTRUCTIVE_ACTION_TARGETS = new Set(['access', 'entry', 'entries', 'member', 'members']);

export type SupportEscalationReason = 'payment_or_refund' | 'low_confidence';

export interface SupportEscalationPayload {
  escalate: true;
  reason: SupportEscalationReason;
  message: string;
}

export function isSupportModeEnabled(value: unknown): boolean {
  return value === true;
}

export function getSupportModeTools(tools: ToolDefinition[]): ToolDefinition[] {
  void tools;
  return [];
}

export function buildSupportModePrompt(basePrompt: string, guides: AskQGuideAsset[]): string {
  const guideIds = guides.map(guide => guide.id).join(', ');
  return `${basePrompt}

SUPPORT MODE:
- The user is asking from the in-app Get Help panel.
- Answer app-help questions only from the verified user-guide context already included in this prompt.
- If the guides answer the question, respond with ${SUPPORT_ANSWER_MARKER} on its own line, then one line per guide block that answers it, in exactly this form, and nothing else: ${SUPPORT_BLOCK_MARKER} [<block id>]
- Every block in the guide context starts with its id in square brackets, such as [exhibitor-guide#12]. Use those ids exactly. Write no explanation of your own: the user is shown the text of the blocks you pick, word for word.
- Pick only the blocks that answer the question, in the order a user would follow them, at most ${MAX_BLOCKS}. A list of steps is one block, so pick it whole rather than its items. Do not pick a block that only mentions the topic.
- Lead with the block that answers the question, usually the numbered steps. Include every block needed to finish the procedure the user asked about (a procedure can span several blocks, for example around a screenshot), and leave out blocks about unrelated tasks, such as adding a person or dog when the user asked about something else.
- Guide ids: ${guideIds}
- If the guide context does not answer the question, begin the response with ${SUPPORT_HANDOFF_MARKER} on its own line, then say only: "${SUPPORT_HANDOFF_MESSAGE}" Do not guess or invent steps.
- A policy the guides state in words, such as leaving a class (Pull or Withdraw), who decides a pull refund, or that the service fee is not refunded, is picked from the guide like any other block.`;
}

// Money questions are not pre-checked (MYK9-2505): the guides model decides, and its prompt
// hands off any question the guides cannot answer.
export function getSupportEscalationForQuestion(message: string): SupportEscalationPayload | null {
  return hasUnsupportedDestructiveIntent(message) ? getSupportLowConfidenceEscalation() : null;
}

// Guides document removing entries, members and access only; deleting anything else goes to a person.
function hasUnsupportedDestructiveIntent(message: string): boolean {
  const words = message.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return (
    words.some(word => DESTRUCTIVE_ACTION_TERMS.has(word)) &&
    !words.some(word => DESTRUCTIVE_ACTION_TARGETS.has(word))
  );
}

export interface ParsedSupportAnswer {
  answerText: string;
  escalation: SupportEscalationPayload | null;
  /** Why an escalation happened; for logging only, never shown to the user. */
  escalationCause: SupportQuoteRefusal | null;
  /** Picks dropped or cut while still answering (or before a handoff); for logging only. */
  blockNotes: SupportBlockNote[];
  guideSources: VerifiedGuideQuote[];
}

export function getSupportLowConfidenceEscalation(): SupportEscalationPayload {
  return {
    escalate: true,
    reason: 'low_confidence',
    message: 'I could not find a verified guide answer for that question.',
  };
}

/** Prints the guide blocks the model picked, from the guides it was shown; else hands off. */
export function parseSupportAnswer(
  answerText: string,
  guides: AskQGuideAsset[]
): ParsedSupportAnswer {
  const verified = verifySupportAnswerBlocks(answerText, guides);
  if (verified.ok) {
    return {
      answerText: verified.answerText,
      escalation: null,
      escalationCause: null,
      blockNotes: verified.notes,
      guideSources: verified.guideSources,
    };
  }
  return {
    answerText: answerText.trim(),
    escalation: getSupportLowConfidenceEscalation(),
    escalationCause: verified.reason,
    blockNotes: verified.notes,
    guideSources: [],
  };
}
