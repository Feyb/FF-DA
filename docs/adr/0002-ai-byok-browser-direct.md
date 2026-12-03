# AI calls go browser-direct to Anthropic with the user's own key (BYOK)

The AI Assistant ("Why this pick?" and the Draft chat) calls the Anthropic Messages API directly from the browser via `@anthropic-ai/sdk` with `dangerouslyAllowBrowser: true`, using an API key the user pastes into AI settings. The key (and model choice) is stored only in this browser's localStorage (`ffda.ai.settings`) and is sent only to `api.anthropic.com`. There is no FF-DA backend in the path.

We chose this because FF-DA is a static site on GitHub Pages with zero operating cost: there is no server to hold a shared key, and paying for every visitor's tokens is not an option. With BYOK each user pays for their own usage, which the app makes visible (session and all-time token/cost estimates in AI settings).

## Considered Options

- **Backend proxy (e.g. Cloudflare Worker) holding a shared key** — rejected: adds infrastructure to run and secure, needs abuse protection/rate limiting, and the operator pays for all usage.
- **Proxy that forwards the user's key** — rejected: same infrastructure cost, and users would have to trust an extra hop with their key; it adds nothing over calling Anthropic directly.
- **Other providers (OpenAI, local Ollama)** — out of scope for v1.

## Consequences

- The key is readable by any script running on the page (XSS, malicious extensions) and by anyone with access to the browser profile. The settings dialog tells users to use a key with a spending limit, and "Forget key" removes it.
- The SDK is loaded lazily (dynamic `import()`) so it does not grow the initial bundle; it is fetched on the first AI request.
- The SDK's own retries are disabled (`maxRetries: 0`); the app retries once after 2 s on `overloaded` only.
- The app works fully without a key: the rule-based explanations are unchanged and all AI UI is hidden behind a dismissible "Set up AI" card.
