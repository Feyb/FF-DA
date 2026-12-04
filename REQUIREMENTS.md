# Requirements

Requirement ids referenced from code and tests (`REQ-<AREA>-<NN>`). Domain terms are
defined in [`CONTEXT.md`](CONTEXT.md); architecture decisions live in [`docs/adr/`](docs/adr/).

## AI Assistant

On-demand AI features on the Draft page, powered by Anthropic Claude and called directly from
the browser with the user's own API key ([ADR 0002](docs/adr/0002-ai-byok-browser-direct.md)).
The rule-based explanations (`generateExplanation`, `PickExplanationComponent`) are unchanged and
keep working without a key.

### Client & settings

- **REQ-AI-01** — BYOK: the Anthropic API key is supplied by the user, stored only in this browser
  (`localStorage` key `ffda.ai.settings`, together with the model) and sent only to
  `api.anthropic.com`. There is no backend or proxy.
- **REQ-AI-02** — `AnthropicClientService` creates the SDK client lazily from
  `AiSettingsStore.apiKey()` (`dangerouslyAllowBrowser: true`) and recreates it when the key
  changes. It exposes one method, `stream(request, signal)`, yielding `text`, `done` (with usage)
  and `error` events.
- **REQ-AI-03** — SDK errors map to `AiError` kinds with a short user-facing message:
  `invalid_key` (401), `permission` (403), `rate_limit` (429), `overloaded` (529/503), `network`,
  `aborted`, `unknown`.
- **REQ-AI-04** — No retries, except one automatic retry after 2 s for `overloaded`.
- **REQ-AI-05** — Model choice: `claude-haiku-5-5` (default, "Haiku 5.5 — fast & cheap (default)")
  or `claude-sonnet-5-5` ("Sonnet 5.5 — smarter, ~20× cost"). AI counts as configured when the key
  starts with `sk-ant-`.
- **REQ-AI-06** — The AI settings dialog offers: password key field with show/hide toggle, model
  select, **Test key** (1-token `"ping"` request, shows ✓ or the `AiError` message), **Forget key**
  (removes the key, keeps the model), the storage notice with a link to
  `https://console.anthropic.com/settings/keys`, and the usage section (REQ-AI-22).
- **REQ-AI-07** — The settings dialog is reachable from the AI panel header (gear), the "Set up AI"
  card and the `app-nav` sidebar / bottom-nav menu next to the density settings ("AI settings").

### Draft context & prompts

- **REQ-AI-08** — Every request carries a freshly built Draft context (compact JSON, no
  pretty-print): league settings (half-PPR, 6-pt pass TD, superflex flag, roster positions, draft
  type and mode), pick state, my roster, positional needs, and the top 30 undrafted players with
  WCS, tier, survival odds, ADP, injury, rule explanation and explanation signals. Order: the Best
  Available recommendations first, then all other undrafted players by WCS (desc); UI position
  filters are ignored, rookies-only is respected (`rankAiCandidates`).
- **REQ-AI-09** — For "Why this pick?" the focus player is appended to `available` if it is not in
  the top 30.
- **REQ-AI-10** — Numbers are rounded to 2 decimals and null/undefined fields are dropped.
- **REQ-AI-11** — The system prompt (English, cached with `cache_control: ephemeral`) restricts the
  model to facts in the Draft context, requires every player mention as a Player reference
  `[[Display Name|playerId]]`, and asks for 3–5 direct sentences without headings and at most one
  short list, explaining value vs. need vs. survival odds vs. tier cliff.
- **REQ-AI-12** — Message layout: previous turns as plain text; the newest user turn is
  `<draft_context>…</draft_context>` followed by the question. `max_tokens` is 450 for "Why this
  pick?" and 800 for chat; `temperature` is not set.

### Hallucination guard

- **REQ-AI-13** — Player references whose id is in the request's Draft context (roster +
  available) render as a player chip (name + position) that opens the player detail drawer.
- **REQ-AI-14** — Player references with an unknown id render as the plain name with a ⚠ icon and
  the tooltip "Not in FF-DA data — verify". Bare names without `[[…]]` stay plain text (no fuzzy
  matching).
- **REQ-AI-15** — While streaming, an unclosed `[[` at the end of the text is held back until it
  closes or the stream ends.

### Draft chat & "Why this pick?"

- **REQ-AI-16** — Desktop (≥ 960 px): a collapsible "AI Assistant" section in the draft sidebar.
  Mobile (< 960 px): a small sparkle FAB on the Draft page opens the panel in a bottom sheet
  (max height 80 vh).
- **REQ-AI-17** — The panel shows streaming messages, a typing indicator, a **Stop** button while
  streaming, an error row with **Retry**, a header with settings gear and **Clear**, a textarea
  (Enter sends, Shift+Enter newline) and three suggestion chips when empty: "Who should I take
  next?", "What's my biggest roster need?", "Any fallers worth grabbing?".
- **REQ-AI-18** — History sent to the API is capped at the last 6 turns (user + assistant text
  only); the Draft context is only on the newest user turn. Only one request may be in flight;
  sending while streaming is disabled.
- **REQ-AI-19** — The conversation is in memory only and resets when the selected draft changes.
- **REQ-AI-20** — A "Why this pick?" button (sparkle icon) next to the rule-based explanation in the
  Best Available card opens the panel (sheet on mobile) and asks: `Why is [[{name}|{id}]]
recommended at pick {current}? Compare briefly with the best alternative.`

### Without a key

- **REQ-AI-21** — All AI buttons and the FAB are hidden while AI is not configured. Instead the
  sidebar section (desktop) and the bottom of the Best Available card (mobile) show a dismissible
  "Set up AI" card; dismissal is persisted (`ffda.ai.setupDismissed`).

### Cost visibility

- **REQ-AI-22** — Usage is tracked per request from the final `usage` (input, output, cache read,
  cache write tokens) and priced with `AI_PRICING` (USD per 1M tokens; Haiku 5.5: 0.10 / 0.50 /
  0.01 / 0.125, Sonnet 5.5: 2.00 / 10.00 / 0.10 / 2.50). The settings dialog shows **This session**
  (in memory) and **All time** (persisted `ffda.ai.usage`, with Reset): requests, input/output
  tokens and estimated cost formatted `$0.0000`.

### Out of scope (v1)

Draft recap/grade, trade-reason AI, other providers (OpenAI/Ollama), auto-explain on the user's
turn, web search/news, non-English responses, a backend proxy.
