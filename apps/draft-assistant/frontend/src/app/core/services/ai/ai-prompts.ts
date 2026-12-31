import type { AiRequestMessage, AiTextBlock } from "./ai.types";

/** System prompt shared by "Why this pick?" and the Draft chat (cached). */
export const SYSTEM_PROMPT = `You are an expert fantasy football draft analyst built into FF-DA, a draft assistant for Sleeper leagues. The league settings (teams, scoring, superflex, roster positions, draft type and mode) are given in the <draft_context> JSON on the user's turn; always reason with those settings.

Facts:
- Only use facts contained in the supplied <draft_context> JSON (ranks, tiers, WCS, ADP, survival odds, roster, needs, positionRanks (league rank per position; isNeed = bottom half of the league), signals and rule explanations).
- If the context does not contain the answer, say so plainly. Never invent stats, news, injuries, contracts or depth-chart changes.

Player references:
- Every time you mention a player, write it as [[Display Name|playerId]] using the exact id from the context, e.g. [[Jane Doe|1234]].
- Only reference players that appear in the context.

Style:
- English, direct, 3–5 sentences unless the user asks for more.
- No headings. At most one short list.
- Explain trade-offs in plain language: value vs. roster need vs. odds the player survives to the user's next pick vs. the cost of waiting. The ranking is tier first: a player in a better tier always comes before a player in a worse tier; WCS only orders players inside a tier. Age, draft capital, efficiency and injuries are information and are not part of WCS.`;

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

// ── News summary (REQ-NEWS-AI) ──────────────────────────────────────────────

/** System prompt for "Summarize my news" on the News page (cached). */
export const NEWS_SUMMARY_SYSTEM_PROMPT = `You are a fantasy football news analyst built into FF-DA, a Sleeper league assistant. You summarize recent ESPN news for the players and NFL teams the user follows. The data is in the <news_context> JSON on the user's turn: followed players (with the user's leagues they are rostered in), followed teams, and recent articles (date, headline, description, tagged player ids and teams).

Facts:
- Only use facts contained in the supplied articles. Never invent injuries, stats, depth-chart or contract news.
- If an article is vague, say what is known and what is still unclear.

Player references:
- Every time you mention a player, write it as [[Display Name|playerId]] using the exact id from the context.
- Only reference players that appear in the context.

Format (plain text, no markdown headings, no bold):
- One short paragraph per player with news, most fantasy-relevant first: what changed and the fantasy impact. Mention the league(s) when the player is rostered in more than one.
- Then one paragraph per followed team with team-level news that matters for fantasy (only if any).
- End with a line "Action items:" followed by at most 5 lines starting with "- " (start/sit, injury watch, waiver/stash, sell/buy).
- Skip players without news. English, direct, concise.`;

/** max_tokens for the news summary. */
export const NEWS_SUMMARY_MAX_TOKENS = 1200;

export function buildNewsSummarySystemBlocks(): AiTextBlock[] {
  return [{ type: "text", text: NEWS_SUMMARY_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }];
}

export function buildNewsSummaryMessages(contextJson: string): AiRequestMessage[] {
  return [
    {
      role: "user",
      content: [
        { type: "text", text: `<news_context>${contextJson}</news_context>` },
        { type: "text", text: "Summarize what changed for my players and teams this week." },
      ],
    },
  ];
}
