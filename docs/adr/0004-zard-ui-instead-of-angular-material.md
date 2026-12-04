# 0004 — Zard UI instead of Angular Material

- Status: accepted
- Date: 2026-12-04

## Context

The frontend used Angular Material (M3 theme, Material Icons font, a 6-level density setting)
next to Tailwind CSS v3 with Preflight disabled. Most layout was already Tailwind/SCSS; Material
was used for ~40 components (buttons, form fields, selects, dialogs, bottom sheets, menus,
tooltips, toggles, chips, snackbar). Two styling systems fought each other, and the theme lived
in Material's SCSS mixins rather than in plain CSS tokens.

## Decision

Use [Zard UI](https://zardui.com) (shadcn-style, Angular, copy-in components) and drop
`@angular/material` completely.

- **Tailwind v4** (required by Zard) via `@tailwindcss/postcss` (`.postcssrc.json`). Preflight is on.
  Component SCSS files that use `@apply` start with `@reference "<path>/styles.css";`.
- **Global styles:** `src/styles.css` holds Tailwind, Zard's core CSS and the theme tokens
  (neutral base, violet primary, `.dark` overrides). `src/styles.scss` holds the app's own
  tokens (tiers, positions, semantic colours) and shared partials. The app's surface aliases
  (`--surface`, `--on-surface`, …) now point at Zard tokens, so light/dark follow the Zard theme.
- **Components** live in `src/app/shared/components/<name>` (Zard CLI, `components.json`), imported
  via the `@/` path alias. They are owned code and may be edited.
- **Icons:** Lucide via `@ng-icons`. Every icon used in templates is registered once in
  `src/app/shared/app-icons.ts` (`provideAppIcons()`); templates use `<ng-icon name="lucideX" />`.
- **Selects:** native `<select z-native-select>` with `ngModel`/`[ngValue]` (typed values, good on
  mobile). The rich draft picker on the Draft page is a Zard dropdown.
- **Segmented toggles:** `app-segmented-control` (Zard button-group) replaces
  `mat-button-toggle-group`.
- **Overlays:** dialogs and sheets that need component-provided stores (`DraftStore`,
  `AiAssistantStore`) are declared in the page template (`<z-dialog>`, `<z-sheet>`), because
  service-opened Zard overlays can't take a custom injector. Root-store content (Compare view,
  AI settings) is opened with `ZardDialogService` / `ZardSheetService`. Content closes its host
  with `injectOverlayClose()`.
- **App shell = Zard block `dashboard-01`:** `z-sidebar-provider` + inset sidebar (`app-nav`:
  brand, main nav, "Tools" group, AI settings + dark mode pinned to the bottom, league switcher in
  the footer) and a site header (`app-site-header`: sidebar trigger, page title, unread-alerts
  shortcut). Nav entries come from `nav-links.constant.ts` (`group: "main" | "tools"`). On phones
  (< 768 px) the same sidebar opens as an off-canvas sheet; the old mobile bottom nav is removed.
- **Density setting removed.** It only worked through Material theming. The legacy
  `draftAssistant.materialDensity` localStorage key is cleared on start.

## Consequences

- One styling system (Tailwind tokens); smaller CSS (no per-density Material themes).
- Updating a Zard component means re-running `npx zard-cli add <name> --overwrite` and
  re-applying any local edits (the vendored `sonner` and `core/i18n` files had trivial lint
  autofixes).
