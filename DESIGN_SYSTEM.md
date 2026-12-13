# REVIVE CRM design system

Status: **approved for rollout**. Apply these rules to every frontend route, tab, form, table, calendar, popup, and empty state. The `/design-system` route is a development preview.

## Reference and scope

The latest banking UI kit reference supplies the visual language. Its outer canvas is cool pale grey, with large white rounded panels and a broad periwinkle feature panel. Saturated royal blue buttons and selection states are focal points. Cyan, teal, violet, and lime appear in smaller illustrations, charts, and supporting cards. Text is dark charcoal with a compact hierarchy. The reference includes mobile and desktop layouts, so these visual roles must work at both sizes. The CRM fills the viewport with its existing sidebar; do not wrap the whole application in a large card. Keep the REVIVE logo, modules, routes, permissions, patient data, and clinic workflows. Bank accounts, credit ratings, and decorative 3D illustrations are visual examples, not requested CRM features.

## Visual rules

| Element | Rule |
| --- | --- |
| Canvas | Use cool grey `background` (`#EFF2F7`) throughout the full-width workspace. Keep the sidebar, toolbar, and main content cards white. `surface-raised` is a quiet neutral for fields and grouped rows. |
| Colour | `foreground` is charcoal, and `primary` is an accessible royal blue close to the image's button blue. Use periwinkle `event-blue` for selected navigation and occasional large emphasis panels. Use cyan, teal, violet, and lime on smaller category markers, chart series, and secondary content. `event-*` fills always carry dark text. Preserve semantic success, warning, and danger states for financial and clinical meaning. |
| Borders and elevation | Cards use a fine cool grey border and a soft, low shadow. Inputs and rows use a visible border or quiet surface. Floating menus and dialogs receive a stronger shadow. Avoid thick outlines on ordinary cards. |
| Corners | Controls are 12 px, cards 22 px, dialogs 24 px, and large feature panels 28 px. Use `rounded-control`, `rounded-card`, `rounded-dialog`, and `rounded-workspace` rather than feature-level radii. |
| Typography | Use Inter with bold, compact headings and readable body text. Page headings are about 24 px; card headings 14–18 px; body 14 px; metadata 12 px; metric figures about 28 px. Use tabular numerals for money, dates, and statistics. Do not shrink operational text to fit a card. |
| Spacing | Use a 4 px rhythm. Page gutters are 16 px on phones and 20–24 px on wider screens. Card padding is 16–20 px; card gaps are 12–16 px; form controls remain at least 40 px high. Align card headings, filters, and actions to common edges. |
| Grids | Use content-driven card height. Four compact metrics may fit across wide screens; step down to two and then one column as space narrows. Main dashboard panels can use a roughly two-to-one split. Keep schedules and tables in their own scroll containers. Never force equal-height cards or reserve decorative empty space. |
| Actions and navigation | The sidebar remains the only module navigation. Active links use a periwinkle fill with dark blue text. Primary actions are royal blue with white text. Secondary controls are white with a cool border; disabled controls are muted grey. Focus outlines are visibly blue. |
| Information cues | Use category colour as a small icon tile, left edge, chart segment, or pale subcard. Keep large operational cards white. Use periwinkle on an occasional featured tile, never on every card. Show a text label alongside each status; colour never carries meaning alone. |
| Responsive design | On phones, stack summary labels and values before reducing text size. Wrap action groups and tabs where practical; overflow only inside intentional scroll regions. Dialogs fit inside the dynamic viewport. |

## Appointment calendar

The calendar reference sets the appointment page's layout: a narrow date and filter sidebar beside a white schedule surface, with compact controls above the grid. Schedule and List are peer views of the same selected period. Today, Week, Month, and Custom range share one date state and must keep the same appointments when the view changes. The mini calendar chooses a day; previous and next controls move the active period. The active date or range and appointment count stay visible above either view.

