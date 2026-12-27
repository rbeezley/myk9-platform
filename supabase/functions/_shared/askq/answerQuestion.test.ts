// @vitest-environment node
// MYK9-1825: no live model call. A stub dispatches on the system prompt, so a stubbed
// classifier verdict plus stubbed answerer replies run the real orchestration end to end.
import { describe, expect, it, vi } from 'vitest';
import {
  answerQuestion,
  escalationMarkers,
  guideRefusalMarkers,
  refusalMarkers,
  guideSourcesForEvent,
  routeMarkers,
  type AnswerQuestionInput,
  type AnsweredQuestion,
} from './answerQuestion.ts';
import { ASKQ_GUIDES, ASKQ_RULEBOOKS } from './documentAssets.ts';
import { blockIdFor, pickReply } from './guideBlockTestHelpers.ts';
import { getGuideBlocks } from './guideBlocks.ts';
import { CLASSIFIER_SYSTEM_PROMPT, type AskQSource } from './sourceClassifier.ts';
import { NEEDS_SHOW_SENTENCE, NO_GUIDE_ANSWER_SENTENCE, SHOW_DATA_LABEL } from './sourceJoin.ts';
import { TOOLS } from './toolDefinitions.ts';
import type { ClaudeMessage, ModelCall, ModelReply, ToolDefinition, UserContext } from './types.ts';

const ENTRY_FEE_ONLY = 'Any refund returns the entry fee only.';
const SERVICE_FEE =
  'The service fee you paid at checkout is not refunded, including when the show is cancelled.';
const LATE_ENTRY =
  'It is the same Add entry as card 5, before or after entries close and with or without internet. There is no late version to look for.';
const FEE_BLOCK = blockIdFor('exhibitor-guide', ENTRY_FEE_ONLY);
const GUIDE_REPLY = pickReply(FEE_BLOCK);
const fabricatedReply = pickReply('exhibitor-guide#99999');
const LATE_ENTRY_REPLY = pickReply(blockIdFor('secretary-guide', LATE_ENTRY));
const RULE_REPLY = 'Using AKC Scent Work rules:\nA dog in season may be withdrawn.';

const akcRulebook = ASKQ_RULEBOOKS.find(rulebook => rulebook.id === 'akc-scent-work')!;
const showContext: UserContext = {
  userId: 'u',
  displayName: 'Pat',
  dogs: [],
  showId: 'show-1',
  showName: 'Heartland Classic',
  showRegistries: ['AKC Scent Work'],
};
const noShowContext: UserContext = { ...showContext, showId: null, showName: null };

const text = (value: string): ModelReply => ({
  content: [{ type: 'text', text: value }],
  stop_reason: 'end_turn',
});

interface Recorded {
  system: string;
  tools: ToolDefinition[];
  messages: ClaudeMessage[];
}

function stubModel(opts: {
  verdict: AskQSource[] | string;
  guides?: string;
  rulebook?: string;
  showData?: string;
  toolCall?: { name: string; input: Record<string, unknown> };
}) {
  const recorded = {
    classifier: [] as Recorded[],
    guides: [] as Recorded[],
    rulebook: [] as Recorded[],
    showData: [] as Recorded[],
  };
  let toolSent = false;
  const call: ModelCall = async (messages, tools, system) => {
    const entry = { system, tools, messages: structuredClone(messages) };
    if (system === CLASSIFIER_SYSTEM_PROMPT) {
      recorded.classifier.push(entry);
      return text(
        typeof opts.verdict === 'string' ? opts.verdict : JSON.stringify({ sources: opts.verdict })
      );
    }
    if (system.includes('SUPPORT MODE')) {
      recorded.guides.push(entry);
      return text(opts.guides ?? 'SUPPORT_HANDOFF');
    }
    if (system.includes('SOURCE: Official rulebook')) {
      recorded.rulebook.push(entry);
      return text(opts.rulebook ?? '');
    }
    recorded.showData.push(entry);
    if (opts.toolCall && !toolSent) {
      toolSent = true;
      return {
        content: [
          { type: 'tool_use', id: 't1', name: opts.toolCall.name, input: opts.toolCall.input },
        ],
        stop_reason: 'tool_use',
      };
    }
    return text(opts.showData ?? '');
  };
  return { call, recorded };
}

