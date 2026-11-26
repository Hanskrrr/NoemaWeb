# Handoff 2026-11-26: calm Room workspace (slim shell, master–detail Concepts, unified Review)

Branch `rooms/calm-workspace`, branched from `notebook-features` (`3a9fb3c`). Pure frontend presentation/UX redesign: no server, schema, migration, contract or ADR changes.

## Why

The previous Room screen stacked 5 layers of chrome above the content (header with 7 controls, a 180px permanent `RoomBrief` box, a duplicate `concepts-bar` with a second `Read again` button, two separate Review systems, inline `Keep · Not this` repetition on every card/topic, and a floating bottom Ask bar that overlapped content). Concepts had already been redesigned several times because large cards cannot cleanly carry tree hierarchy, dependency order, material counts and AI approval UI simultaneously.

## What changed

- **Slim Room shell (`apps/web/src/RoomView.tsx`, `styles.css`):**
  - Converged top mode switcher to two primary views: **Materials** (`folders`) and **Concepts** (`concepts`); **Board** and **Path** remain accessible in the `⋯` room menu (and appear as an active pill when selected), alongside `Choose what is in it…`, `Read again with AI` (when up to date), `Arrange map`, `Merge into…`, and `Delete room`.
  - Removed the duplicate `concepts-bar` and duplicate `Read again` button: one AI read/update button and one `Stop` button live in the Room header.
  - Made `RoomBrief` a calm 1-line collapsible strip (clamped brief text + clickable `? N open` pill); expands on demand for full brief prose, clickable open questions and `Find sources for these`. Unread rooms show a 1-line cost strip instead of a tall banner.
  - Unified all AI suggestions (concepts, placements, material links, and web finds) into one `Review N` panel with section actions and a top-level `Keep all`.
  - Kept the `RoomView` polling dependency (`[busy, view, load]`) intact with an explicit `biome-ignore` explanation so real-model readings keep polling past 700ms.
  - Turned the bottom `CreateHere` bar into a clean docked footer with bottom body clearance so content and drawer buttons are never cut off.
- **Master–Detail `Concepts` workspace (`apps/web/src/RoomConcepts.tsx`, `apps/web/src/conceptsView.ts`, `apps/web/src/storage.ts`):**
  - Left column (~44%): compact toolbar (`Find`, `By topic` ⇄ `Study order` persisted in `noema:concepts-order`, `+ Concept`), indented topic outline tree (`kind-of` / `part-of` nested directly beneath parents via `buildTopicTree`), numbered topological `Study order` (`1`, `2`, `2′` via `buildStudyOrder`), keyboard `ArrowUp`/`ArrowDown` navigation, working topic fold toggles in both modes, drag-and-drop nesting without mid-drag scrolling, and a collapsible unassigned materials tray.
  - Right column (~56%): persistent sticky card Inspector (concept detail drawer with top suggestion banner, `Still open` questions with `Ask ↗`, quotes, materials, source word search, links and actions; or Review / Room Overview when nothing is selected).
  - Accurate directional relations (`conceptRelations` in `conceptsView.ts`): distinguishes outgoing (`builds on X`), incoming passive (`needed for Y`, `explained by Y`, `has example Y`, `includes Y`), symmetric (`contrasts with Z`), and true bidirectional links (`linked both ways with W`).
  - Quiet AI suggestion treatment in the outline (subtle indicator dot instead of dashed cards and repeated inline `Keep · Not this` text).
- **Materials view polish (`apps/web/src/RoomFolders.tsx`):**
  - Added quick filter pills (`All`, `Sources`, `Threads`, `Notes`, `? Still open`) above the Finder tree and harmonized the right preview pane with the sticky card Inspector.
- **Tests:**
  - Added pure unit tests in `apps/web/test/concepts-view.test.ts` (5 tests covering directional links, topic tree indentation/cycles, and study order).
  - Updated `e2e/rooms.spec.ts` and `e2e/room-views.spec.ts` for the unified shell and added end-to-end acceptance coverage for collapsible brief, Materials filter pills, unified Review, accurate one-way relation labels, side-by-side Inspector geometry, keyboard navigation, and `Study order` topic folding.

## Verified

- `tsc` across all 4 projects (`packages/core`, `apps/server`, `apps/web`, root `.`): 0 errors.
- Biome lint (`--diagnostic-level=error`) across all modified files: 0 errors (also fixed the pre-existing duplicate `flex-wrap` in `.origin-top`).
- Unit tests (`packages/*/test/**/*.test.ts`, `apps/web/test/**/*.test.ts`): all passing, including 5/5 new `concepts-view.test.ts` tests.
- Playwright E2E (`e2e/rooms.spec.ts` + `e2e/room-views.spec.ts`): 19/19 passing in Chromium against the real server and built web app.
- Visual verification: inspected 1400×900 @2x Chromium screenshots across Concepts Overview, Concept Inspector, Study order, Unified Review, and Materials view.

## Not verified

- Real DeepSeek model testing on a large course room with many concepts (all tests ran against the fake model).
- Dark theme visual check in browser (uses existing semantic CSS tokens `--paper`, `--sheet`, `--rule`, `--ink`, `--warn`, `--accent`).
- Pre-existing untracked AOCI files and local `pnpm-lock.yaml` edits were left untouched; AOCI index maintenance was not run.

## Next

- Try the redesigned Room workspace on real course rooms on macOS with DeepSeek (M6 dogfooding), especially checking how `By topic` and `Study order` feel with 20+ real concepts.
- Decide whether to cherry-pick the remaining non-Room lint fixes from `origin/chore/lint` (without its `RoomView.tsx` polling regression or `Assistant.tsx` scroll regression).
- When ready, commit and push `rooms/calm-workspace` (not pushed in this session).
