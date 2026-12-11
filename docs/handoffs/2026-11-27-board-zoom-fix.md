# Handoff: Fix Board zoom resize loop (React error #185)

Date: 2026-11-27
Branch: `rooms/calm-workspace` (working tree on top of `4ee3f87`)

## Problem

When viewing a Room in **Board** mode whose placed clusters were more than ~100 px narrower than the viewport, clicking **Zoom out (`−`)** or **Fit** caused React to throw `Minified React error #185` (`Maximum update depth exceeded`) and unmount the workspace.

Root cause in `apps/web/src/RoomView.tsx`:
- `.room-canvas` has `box-sizing: border-box` and `border: 1px solid var(--rule)`.
- When `zoom !== 1`, `RoomView` pins `canvas.style.width = canvasW` where `canvasW = Math.max(maxX + EDGE, roomWidth || 0)`.
- `useLayoutEffect` measured `canvas.current.clientWidth` (which subtracts the 2 px horizontal border), saw `clientWidth === roomWidth - 2`, and called `setRoomWidth(clientWidth)` on every commit—shrinking the canvas by 2 px per synchronous layout pass until hitting `maxX + EDGE` or exceeding React's 50-update depth limit.

## What changed

- `apps/web/src/RoomView.tsx`:
  - Measure `roomWidth` from `mapScroll.current?.clientWidth || canvas.current.offsetWidth` instead of `canvas.current.clientWidth`, eliminating the border-box feedback loop across all zoom levels and Board Inspector open/close transitions.
  - Pass `room={canvasW}` to `<ItemLinks />` so vertical curves route against the full unscaled canvas width.
- `e2e/rooms.spec.ts`:
  - Added regression test `zooming out on a compact board does not hit a resize loop when content is narrower than the viewport` (confirmed failing with blank crash before the fix, passing after).

## Verification

- Typecheck (`tsc -p packages/core && tsc -p apps/server && tsc -p apps/web && tsc -p .`): **0 errors**.
- Lint (`biome lint apps/web/src/RoomView.tsx e2e/rooms.spec.ts`): **0 errors** (2 pre-existing optional-chain warnings in untouched lines).
- Web production build (`vite build apps/web`): **pass**.
- Unit & integration tests: **404 / 404 pass** (`173` core/web + `231` server).
- Browser E2E (`e2e/rooms.spec.ts` + `e2e/room-views.spec.ts`): **21 / 21 pass** (including the new regression test, bringing total E2E tests to 96).
- Live manual verification against `data/demo-palace.db` (Board tab + select card + `Fit` zoom to 71%): **0 page errors / 0 console errors**.

## Not done

- Full 96-test `pnpm e2e` run across unrelated specs was not re-run (only the 21 Rooms/Board E2E tests were re-run after this UI-only change).
- Changes are kept uncommitted in the local working tree on `rooms/calm-workspace` (not pushed or merged to `main`).