const run = (model: ReturnType<typeof stubModel>, over: Partial<AnswerQuestionInput> = {}) => {
  const runTool = vi.fn(async () => ({ result: { classes: [] } }));
  return {
    runTool,
    promise: answerQuestion({
      message: 'q',
      userContext: showContext,
      hasStaffRole: false,
      supportMode: false,
      allGuides: ASKQ_GUIDES,
      allRulebooks: ASKQ_RULEBOOKS,
      showRulebooks: [akcRulebook],
      call: model.call,
      runTool,
      ...over,
    }),
  };
};

const SWITCH_TALK = /switch (to|modes?|tabs?)|another tab|different tab|ask the user to switch/i;

describe('golden questions, no mode sent', () => {
  it('exhibitor leave-class on a show page: guides, Exhibitor Guide section 9, verified quotes only', async () => {
    const model = stubModel({
      verdict: ['guides'],
      guides: `Sure, here you go.\n${GUIDE_REPLY}\nExtra prose.`,
    });
    const { promise } = run(model, { message: 'How do I drop my dog from the class?' });
    // Prose before the marker fails closed, so use the clean reply in the real check below.
    expect((await promise).guideSources).toEqual([]);

    const clean = stubModel({
      verdict: ['guides'],
      guides: `${GUIDE_REPLY}\nExtra prose the user must not see.`,
    });
    const answered = await run(clean).promise;
    const [guidesCall] = clean.recorded.guides;
    expect(guidesCall.system).toContain('## Section 9 — Leave a Class: Withdraw or Pull');
    expect(guidesCall.system).not.toContain('<guide id="secretary-guide"');
    expect(guidesCall.system).not.toContain('<selected_rulebook');
    expect(guidesCall.system).not.toContain('ask which registry/sport');
    expect(guidesCall.tools).toEqual([]);
    expect(clean.recorded.showData).toEqual([]);
    expect(clean.recorded.rulebook).toEqual([]);
    expect(answered.sources).toEqual(['guides']);
    expect(answered.text).toMatch(/^From the .*Exhibitor.*:\n\n/);
    expect(answered.text).toContain(ENTRY_FEE_ONLY);
    expect(answered.text).not.toContain('Extra prose');
    expect(answered.guideSources.map(source => source.id)).toEqual(['exhibitor-guide']);
  });

  it('secretary late entry on an AKC show: the secretary guide, AKC only', async () => {
    const model = stubModel({ verdict: ['guides'], guides: LATE_ENTRY_REPLY });
    const answered = await run(model, { hasStaffRole: true }).promise;
    const [guidesCall] = model.recorded.guides;
    expect(guidesCall.system).toContain('<guide id="secretary-guide"');
    expect(guidesCall.system).toContain('Show tools → Add entry.');
    expect(guidesCall.system).not.toContain('Add late entry');
    expect(guidesCall.system).toContain('exactly one registry and sport: AKC Scent Work');
    expect(answered.text).toContain(LATE_ENTRY);
    expect(answered.sources).toEqual(['guides']);
  });

  it('rules question on an AKC show: the AKC rulebook with its label, no guides, no tools', async () => {
    const model = stubModel({ verdict: ['rulebook'], rulebook: RULE_REPLY });
    const answered = await run(model).promise;
    const [rulebookCall] = model.recorded.rulebook;
    expect(rulebookCall.system).toContain(`<selected_rulebook id="${akcRulebook.id}"`);
    expect(rulebookCall.system).toContain('"Using AKC Scent Work rules:"');
    expect(rulebookCall.system).not.toContain('<guide id=');
    expect(rulebookCall.tools).toEqual([]);
    expect(answered.text).toBe(RULE_REPLY);
    expect(answered.sources).toEqual(['rulebook']);
  });

  it('show-data question on a show page: the tools, no guide or rulebook text', async () => {
    const model = stubModel({
      verdict: ['show_data'],
      showData: 'Novice Interior is running in Ring 2.',
      toolCall: { name: 'get_class_summary', input: { level: 'Novice' } },
    });
    const { promise, runTool } = run(model);
    const answered = await promise;
    const [first] = model.recorded.showData;
    expect(first.tools).toEqual(TOOLS);
    expect(first.system).not.toContain('<guide id=');
    expect(first.system).not.toContain('<selected_rulebook');
    expect(runTool).toHaveBeenCalledWith('get_class_summary', { level: 'Novice' });
    expect(answered.toolsUsed).toEqual(['get_class_summary']);
    expect(answered.text).toBe('Novice Interior is running in Ring 2.');
  });
});

