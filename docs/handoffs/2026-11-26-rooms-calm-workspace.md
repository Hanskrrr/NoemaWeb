# Handoff 2026-11-26: calm Room workspace & upgraded Board knowledge palace

Branch `rooms/calm-workspace`, branched from `notebook-features` (`3a9fb3c`). Pure frontend presentation/UX redesign: no server, schema, migration, contract or ADR changes.

## Why

The previous Room screen stacked 5 layers of chrome above the content (header with 7 controls, a 180px permanent `RoomBrief` box, a duplicate `concepts-bar` with a second `Read again` button, two separate Review systems, inline `Keep · Not this` repetition on every card/topic, and a floating bottom Ask bar that overlapped content). Concepts had already been redesigned several times because large cards cannot cleanly carry tree hierarchy, dependency order, material counts and AI approval UI simultaneously.

At the same time, per Noema's core spatial "knowledge palace" vision (ADRs 0026–0038), **Board** is not a secondary legacy view — it is a primary lens alongside `Materials` and `Concepts`, and AI presence should remain subtly felt rather than flattened into sterile chrome.

## What changed

- **Slim Room shell & felt AI presence (`apps/web/src/RoomView.tsx`, `styles.css`):**
  - Top mode switcher gives equal first-class status to the three primary lenses: **Materials** (`folders`), **Concepts** (`concepts`), and **Board** (`board`); **Path** remains accessible in the `⋯` room menu (and appears as an active pill when selected), alongside `Choose what is in it…`, `Read again with AI` (when up to date), `Merge into…`, and `Delete room`.
  - Removed the duplicate `concepts-bar` and duplicate `Read again` button: one AI read/update button and one `Stop` button live in the Room header.
  - Made `RoomBrief` a calm 1-line collapsible strip with subtle AI gradient aura (clamped brief text + clickable `? N open` pill); expands on demand for full brief prose, clickable open questions and `Find sources for these`. Unread rooms show a 1-line cost strip instead of a tall banner.
  - Unified all AI suggestions (concepts, placements, material links, and web finds) into one `Review N` panel with section actions and a top-level `Keep all`.
  - Kept the `RoomView` polling dependency (`[busy, view, load]`) intact with an explicit `biome-ignore` explanation so real-model readings keep polling past 700ms.
  - Turned the bottom `CreateHere` bar into a clean docked footer with bottom body clearance so content and drawer buttons are never cut off.
- **Upgraded Spatial `Board` ("Knowledge Palace", `apps/web/src/RoomView.tsx`, `apps/web/src/boardView.ts`, `styles.css`):**
  - Added a single-line calm `.board-toolbar` above the dot-grid canvas: Spotlight filters (`All`, `? Still open`, and `Spotlight concept…` dropdown using `boardFocusMatches`, including nested sub-concepts), kept link legend + gesture hint (`Click to inspect · Drag to move · Hold to link`), Zoom controls (`− / 100% / + / Fit` via `clampZoom` / `fitZoom` with zoom-scaled drag-to-move, hold-to-link, and drop coordinates), and `Arrange`.
  - Swapped Board card gestures to match spatial whiteboard muscle memory: **dragging a card immediately lifts and moves its cluster** (and dropping a card onto a Door puts it into that inner room and restores its position); **holding still for 450ms** fills a violet ring and activates link-drawing mode (`is-linking` + crosshair cursor) so dragging draws the dashed line to another card.
  - Lightened canvas cards to 2-line clamped AI gist previews; single-click selects a card into the right-side Inspector, hover/selected swaps the corner date cleanly for a quick-jump `↗` button, and double-click opens the full item directly (Doors still open on single-click).
  - Added a persistent sticky right-side `BoardInspector` beside the canvas showing the full AI summary + clickable `room-point` verbatim quote links, `Concepts here` (click to toggle Spotlight or jump to Concepts), kept `Links` (select linked card or `Edit`), `Still open` questions (`Ask ↗`), and `Open ↗` / `Link to…` / `Ask about this`.
