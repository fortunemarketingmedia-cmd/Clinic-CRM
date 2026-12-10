<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## REVIVE CRM UI rules

Read the repository `DESIGN_SYSTEM.md` before creating or changing frontend UI. These rules apply to new components and to any screen selected for redesign:

- Use `src/styles/design-tokens.css` and Tailwind semantic aliases. Do not add feature-level hex colours, arbitrary shadows or radius values for ordinary UI.
- Use the shared `Button`, `Input`, `Select`, `Textarea`, `FormField`, `Card`, `PageHeader`, `StatusBadge`, table, calendar and dialog components where they fit. Extend a shared primitive when a missing variant is broadly reusable.
- Keep one primary action per task area, a single page `h1`, visible form labels, readable status text and a consistent card/table spacing rhythm. Cards must size to content; mixed-height grids align to the start, with no forced equal height or unnecessary empty space.
- Let names, notes and labels wrap in normal layouts. Truncate only inside genuinely fixed-width controls such as schedule cells, with the full text available through a title or accessible label. Use balanced grids and `min-w-0` children to prevent overflow.
- Keep navigation, REVIVE branding, business logic and role-based access intact. The `/design-system` page is a development-only visual preview with sample data.
- Check desktop, tablet and phone layouts, keyboard focus, reduced motion, overflow and text contrast for UI changes. Keep wide clinical tables and calendars within their own scroll area.
- All frontend pages, tabs, forms, popups, tables, calendars and workflows are in scope for the approved rollout. Use shared primitives and semantic tokens instead of page-specific visual recipes. Preserve permissions, data handling and navigation.