describe('a guide question on a show page asserts a verified excerpt (criterion 5)', () => {
  it('shows the exhibitor-guide excerpt, verbatim from the guide', async () => {
    const model = stubModel({ verdict: ['guides'], guides: GUIDE_REPLY });
    const answered = await run(model, { message: 'How do I leave a class?' }).promise;
    expect(answered.guideSources).toHaveLength(1);
    expect(answered.guideSources[0].quote).toContain(ENTRY_FEE_ONLY);
    const guide = ASKQ_GUIDES.find(g => g.id === 'exhibitor-guide')!;
    expect(guide.content).toContain(ENTRY_FEE_ONLY);
  });
});

describe('Codex round-1 cases reach the show-data tools (#3731)', () => {
  it.each([
    'Is Novice Interior running yet?',
    'Is my dog entered in Novice Interior?',
    'Has my entry been cancelled?',
  ])('%s', async question => {
    const model = stubModel({
      verdict: ['show_data'],
      showData: 'Answer from tools.',
      toolCall: { name: 'search_entries', input: {} },
    });
    const { promise, runTool } = run(model, { message: question });
    const answered = await promise;
    expect(model.recorded.classifier[0].messages[0].content).toContain(question);
    expect(model.recorded.showData[0].tools).toEqual(TOOLS);
    expect(runTool).toHaveBeenCalledTimes(1);
    expect(answered.sources).toEqual(['show_data']);
  });
});

describe('mixed questions', () => {
  it('answers from guides and rulebook, each labelled, in the fixed order', async () => {
    const model = stubModel({
      verdict: ['rulebook', 'guides'],
      guides: GUIDE_REPLY,
      rulebook: RULE_REPLY,
    });
    const answered = await run(model, {
      message: 'Can I withdraw for in season, and how?',
    }).promise;
    expect(answered.sources).toEqual(['guides', 'rulebook']);
    expect(answered.text.indexOf('From the')).toBeLessThan(
      answered.text.indexOf('Using AKC Scent Work rules:')
    );
    expect(answered.text).toContain(ENTRY_FEE_ONLY);
    expect(answered.text).toContain(RULE_REPLY);
  });

  it('labels show data when it joins another source', async () => {
    const model = stubModel({
      verdict: ['show_data', 'guides'],
      guides: GUIDE_REPLY,
      showData: 'Withdrawn: 2.',
    });
    const answered = await run(model).promise;
    expect(answered.text.startsWith(`${SHOW_DATA_LABEL}\nWithdrawn: 2.\n\nFrom the`)).toBe(true);
  });

  it('keeps the rulebook clarification as the rulebook section', async () => {
    const model = stubModel({ verdict: ['rulebook', 'guides'], guides: GUIDE_REPLY });
    const answered = await run(model, {
      userContext: noShowContext,
      showRulebooks: [],
    }).promise;
    expect(model.recorded.rulebook).toEqual([]);
    expect(answered.text).toContain('Which rulebook should I use:');
    expect(answered.text).toContain('From the');
  });
});