- **Master–Detail `Concepts` workspace (`apps/web/src/RoomConcepts.tsx`, `apps/web/src/conceptsView.ts`, `apps/web/src/storage.ts`):**
  - Left column (~44%): compact toolbar (`Find`, `By topic` ⇄ `Study order` persisted in `noema:concepts-order`, `+ Concept`), indented topic outline tree (`kind-of` / `part-of` nested directly beneath parents via `buildTopicTree`), numbered topological `Study order` (`1`, `2`, `2′` via `buildStudyOrder`), keyboard `ArrowUp`/`ArrowDown` navigation, working topic fold toggles in both modes, drag-and-drop nesting without mid-drag scrolling, and a collapsible unassigned materials tray.
  - Right column (~56%): persistent sticky card Inspector (concept detail drawer with top suggestion banner, `Still open` questions with `Ask ↗`, quotes, materials, source word search, links and actions; or Review / Room Overview when nothing is selected).
  - Accurate directional relations (`conceptRelations` in `conceptsView.ts`): distinguishes outgoing (`builds on X`), incoming passive (`needed for Y`, `explained by Y`, `has example Y`, `includes Y`), symmetric (`contrasts with Z`), and true bidirectional links (`linked both ways with W`).
  - Quiet AI suggestion treatment in the outline (subtle indicator dot instead of dashed cards and repeated inline `Keep · Not this` text).
- **Materials view polish (`apps/web/src/RoomFolders.tsx`):**
  - Added quick filter pills (`All`, `Sources`, `Threads`, `Notes`, `? Still open`) above the Finder tree and harmonized the right preview pane with the sticky card Inspector.
- **Tests:**
  - Added pure unit tests in `apps/web/test/concepts-view.test.ts` (5 tests covering directional links, topic tree indentation/cycles, and study order) and `apps/web/test/board-view.test.ts` (3 tests covering zoom bounds, fit calculation, and spotlight matching across open questions and nested concepts).
  - Updated `e2e/rooms.spec.ts` and `e2e/room-views.spec.ts` for the unified shell and Board workspace, adding acceptance tests for collapsible brief, Materials filters, unified Review, accurate one-way relation labels, side-by-side Concepts Inspector, keyboard navigation, `Study order` topic folding, and Board Spotlight/Zoom/Inspector interactions.

## Verified

- `tsc` across all 4 projects (`packages/core`, `apps/server`, `apps/web`, root `.`): 0 errors.
- Biome lint (`--diagnostic-level=error`) across all modified files: 0 errors (also fixed the pre-existing duplicate `flex-wrap` in `.origin-top`).
- Unit tests (`packages/*/test/**/*.test.ts`, `apps/web/test/**/*.test.ts`): 173/173 passing, including 5/5 `concepts-view.test.ts` and 3/3 `board-view.test.ts`.
- Playwright E2E (`e2e/rooms.spec.ts` + `e2e/room-views.spec.ts`): 20/20 passing in Chromium against the real server and built web app.
- Visual verification: inspected 1400×900 @2x Chromium screenshots across Concepts Overview, Concept Inspector, Study order, Unified Review, Materials view, Board Palace view, and Board Concept Spotlight + Inspector.

## Not verified

- Real DeepSeek model testing on a large course room with many concepts (all tests ran against the fake model).
- Dark theme visual check in browser (uses existing semantic CSS tokens `--paper`, `--sheet`, `--rule`, `--ink`, `--warn`, `--accent`, `--lf-a/b/c`).
- Pre-existing untracked AOCI files and local `pnpm-lock.yaml` edits were left untouched; AOCI index maintenance was not run.

## Next

- Try the redesigned Room workspace (especially `Board` Spotlight + Inspector and `Concepts` `By topic` / `Study order`) on real course rooms on macOS with DeepSeek (M6 dogfooding).
- Decide whether to cherry-pick the remaining non-Room lint fixes from `origin/chore/lint` (without its `RoomView.tsx` polling regression or `Assistant.tsx` scroll regression).
- When ready, push `rooms/calm-workspace` or open a PR (not pushed in this session).
