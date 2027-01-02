## Agent skills

### Issue tracker

Issues live in GitHub Issues for `Feyb/FF-DA`. See `docs/agents/issue-tracker.md`.

### Landing work

Run `pnpm check` before you report work as done. Work lands through a pull request that merges itself, never by a push to `main`. See "How work lands" in `docs/agents/issue-tracker.md`.

### Triage labels

Using default label vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context repo — one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Code comments

A comment says **why**: a workaround, a quirk of a data source, a reason that names and code cannot show. Keep it to one or two lines at the spot it explains. Names and types say what the code does.

Everything else has its own place:

- A decision with real alternatives goes into `docs/adr/`, with a one-line pointer in the code.
- The meaning of a fantasy or app term goes into `GLOSSARY.md`.
- Requirement numbers (`REQ-…`) stay in `REQUIREMENTS.md` and test names; `pnpm draft-assistant:lint` checks this.

Copied Zard UI components (`shared/components/<zard name>`, `shared/core`, `shared/utils`) keep their upstream comments.

### Styling

Tailwind classes and Zard components only. `src/styles.css` is the one style file; components get no `styles:` or `styleUrl`. See `docs/adr/0009-tailwind-and-zard-only.md`.
