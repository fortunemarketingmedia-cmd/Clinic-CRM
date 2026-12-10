# REVIVE CRM design system

Status: **approved for rollout**. The `/design-system` route is a local development preview. These rules apply to every frontend route and workflow.

## Direction

Use the SmileTech reference for the calm lavender-grey canvas, clean white cards, navy typography, blue focus colour and restrained premium finish. Use the requested MediSync Pro direction for functional healthcare layout: important work first, clear schedules, patient context close to actions and legible records. Keep the REVIVE logo, module names, routes, role-based navigation and business behaviour.

## Source of truth

- Colour, radius, elevation and chart values: [`frontend/src/styles/design-tokens.css`](frontend/src/styles/design-tokens.css).
- Tailwind aliases for those values: [`frontend/tailwind.config.ts`](frontend/tailwind.config.ts).
- Global typography, focus, table and motion defaults: [`frontend/src/app/globals.css`](frontend/src/app/globals.css).
- Reusable components: [`frontend/src/components/ui/`](frontend/src/components/ui/).
- Live examples: `http://localhost:3000/design-system` during `npm run dev:frontend` only. The route renders the not-found screen in production and has no live patient data.

Do not introduce new literal colours, arbitrary radii or shadow recipes in feature code. Add a semantic token when a new role is genuinely needed. Data-driven dimensions and coordinates, such as chart marks, may use inline style values.

External brand marks (such as the WhatsApp action), coordinates and markings that must match a clinical diagram, and colours burned into an exported clinical image are narrow exceptions. Do not reuse those values for ordinary interface controls.

## Tokens

| Role | Token | Intent |
| --- | --- | --- |
| Workspace | `background` | Soft lavender-grey behind content |
| Sign-in surround | `workspace-outer` | Grey surround for the sign-in screen |
| Content | `surface`, `surface-raised` | White cards and quiet inner surfaces |
| Typography | `foreground`, `muted-foreground`, `deep` | Navy hierarchy and supporting text |
| Structure | `border`, `shadow-card`, `shadow-popover` | Subtle separation without heavy elevation |
| Action | `primary`, `primary-hover`, `primary-soft` | Blue interactive focus and selected state |
| State | `success`, `warning`, `danger`, `info` and `*-soft` | Meaningful feedback with text or icons |
| Shape | `radius-control`, `radius-card`, `radius-dialog`, `radius-workspace` | Consistent control, card, dialog and workspace corners |
| Data | `chart-1` through `chart-6` | Ordered chart series, not status meaning |
| Clinical paper | `paper-ink`, `paper-muted`, `paper-rule` | Stable consent and treatment documents |

The primary action and danger button colours are chosen for readable white text. Do not convey a state by colour alone; include a text label or icon. Use chart series colours for comparison, not for clinical risk or appointment status.

## Typography and density

- Inter is the application typeface. Use 14 px body text with a comfortable line height. Use 12 px only for secondary metadata and table headings; avoid smaller text for operational actions.
- One `h1` per page. Use `PageHeader` for title, supporting copy and actions. Use `CardHeader` for card sections. Prefer sentence case.
- Keep information dense but scannable: page sections use a 16–24 px rhythm, cards use 16–24 px padding according to content, form fields use 12–16 px gaps, and rows use about 12 px vertical padding.
- Let cards grow from their content. Do not add minimum heights, `h-full`, `flex-1`, or stretch alignment merely to make adjacent cards equal height. Use `items-start` or `self-start` in mixed-content grids and keep related content together.
- Wrap patient names, notes and labels when space is available. Use truncation only where a fixed-width schedule cell or similar constrained control requires it, and expose the full text through a title or accessible label.
- Numeric metrics and times should use tabular numerals. Show the unit or time context beside the value.

## Components

| Need | Use | Rule |
| --- | --- | --- |
| Actions | `Button` | One prominent primary action per task area; secondary for alternatives, ghost for quiet actions, danger for destructive actions. Preserve disabled and loading states. |
| Data entry | `FormField`, `Input`, `Select`, `Textarea` | Always provide a visible label; place hint or validation below the field. Do not use placeholder text as the sole label. |
| Surfaces | `Card`, `CardHeader`, `MetricCard` | Use white surfaces on the lavender canvas. Limit highlighted navy metric cards to one per metric group. |
| Status | `StatusBadge` | Use semantic tones and readable labels. Do not create one-off status colour mappings in new screens. |
| Lists | `TableFrame`, `Table`, `TableHead`, `TableCell`, `EmptyState` | Keep table headers, row padding, empty results and horizontal scroll consistent. |
| Choice | `SegmentedControl` | Use for a small mutually exclusive view choice; use `Select` when options are numerous. |
| Schedule | `ScheduleCalendar` | Show time, patient, service/location and selected state. Wide calendars scroll inside their card on narrow screens. |
| Popups | `Dialog` | Use a labelled title, short context, scrollable body and explicit footer actions. Native modal behaviour handles focus containment and Escape. |

Shared components are mandatory across migrated pages. Extend a primitive for a recurring need rather than copying a visual recipe into a feature module; appearance changes must not change clinical or CRM workflows.

## Mandatory layout rules for new work

1. Use the shared application shell and existing navigation sections for authenticated CRM pages. Do not duplicate the logo or invent a separate navigation structure.
2. Keep the page title, explanation and primary action together at the top. Put filters immediately above the data they control.
3. Use content-driven responsive grids: one column on phones, two when content fits on tablets, and wider multi-column layouts only when the reading order remains clear. Use `items-start` for mixed-height cards and `min-w-0` on grid and flex children that can contain long names or tables. Do not reserve empty height for visual symmetry.
4. Keep wide tables and calendars in their own horizontal scroll container. Do not make the whole page scroll sideways. Preserve visible context such as date and time labels.
5. On phones, keep actions at least 40 px tall, allow action groups to wrap and keep dialog content within the dynamic viewport.
6. Use semantic HTML, visible keyboard focus, text labels for status, and reduced-motion support. Target at least 4.5:1 contrast for normal text and 3:1 for large text and meaningful UI boundaries.
7. Do not use mock patient names or financial figures in production views. The `/design-system` page is explicitly sample data.

## Verification for every UI change

Check each affected route and its tabs, forms, dialogs, tables and calendar states at desktop, tablet and phone widths with representative data. Check keyboard focus, overflow, readable text, contrast, and the relevant business workflow. Run typecheck, lint, tests, build and visual regression tests before committing a complete rollout.

Run `npm run test:visual -w frontend` with a local frontend/backend and seeded `E2E_EMAIL` and `E2E_PASSWORD`. The Playwright suite snapshots the development-only preview at desktop and phone widths and exercises all route families, patient tabs, appointment layouts and key popup states against local clinic data. Update snapshots only after visually reviewing the new output.
