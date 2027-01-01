# 9. Tailwind and Zard only, no component style files

Date: 2027-01-01

Templates are styled with Tailwind classes and Zard components. `src/styles.css` is the only style
file: it holds the theme tokens, the base styles and the few patterns that several templates share.
Components have no `styles:` block and no `styleUrl`, because a second place for styles means that
you read two files to understand one element, and old rules stay behind when a template changes.

- **State** goes into a `data-*` or ARIA attribute and is styled with a variant
  (`data-drafted:opacity-50`, `aria-pressed:bg-primary/20`), not with a class toggled from code.
- **Position and tier colours** come from `data-pos="RB"` or `data-tier="3"` on an element. They set
  the colour that `bg-pos`, `text-pos-ink`, `border-tier` and the like use inside it.
- **A new `@utility`** in `styles.css` is for a pattern that three or more templates repeat. Look
  for a Zard component first.

## Considered Options

- **Component SCSS with `@apply`**: what we had. 53 files, many of them repeating each other.
- **No global file at all**: not possible. Theme tokens, keyframes and Tailwind itself need one.

## Consequences

- Copied Zard components keep what upstream ships, including an inline `styles:` block.
- `ng generate component` creates no style file (`"style": "none"` in `angular.json`).
