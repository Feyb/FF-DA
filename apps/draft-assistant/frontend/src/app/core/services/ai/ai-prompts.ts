import type { AiRequestMessage, AiTextBlock } from "./ai.types";

/** System prompt shared by "Why this pick?" and the Draft chat (cached). */
export const SYSTEM_PROMPT = `You are an expert fantasy football draft analyst built into FF-DA, a draft assistant for Sleeper leagues. The league settings (teams, scoring, superflex, roster positions, draft type and mode) are given in the <draft_context> JSON on the user's turn; always reason with those settings.

Facts:
- Only use facts contained in the supplied <draft_context> JSON (ranks, tiers, WCS, ADP, survival odds, roster, needs, signals and rule explanations).
- If the context does not contain the answer, say so plainly. Never invent stats, news, injuries, contracts or depth-chart changes.

Player references:
- Every time you mention a player, write it as [[Display Name|playerId]] using the exact id from the context, e.g. [[Jane Doe|1234]].
- Only reference players that appear in the context.

Style:
- English, direct, 3–5 sentences unless the user asks for more.
- No headings. At most one short list.
- Explain trade-offs in plain language: value vs. roster need vs. odds the player survives to the user's next pick vs. tier cliff.`;

/** max_tokens for "Why this pick?". */
export const WHY_THIS_PICK_MAX_TOKENS = 450;
/** max_tokens for Draft chat questions. */
export const CHAT_MAX_TOKENS = 800;
/** Number of previous messages (user + assistant) sent as history. */
export const AI_HISTORY_TURNS = 6;

export const AI_SUGGESTIONS: readonly string[] = [
  "Who should I take next?",
  "What's my biggest roster need?",
  "Any fallers worth grabbing?",
];

/** System blocks with prompt caching enabled. */
export function buildSystemBlocks(): AiTextBlock[] {
  return [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }];
}

/** "Why this pick?" question template. */
export function buildWhyThisPickQuestion(name: string, id: string, currentPick: number): string {
  return `Why is [[${name}|${id}]] recommended at pick ${currentPick}? Compare briefly with the best alternative.`;
}

/**
 * Build the messages array: previous turns (text only, capped) followed by the
 * newest user turn = `<draft_context>` block + question block.
 */
export function buildRequestMessages(
  history: readonly { role: "user" | "assistant"; text: string }[],
  contextJson: string,
  question: string,
): AiRequestMessage[] {
  let previous = history.slice(-AI_HISTORY_TURNS);
  // The API requires the first message to be a user turn.
  while (previous.length > 0 && previous[0].role !== "user") {
    previous = previous.slice(1);
  }
  return [
    ...previous.map((m) => ({ role: m.role, content: m.text })),
    {
      role: "user",
      content: [
        { type: "text", text: `<draft_context>${contextJson}</draft_context>` },
        { type: "text", text: question },
      ],
    },
  ];
}
