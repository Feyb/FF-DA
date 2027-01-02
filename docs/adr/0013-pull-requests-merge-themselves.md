# 13. Pull requests merge themselves, and most checks run before CI

Date: 2027-01-02

Work used to be pushed straight to `main`, which deploys the site, so nothing could stop a bad change
before it was on `main`. Now every change goes through a pull request that merges itself once its
checks pass. Nobody waits for the build or for a review by hand.

- **Checks run locally first.** `pnpm check` runs format, lint, script tests and unit tests at the same
  time, in about 20 seconds. It also runs before every push. `pnpm check:full` adds the browser tests.
- **The reviews run side by side.** Code review, the breaker and `pnpm check:full` start together on the
  same commit. The breaker is pstack's `interrogate`: agents try to break the change, and only problems
  proven by a run count. All findings are fixed in one go, and only the fix is attacked again.
- **CI repeats the checks on a clean machine.** The browser tests take most of the time, so four
  machines share them. Data is not synced, because the tests use recordings (ADR 0010).

The steps are in `docs/agents/issue-tracker.md`, under "How work lands".

## Considered Options

- **Keep pushing to `main`**: fastest, but a check can then only stop the deploy, not the change.
- **Pull requests approved by hand**: the approval becomes the bottleneck.
- **Trust the local checks and skip CI**: a skipped hook or a file missing from the commit would go
  unnoticed.
- **Merge from a workflow with `GITHUB_TOKEN`**: GitHub starts no workflow for such a merge, so the site
  would not be deployed.

## Consequences

- The repository must allow auto-merge, and a rule on `main` must require the `ready-to-merge` check.
  Without the rule a pull request can merge before its checks pass.
- A pull request need not contain the newest `main`, so two that pass alone can fail together. The deploy
  workflow therefore keeps its own tests, which stop the deploy.
- The breaker is an instruction to the agent. CI cannot tell whether it ran, so its result goes into the
  pull request.
- pstack is a third-party plugin that is not pinned to a version. It is turned on in
  `.claude/settings.json`.