describe('no prompt tells the user to switch modes or tabs (criterion 3)', () => {
  it('holds for every prompt of every source', async () => {
    const model = stubModel({
      verdict: ['show_data', 'guides', 'rulebook'],
      guides: GUIDE_REPLY,
      rulebook: RULE_REPLY,
      showData: 'ok',
    });
    await run(model, { hasStaffRole: true }).promise;
    const prompts = [
      ...model.recorded.guides,
      ...model.recorded.rulebook,
      ...model.recorded.showData,
    ].map(r => r.system);
    expect(prompts).toHaveLength(3);
    for (const prompt of prompts) expect(prompt).not.toMatch(SWITCH_TALK);
    expect(CLASSIFIER_SYSTEM_PROMPT).not.toMatch(SWITCH_TALK);
  });
});

describe('guide claims fail closed (criterion 4)', () => {
  const proseThenAnswer = `Great question! Here is what I know: leave the class any time.\n${GUIDE_REPLY}`;
  const fabricated = fabricatedReply;

  it.each([
    ['introductory prose before the marker', proseThenAnswer],
    ['a block id that is not in any guide', fabricated],
    ['a block id of the secretary guide, for an exhibitor', LATE_ENTRY_REPLY],
    ['a plain unmarked answer', 'You can leave a class from your entry and get a full refund.'],
    ['a handoff', 'SUPPORT_HANDOFF\nI need to get a person to help with that.'],
    ['an empty reply', ''],
  ])('shows no guide text for %s', async (_label, reply) => {
    const model = stubModel({ verdict: ['guides'], guides: reply });
    const answered = await run(model).promise;
    expect(answered.text).toBe(NO_GUIDE_ANSWER_SENTENCE);
    expect(answered.guideSources).toEqual([]);
  });

  it('does not let another source vouch for refused guide prose', async () => {
    const model = stubModel({
      verdict: ['show_data', 'guides'],
      guides: proseThenAnswer,
      showData: 'Withdrawn: 2.',
    });
    const answered = await run(model).promise;
    // MYK9-2473: the refused guide half is left out, never printed as a refusal beside an answer.
    expect(answered.text).toBe('Withdrawn: 2.');
    expect(answered.text).not.toContain('Great question');
    expect(answered.guideRefusal).toEqual({ cause: 'handoff' });
  });

  it('escalates only when guides was the sole source on a supportMode request', async () => {
    const sole = await run(stubModel({ verdict: ['guides'], guides: fabricated }), {
      supportMode: true,
    }).promise;
    expect(sole.escalation?.escalate).toBe(true);
    expect(sole.escalationCause).toBe('handoff');

    const plain = await run(stubModel({ verdict: ['guides'], guides: fabricated })).promise;
    expect(plain.escalation).toBeNull();
    expect(plain.text).toBe(NO_GUIDE_ANSWER_SENTENCE);

    const shared = await run(
      stubModel({ verdict: ['guides', 'rulebook'], guides: fabricated, rulebook: RULE_REPLY }),
      { supportMode: true }
    ).promise;
    expect(shared.escalation).toBeNull();
    // MYK9-2473: "could not find a verified guide answer" is never shown with an answer under it.
    expect(shared.text).toBe(RULE_REPLY);
    expect(shared.text).not.toContain(NO_GUIDE_ANSWER_SENTENCE);
  });

  it('records why the guides refused on a mixed route, where nothing escalates (MYK9-2473)', async () => {
    const shared = await run(
      stubModel({ verdict: ['guides', 'rulebook'], guides: fabricated, rulebook: RULE_REPLY }),
      { supportMode: true }
    ).promise;
    expect(shared.escalation).toBeNull();
    expect(shared.guideRefusal?.cause).toBe('handoff');
    expect(guideRefusalMarkers(shared.guideRefusal)).toEqual(['support_handoff']);
    // What index.ts logs: the refusal alone here, and the escalation when it is the whole reply.
    // The unknown id is logged beside the handoff.
    expect(refusalMarkers(shared)).toEqual(['support_handoff', 'support_block_unknown']);
    const sole = await run(stubModel({ verdict: ['guides'], guides: fabricated }), {
      supportMode: true,
    }).promise;
    expect(refusalMarkers(sole)).toEqual([
      'support_escalation',
      'support_handoff',
      'support_block_unknown',
    ]);
    expect(refusalMarkers(sole)[0]).toBe('support_escalation');
    expect(guideRefusalMarkers(null)).toEqual([]);
    expect(guideRefusalMarkers({ cause: 'handoff' })).toEqual(['support_handoff']);
  });

  // Codex review of #4464: neither of these is an answer, so the guide refusal stays in the reply.
  it('keeps the guide refusal beside a needs-a-show notice or a rulebook question', async () => {
    const noShow = await run(stubModel({ verdict: ['show_data', 'guides'], guides: fabricated }), {
      userContext: noShowContext,
      showRulebooks: [],
    }).promise;
    expect(noShow.text).toBe(`${NEEDS_SHOW_SENTENCE}\n\n${NO_GUIDE_ANSWER_SENTENCE}`);

    const whichRulebook = await run(
      stubModel({ verdict: ['guides', 'rulebook'], guides: fabricated }),
      { userContext: noShowContext, showRulebooks: [] }
    ).promise;
    expect(whichRulebook.text.startsWith(`${NO_GUIDE_ANSWER_SENTENCE}\n\nWhich rulebook`)).toBe(
      true
    );
  });
});

