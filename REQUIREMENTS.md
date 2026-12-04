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

## Mock Draft Simulator (MD)

Route `/mock-draft` (nav entry "Mock"). Fully client-side practice draft against CPU
opponents; nothing is written to Sleeper.

| ID        | Requirement |
| --------- | ----------- |
| REQ-MD-01 | A lazy-loaded route `/mock-draft` and a "Mock" nav entry with its own nav icon (draft clock). |
| REQ-MD-02 | Setup form: teams (8–14), user draft slot (1..teams or Random), rounds (1–40), format (1QB / Superflex), draft mode (`DraftMode`: startup / rookie / redraft), CPU speed. |
| REQ-MD-03 | Defaults come from the selected Sleeper league (teams = `total_rosters` clamped to 8–14, rounds = roster size, Superflex if the league has `SUPER_FLEX`); otherwise 12 teams, 15 rounds, 1QB, startup, random slot. |
| REQ-MD-04 | Startup and redraft use snake order; rookie drafts use linear order. |
| REQ-MD-05 | The last-used settings are persisted via `StorageService` (`draftAssistant.mockDraft.settings`) and restored (clamped) on load; saved settings win over league defaults. |
| REQ-MD-06 | The player pool is built by `PlayerNormalizationService` for the chosen `LeagueFormat` (rookie mode → rookie variants and rookies only), ordered by the mode's **market key**; each row's `adpMean` is replaced by its 1-based **market rank** in the pool so CPU picks and survival math share one ADP scale. |
| REQ-MD-07 | Player rows are cached per format/rookie combination for the page lifetime, so restarting does not refetch. |
| REQ-MD-08 | On the user's turn, players are scored with the same WCS pipeline as the Draft page (consensus BaseValue, pAvailAtNext, tier cliff, NeedMultiplier, RunHeat, ContextMod, VNP) via the shared `wcs-pipeline.util` functions. |
| REQ-MD-09 | pAvailAtNext / VNP in the mock use the user's *following* pick when they are on the clock. |
| REQ-MD-10 | The user's roster needs use the league's starter slots when the league format matches the mock format, else a default template (QB, 2 RB, 3 WR, TE, 2 FLEX [+ SUPER_FLEX]). |
| REQ-MD-11 | CPU picks sample from the top 10 available players by market rank, weighted by ADP proximity (players at/past their market rank weight 1, later ones decay as Normal with `SurvivalService.estimateSigma`). |
| REQ-MD-12 | CPU weights are multiplied by a roster-need factor: boost empty starter slots, mildly boost open FLEX/SUPER_FLEX, strongly avoid surplus QBs in 1QB and surplus TEs, and force remaining starters once picks left ≤ unfilled starter slots. |
| REQ-MD-13 | CPU randomness is seedable: each pick uses `createRng(mixSeed(seed, pickNo))`, so a seed fully reproduces a draft (also after undo). |
| REQ-MD-14 | On the user's turn the page shows the top-5 WCS recommendations with explanations (`PickExplanationComponent`) and a searchable, position-filterable list of available players; clicking Draft makes the pick. |
| REQ-MD-15 | CPU picks animate with a selectable speed: Instant (synchronous), Fast (120 ms), Normal (600 ms). The speed can be changed during the draft. |
| REQ-MD-16 | Undo removes the user's last pick and all CPU picks after it, returning the user to the clock. |
| REQ-MD-17 | A board grid (rounds × teams) shows every pick, coloured by position, with the user's column highlighted. |
| REQ-MD-18 | Restart returns to the setup form; the draft ends when all `teams × rounds` picks are made or the pool is exhausted. |
| REQ-MD-19 | End screen: the user's roster by position, all teams' roster grid, and a grade per team = sum of drafted BaseValue vs. league average (A+ ≥ 1.12, A ≥ 1.06, B+ ≥ 1.02, B ≥ 0.98, C+ ≥ 0.94, C ≥ 0.88, else D). |

## Trade Suggestions (`/trades`)

| ID | Requirement |
| --- | --- |
| REQ-TR-01 | Lazy route `trades` → `TradesComponent`; `NAV_LINKS` entry "Trades" (after Team) with the `trade` nav icon. |
| REQ-TR-02 | Consensus Trade Value (`TradeValueService`): each source rescaled so its #1 asset = 10000. `dynastyValue` = weighted mean FC 0.35 / KTC 0.35 / Flock 0.15 / FantasyPros 0.15, weights renormalised over present sources; no source → not tradeable. Flock and FantasyPros ranks become values via the FantasyCalc rank→value curve of the same format. `redraftValue` = FC redraft value (fallback `dynastyValue`). Format-aware (1QB vs Superflex). |
| REQ-TR-03 | Draft picks (FantasyCalc values only): ownership = own picks + Sleeper league `traded_picks`; 3 seasons (current season while its draft is pending, else next season onward); rounds from `settings.draft_rounds` (default 4). First season: Early/Mid/Late from the original owner's standing (bottom third Early, top third Late); later seasons: generic round value; rounds FC doesn't ship → not tradeable. Picks have `redraftValue = 0`. |
| REQ-TR-04 | League type from `settings.type` (0 redraft, 1 keeper, 2 dynasty). Redraft: fairness on `redraftValue`, no picks, no toggle, everyone Contend. Dynasty/keeper: fairness on `dynastyValue`. |
| REQ-TR-05 | User Contend/Rebuild toggle, default from standings (top half Contend), persisted per league via `StorageService`. Partner direction inferred from standings (top half Contend). Standings = Contend lineup score rank. |
| REQ-TR-06 | Team score: Contend = lineup score on `redraftValue` (slots QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX, most restrictive first, + 0.15 × top-N bench, N = flex-type slots). Rebuild = Σ `dynastyValue` × age factor (RB ≤24 1.15, 25–26 1.0, ≥27 0.7; WR/TE ≤25 1.15, 26–28 1.0, ≥29 0.75; QB ≤27 1.1, 28–32 1.0, ≥33 0.75; picks 1.1). Gain = (after − before) / before. |
| REQ-TR-07 | Fairness: consolidation premium `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side; fair if `|adjGet − adjGive| / max ≤ 10 %`; signed `fairnessPct` shown (positive = user receives more). |
| REQ-TR-08 | Generation in a Web Worker (`trade-engine.worker.ts`) with progress: every partner, 1-for-1 … 3-for-3 from each side's top 15 assets; roster limit (active roster = `roster_positions.length`, IR/taxi and picks excluded; reject if above max and above current); hard filters fair + user gain > 0 + partner gain > 0; score = 0.7 × user gain + 0.3 × partner gain; drop a trade when a strict-subset trade scores ≥ 95 % of it; top 5 per partner, top 25 overall ("All teams"). |
| REQ-TR-09 | 1–3 reasons per trade in priority: your slot upgrade, partner need, consolidation/depth, direction fit (rebuild: younger / adds a 1st; contend: lineup gain). |
| REQ-TR-10 | UI: league name, Contend/Rebuild toggle, partner filter (All teams + each owner), trade-deadline banner when the deadline week has passed, progress bar, trade cards (partner, You give / You get, fairness chip, both gains with arrows, reasons), empty state "No fair trades improve both teams right now." No untouchable locks or manual trade builder in v1. |
