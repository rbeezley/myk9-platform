import type { AskQGuideAsset, AskQRulebookAsset } from './documentContext.ts';
import { resolveRulebookContext } from './requestRouting.ts';
import { classifyQuestionSources, type AskQSource } from './sourceClassifier.ts';
import {
  answerFromGuides,
  answerFromRulebook,
  answerFromShowData,
  type GuidesAnswer,
  type ToolRunner,
} from './sourceAnswerers.ts';
import { joinSourceSections, NEEDS_SHOW_SENTENCE, type SourceSection } from './sourceJoin.ts';
import { getSupportEscalationForQuestion, type SupportEscalationPayload } from './supportMode.ts';
import type { SupportBlockNote, SupportQuoteRefusal, VerifiedGuideQuote } from './supportBlocks.ts';
import type { AskQRulebookScope, ModelCall, UserContext } from './types.ts';

export interface AnswerQuestionInput {
  message: string;
  userContext: UserContext;
  hasStaffRole: boolean;
  supportMode: boolean;
  rulebookScope?: AskQRulebookScope;
  allGuides: AskQGuideAsset[];
  allRulebooks: AskQRulebookAsset[];
  showRulebooks: AskQRulebookAsset[];
  call: ModelCall;
  runTool: ToolRunner;
}

export interface AnsweredQuestion {
  /** The sources the classifier chose, in join order. */
  sources: AskQSource[];
  text: string;
  /** Real tool names only. */
  toolsUsed: string[];
  guideSources: VerifiedGuideQuote[];
  /** Set only when guides was the sole source and refused or tripped the destructive-action pre-check on a supportMode request. */
  escalation: SupportEscalationPayload | null;
  escalationCause: SupportQuoteRefusal | 'precheck' | null;
  /**
   * Set whenever the guides were asked and refused, on any route, escalation or not (MYK9-2473):
   * a mixed route's refused guide half used to leave no trace in the log.
   */
  guideRefusal: GuideRefusal | null;
  /** Picks the parser dropped or cut (MYK9-2574): logged on success and on a handoff alike. */
  guideBlockNotes: SupportBlockNote[];
}

/** Why the guides refused: the model handed off, or none of the blocks it picked exists. */
export interface GuideRefusal {
  cause: SupportQuoteRefusal;
}

/** The `tools_used` marker a refused guide answer logs (`chatbot_query_log.tools_used`). */
export function guideRefusalMarkers(refusal: GuideRefusal | null): string[] {
  return refusal ? ['support_handoff'] : [];
}

/** The `tools_used` markers an escalation logs; the cause tells money pre-checks from guide refusals. */
export function escalationMarkers(cause: AnsweredQuestion['escalationCause']): string[] {
  return [
    'support_escalation',
    ...(cause === 'precheck' ? ['support_precheck'] : guideRefusalMarkers({ cause: 'handoff' })),
  ];
}

/**
 * What a question logs about the guide answer: the escalation, or the refusal alone, plus the
 * picks it dropped or cut, which an answer that still printed blocks logs too.
 */
export function refusalMarkers(
  answered: Pick<AnsweredQuestion, 'escalation' | 'escalationCause' | 'guideRefusal'> &
    Partial<Pick<AnsweredQuestion, 'guideBlockNotes'>>
): string[] {
  const refusal = answered.escalation
    ? escalationMarkers(answered.escalationCause)
    : guideRefusalMarkers(answered.guideRefusal);
  return [...refusal, ...(answered.guideBlockNotes ?? [])];
}

/** "Which rulebook should I use?" is a question back, not a rulebook answer: a `plain` section. */
function rulebookSection(
  resolution: { clarification: string | null },
  text: string | null
): SourceSection {
  return resolution.clarification === null
    ? { source: 'rulebook', text }
    : { source: 'rulebook', text, plain: true };
}

function guideRefusalOf(guides: GuidesAnswer | null): GuideRefusal | null {
  if (!guides?.escalation) return null;
  return { cause: guides.escalationCause ?? 'handoff' };
}