describe('pre-check runs only on guides-only routes (supportMode)', () => {
  it('answers a show-data question that uses money words', async () => {
    const model = stubModel({ verdict: ['show_data'], showData: 'Paid entries: 12.' });
    const answered = await run(model, {
      message: 'How many entries have paid?',
      supportMode: true,
    }).promise;
    expect(answered.escalation).toBeNull();
    expect(answered.text).toContain('Paid entries: 12.');
    expect(model.recorded.showData).toHaveLength(1);
  });

  it('answers a rules withdrawal question', async () => {
    const model = stubModel({ verdict: ['rulebook'], rulebook: RULE_REPLY });
    const answered = await run(model, {
      message: 'What is the AKC withdrawal rule for a refund?',
      supportMode: true,
    }).promise;
    expect(answered.escalation).toBeNull();
    expect(answered.text).toContain(RULE_REPLY);
  });

  it('answers a show-data question with a destructive word', async () => {
    const model = stubModel({ verdict: ['show_data'], showData: 'Run order: 3 dogs.' });
    const answered = await run(model, {
      message: 'Can I remove a dog from the run order?',
      supportMode: true,
    }).promise;
    expect(answered.escalation).toBeNull();
  });

  // MYK9-2505 (owner, option 1): a refund request reaches the guides model, which hands it off.
  it('lets the guides model decide a refund request, and its hand-off escalates', async () => {
    const model = stubModel({ verdict: ['guides'], guides: 'SUPPORT_HANDOFF' });
    const answered = await run(model, {
      message: 'Please refund my entry.',
      supportMode: true,
    }).promise;
    expect(model.recorded.guides).toHaveLength(1);
    expect(answered.escalation).toMatchObject({ escalate: true });
    expect(answered.escalationCause).toBe('handoff');
  });

  it('does not pre-check outside supportMode', async () => {
    const model = stubModel({ verdict: ['guides'], guides: GUIDE_REPLY });
    const answered = await run(model, { message: 'Please refund my entry.' }).promise;
    expect(answered.escalation).toBeNull();
    expect(model.recorded.guides).toHaveLength(1);
  });

  it('answers a mixed guides plus rulebook route, running both sections', async () => {
    const model = stubModel({
      verdict: ['guides', 'rulebook'],
      guides: GUIDE_REPLY,
      rulebook: RULE_REPLY,
    });
    const answered = await run(model, {
      message: 'Refund policy and the AKC withdrawal rule?',
      supportMode: true,
    }).promise;
    expect(answered.escalation).toBeNull();
    expect(model.recorded.guides).toHaveLength(1);
    expect(model.recorded.rulebook).toHaveLength(1);
    expect(answered.text).toContain(ENTRY_FEE_ONLY);
    expect(answered.text).toContain(RULE_REPLY);
  });

  it('answers a money question that needs a show when none is in context, reading no data', async () => {
    const model = stubModel({ verdict: ['show_data'], showData: 'Paid entries: 12.' });
    const { promise, runTool } = run(model, {
      message: 'How many entries have paid?',
      userContext: noShowContext,
      supportMode: true,
    });
    const answered = await promise;
    expect(answered.escalation).toBeNull();
    expect(answered.text).toBe(NEEDS_SHOW_SENTENCE);
    expect(model.recorded.showData).toHaveLength(0);
    expect(runTool).not.toHaveBeenCalled();
  });

  // MYK9-2505 (owner, option 1): a support-mode classifier failure answers from the guides alone,
  // for every question, so no wording decides whether show data or the rulebook is read.
  describe('a classifier failure in support mode uses the guides alone', () => {
    it.each(['Please refund my entry.', 'When will I get my money back?', 'Where is my deposit?'])(
      'reads no show data or rulebook when the classifier throws: %s',
      async message => {
        const model = stubModel({ verdict: ['guides'], showData: 'x', rulebook: RULE_REPLY });
        const call: ModelCall = async (messages, tools, system, max) => {
          if (system === CLASSIFIER_SYSTEM_PROMPT) throw new Error('outage');
          return model.call(messages, tools, system, max);
        };
        const { promise, runTool } = run(model, { call, message, supportMode: true });
        const answered = await promise;
        expect(answered.sources).toEqual(['guides']);
        expect(model.recorded.guides).toHaveLength(1);
        expect(model.recorded.showData).toHaveLength(0);
        expect(model.recorded.rulebook).toHaveLength(0);
        expect(runTool).not.toHaveBeenCalled();
        expect(answered.escalation).toMatchObject({ escalate: true });
      }
    );

    it('answers an ordinary question from the guides when the classifier returns garbage', async () => {
      const model = stubModel({ verdict: 'garbage', guides: GUIDE_REPLY, showData: 'x' });
      const { promise, runTool } = run(model, {
        message: 'How do I time a two-area search?',
        supportMode: true,
      });
      const answered = await promise;
      expect(answered.sources).toEqual(['guides']);
      expect(model.recorded.showData).toHaveLength(0);
      expect(runTool).not.toHaveBeenCalled();
    });
  });

  it('logs the pre-check under its own marker, apart from a guide refusal', async () => {
    const pre = await run(stubModel({ verdict: ['guides'] }), {
      message: 'How do I delete my dog profile?',
      supportMode: true,
    }).promise;
    expect(escalationMarkers(pre.escalationCause)).toEqual([
      'support_escalation',
      'support_precheck',
    ]);

    const refused = await run(stubModel({ verdict: ['guides'], guides: 'SUPPORT_HANDOFF' }), {
      message: 'How do I print a thing?',
      supportMode: true,
    }).promise;
    expect(escalationMarkers(refused.escalationCause)).toEqual([
      'support_escalation',
      'support_handoff',
    ]);
    expect(escalationMarkers('handoff')).toEqual(['support_escalation', 'support_handoff']);
  });
});

