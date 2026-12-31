# 3. Cross-positional BaseValue and capped WCS signals

Date: 2026-12-04

## Status

Accepted. The rules for need, cliff, VNP and the bracket are replaced by
[ADR 0005](0005-tier-first-market-only-draft-score.md); the BaseValue scale still applies.

## Context

The consensus aggregator z-scored every source within position, so the best TE and
the best RB both landed at BaseValue ≈ 100. Scarcity signals (tier cliff up to +100 %,
unbounded VNP) and a 0.5–1.6 NeedMultiplier then stacked on top. Result: mid-tier TEs
(e.g. Isaiah Likely) could outrank an elite RB like Jahmyr Gibbs in startup drafts.

## Decision

- BaseValue uses one global scale: overall ranks → `exp(-(rank − 1)/k)` (k = 100,
  KTC-like curve; rookie-only ranks k = 25), value sources → value / source max;
  rescaled so the best player = 100 (ratio-preserving).
- Need, cliff, VNP, the whole bracket and EffMult are clamped per draft mode
  (`WCS_LIMITS`). Startup is tightest.
- A unit-test guardrail locks in "elite RB > mid TE" for every mode.

## Consequences

- Positional value now comes from the rankers; Superflex sources raise QBs automatically.
- Explanations whose text depends on BaseValue (e.g. "top-tier value", ≥ 70) now mean
  roughly a top-35 overall asset.
- Waivers and Players also use the new scale (same service).