export function routeMarkers(sources: AskQSource[]): string[] {
  return sources.map(source => `route_${source}`);
}

/**
 * Guide sources go in the `sources` event only on supportMode requests. The show-page
 * client cannot render them yet (it would print raw JSON); the verified quotes are
 * already in the answer text. MYK9-1826 lifts this once the panel renders guide sources.
 */
export function guideSourcesForEvent(
  answered: Pick<AnsweredQuestion, 'guideSources'>,
  supportMode: boolean
): VerifiedGuideQuote[] {
  return supportMode ? answered.guideSources : [];
}

/** One classifier call, then each chosen source answered under its own guard, in parallel. */
export async function answerQuestion(input: AnswerQuestionInput): Promise<AnsweredQuestion> {
  const hasVerifiedShow = input.userContext.showId !== null;
  const classified = await classifyQuestionSources({
    message: input.message,
    hasVerifiedShow,
    showRegistries: input.userContext.showRegistries ?? [],
    call: input.call,
  });
  const { fallback } = classified;
  // MYK9-2505 (owner): with no verdict, Get Help uses the guides alone for every question, never
  // show data or the rulebook, so the guides model decides and the
  // prompt's hand-off for a question the guides cannot answer applies, without sorting by wording.
  const guidesFallback = fallback && input.supportMode;
  const chosen: AskQSource[] = guidesFallback ? ['guides'] : classified.sources;
  const needsShow = guidesFallback ? false : classified.needsShow;
  // Destructive-action pre-check: only a question routed to the guides alone (app help). A
  // support-mode classifier failure is already guides-only above.
  const guidesOnly = chosen.length === 1 && chosen[0] === 'guides' && !needsShow;
  const precheck =
    guidesOnly && input.supportMode ? getSupportEscalationForQuestion(input.message) : null;
  if (precheck) {
    return {
      sources: chosen,
      text: '',
      toolsUsed: [],
      guideSources: [],
      escalation: precheck,
      escalationCause: 'precheck',
      guideRefusal: null,
      guideBlockNotes: [],
    };
  }
  const base = { call: input.call, message: input.message, userContext: input.userContext };

  const rulebookResolution = chosen.includes('rulebook')
    ? resolveRulebookContext({
        allRulebooks: input.allRulebooks,
        showRulebooks: input.showRulebooks,
        hasVerifiedShowContext: hasVerifiedShow,
        message: input.message,
        rulebookScope: input.rulebookScope,
      })
    : null;

  const [showData, guides, rulebookText] = await Promise.all([
    chosen.includes('show_data') ? answerFromShowData({ ...base, runTool: input.runTool }) : null,
    chosen.includes('guides')
      ? answerFromGuides({ ...base, hasStaffRole: input.hasStaffRole, allGuides: input.allGuides })
      : null,
    rulebookResolution
      ? answerFromRulebook({
          ...base,
          rulebooks: rulebookResolution.rulebooks,
          clarification: rulebookResolution.clarification,
        })
      : null,
  ]);

  const sections: SourceSection[] = [];
  if (needsShow) sections.push({ source: 'show_data', text: NEEDS_SHOW_SENTENCE, plain: true });
  if (showData) sections.push({ source: 'show_data', text: showData.text });
  if (guides) sections.push({ source: 'guides', text: guides.text });
  if (rulebookResolution) sections.push(rulebookSection(rulebookResolution, rulebookText));

  const guidesOnlyRefused =
    chosen.length === 1 && !needsShow && guides?.escalation && input.supportMode;
  return {
    sources: chosen,
    text: joinSourceSections(sections),
    toolsUsed: showData?.toolsUsed ?? [],
    guideSources: guides?.guideSources ?? [],
    escalation: guidesOnlyRefused ? (guides?.escalation ?? null) : null,
    escalationCause: guidesOnlyRefused ? (guides?.escalationCause ?? null) : null,
    guideRefusal: guideRefusalOf(guides),
    guideBlockNotes: guides?.blockNotes ?? [],
  };
}