describe('picks the parser dropped or cut are logged (MYK9-2574)', () => {
  it('logs support_block_unknown beside an answer that still printed', async () => {
    const model = stubModel({
      verdict: ['guides'],
      guides: pickReply(FEE_BLOCK, 'exhibitor-guide#99999'),
    });
    const answered = await run(model, { supportMode: true }).promise;
    expect(answered.escalation).toBeNull();
    expect(answered.text).toContain(ENTRY_FEE_ONLY);
    expect(refusalMarkers(answered)).toEqual(['support_block_unknown']);
  });

  it('logs support_block_truncated when more than 6 blocks were picked', async () => {
    const quickstart = ASKQ_GUIDES.find(g => g.id === 'judge-steward-quickstart')!;
    const ids = getGuideBlocks(quickstart)
      .slice(0, 7)
      .map(b => b.id);
    const answered = await run(stubModel({ verdict: ['guides'], guides: pickReply(...ids) }), {
      supportMode: true,
    }).promise;
    expect(answered.guideSources).toHaveLength(6);
    expect(refusalMarkers(answered)).toEqual(['support_block_truncated']);
  });

  it('never asks the model a second time', async () => {
    const model = stubModel({ verdict: ['guides'], guides: fabricatedReply });
    await run(model, { supportMode: true }).promise;
    expect(model.recorded.guides).toHaveLength(1);
  });
});