Use fine time and day dividers in Schedule, with a sticky day header in the scrolling week grid. Appointment cards use pale blue, teal, or violet fills and a stronger category edge. Keep patient name, visit type, time, and status readable; retain the full value in the accessible title where a narrow time cell constrains space. The Month grid shows counts on phones and more detail at larger widths. Custom range uses day sections for arbitrary spans. List groups appointments by date and presents time, patient, service, branch, notes, status, and actions in content-driven rows. On narrow screens, the week grid scrolls inside its panel and the redundant patient queue gives way to the full appointment list.

## Reference palette and measurements

The image is 1200 × 2133 px and shows a UI kit, a mobile example, and a desktop example. Its dominant sampled colours are approximately `#EFF2F7` for the outer canvas, `#FFFFFF` for cards, `#C1D7FF` for the large periwinkle panel, `#B5CAFF` for secondary blue surfaces, and `#5271FF` for buttons. The primary action token is slightly darker (`#405BE4`) to keep white labels and blue text on pale surfaces readable. The image uses generous corners and approximately 16–24 px space around groups while smaller controls remain compact. In the CRM, keep the desktop sidebar near 232–240 px, the toolbar near 56 px, and page gutters near 16–24 px.

| Role | Reference approximation | Token |
| --- | --- | --- |
| Workspace canvas | `#EFF2F7` | `background`, `workspace-outer` |
| Card and toolbar | `#FFFFFF` | `surface` |
| Quiet field or row | `#F6F8FC` | `surface-raised` |
| Border | `#DFE5F0` | `border` |
| Main text | `#1E202B` | `foreground`, `deep` |
| Primary action | `#5271FF` (accessible equivalent `#405BE4`) | `primary`, `chart-1` |
| Periwinkle | `#C1D7FF`, `#B5CAFF` | `event-blue`, `chart-6` |
| Cyan | `#13C6E7` | `chart-2`, `event-cyan` |
| Teal | `#20C69D` | `chart-3`, `event-teal` |
| Violet | `#A383FF` | `chart-4`, `event-violet` |
| Lime | `#C6FA48` | `chart-5`, `event-lime` |

Use all palette families across the software where their roles fit: blue for primary actions and selected items; periwinkle for featured areas; cyan, teal, violet, and lime for chart series, service categories, progress, and quiet distinctions between related items. A single page does not need every hue if it has no corresponding data. Status colours remain semantic and readable.

## Source of truth

- Colour, radius, elevation, and chart values: [`frontend/src/styles/design-tokens.css`](frontend/src/styles/design-tokens.css).
- Tailwind aliases: [`frontend/tailwind.config.ts`](frontend/tailwind.config.ts).
- Typography, focus, table, and motion defaults: [`frontend/src/app/globals.css`](frontend/src/app/globals.css).
- Reusable primitives: [`frontend/src/components/ui/`](frontend/src/components/ui/).

Do not introduce literal interface colours, arbitrary radii, or new shadow recipes in feature files. Add a semantic token for a genuinely new role. Brand marks, exported clinical images, diagram markings, and WhatsApp branding are narrow exceptions.

## Components and accessibility

Use `Button`, `Card`, `CardHeader`, `MetricCard`, `PageHeader`, `StatusBadge`, `FormField`, `Input`, `Select`, `Textarea`, `TableFrame`, `Table`, `ScheduleCalendar`, `SegmentedControl`, and `Dialog`. Extend shared primitives for recurring needs. Keep a single page `h1`, visible labels, keyboard focus, reduced motion, and text labels on statuses. Target at least 4.5:1 contrast for normal text and 3:1 for large text and meaningful boundaries.

Wrap patient names, notes, labels, and other operational text. Truncate only inside fixed-width schedule cells, with the full text available through a title or accessible label. Keep clinical tables and calendars in their own horizontal scroll containers. Do not use mock patient or financial data outside the development preview.

## Verification

For UI changes, inspect affected routes and tabs, forms, dialogs, tables, and calendar states at desktop, tablet, and phone widths with representative clinic data. Check overflow, readable text, keyboard focus, contrast, and business workflows. Run typecheck, lint, tests, build, and the Playwright visual suite before committing a complete rollout. Run `npm run test:visual -w frontend` with the local frontend/backend and seeded `E2E_EMAIL` and `E2E_PASSWORD`; review changed snapshots before updating them.