describe('classifier failure and bookkeeping', () => {
  it('asks every applicable source when the verdict is unusable', async () => {
    const model = stubModel({
      verdict: 'garbage',
      guides: GUIDE_REPLY,
      rulebook: RULE_REPLY,
      showData: 'ok',
    });
    const answered = await run(model).promise;
    expect(answered.sources).toEqual(['show_data', 'guides', 'rulebook']);
  });

  it('never asks for show data without a verified show, and adds the needs-a-show sentence', async () => {
    const model = stubModel({ verdict: ['show_data', 'guides'], guides: GUIDE_REPLY });
    const answered = await run(model, { userContext: noShowContext, showRulebooks: [] }).promise;
    expect(answered.sources).toEqual(['guides']);
    expect(model.recorded.showData).toEqual([]);
    expect(answered.text.startsWith(`${NEEDS_SHOW_SENTENCE}\n\nFrom the`)).toBe(true);
    expect(answered.text).not.toContain(SHOW_DATA_LABEL);
  });

  it('show data only with no show: one model call, one plain sentence', async () => {
    const call = vi.fn<ModelCall>(async () => text('{"sources":["show_data"]}'));
    const runTool = vi.fn(async () => ({ result: {} }));
    const answered = await answerQuestion({
      message: 'Is my dog entered in Novice Interior?',
      userContext: noShowContext,
      hasStaffRole: false,
      supportMode: true,
      allGuides: ASKQ_GUIDES,
      allRulebooks: ASKQ_RULEBOOKS,
      showRulebooks: [],
      call,
      runTool,
    });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0][2]).toBe(CLASSIFIER_SYSTEM_PROMPT);
    expect(runTool).not.toHaveBeenCalled();
    expect(answered.text).toBe(NEEDS_SHOW_SENTENCE);
    expect(answered.text).not.toContain('Which rulebook');
    expect(answered.text).not.toContain(NO_GUIDE_ANSWER_SENTENCE);
    expect(answered.sources).toEqual([]);
    expect(answered.escalation).toBeNull();
  });

  it('a verdict naming no source is guides only: classifier plus one guides call', async () => {
    const model = stubModel({ verdict: [], guides: 'SUPPORT_HANDOFF' });
    const answered = await run(model, { message: 'hello' }).promise;
    expect(model.recorded.classifier).toHaveLength(1);
    expect(model.recorded.guides).toHaveLength(1);
    expect(model.recorded.rulebook).toEqual([]);
    expect(model.recorded.showData).toEqual([]);
    expect(answered.sources).toEqual(['guides']);
    expect(answered.text).toBe(NO_GUIDE_ANSWER_SENTENCE);
  });

  it('a verdict naming no source still escalates on a supportMode request when guides hands off', async () => {
    const model = stubModel({ verdict: [], guides: 'SUPPORT_HANDOFF' });
    const answered = await run(model, { message: 'thanks', supportMode: true }).promise;
    expect(answered.escalation?.escalate).toBe(true);
  });

  it('makes one classifier call and marks the chosen sources for tools_used', async () => {
    const model = stubModel({
      verdict: ['guides', 'rulebook'],
      guides: GUIDE_REPLY,
      rulebook: RULE_REPLY,
    });
    const answered = await run(model).promise;
    expect(model.recorded.classifier).toHaveLength(1);
    expect(routeMarkers(answered.sources)).toEqual(['route_guides', 'route_rulebook']);
    expect(answered.toolsUsed).toEqual([]);
  });
});

describe('guideSourcesForEvent', () => {
  const quote = {
    id: 'exhibitor-guide',
    quote: 'q',
  } as unknown as AnsweredQuestion['guideSources'][number];
  it('sends guide sources only on supportMode requests', () => {
    expect(guideSourcesForEvent({ guideSources: [quote] }, true)).toEqual([quote]);
    expect(guideSourcesForEvent({ guideSources: [quote] }, false)).toEqual([]);
  });
});
