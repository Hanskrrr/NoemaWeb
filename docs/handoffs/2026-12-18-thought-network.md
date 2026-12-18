# Handoff: the Thought map as a network (18 Dec)

**Branch:** `rooms/thought-network`, on top of `rooms/thought-map` (`fa7516f`). **Why:** ADR 0041.

## What changed

- **New:** `apps/web/src/thoughtNetwork.ts` (pure layout), `thoughtCanvas.ts` (canvas renderer), `ThoughtNetwork.tsx` (the view), `test/thought-network.test.ts` (6 tests).
- **`thoughtMap.ts`:** each question card also carries a short `label` (its thread's title for the first question of a thread).
- **`ThoughtMap.tsx`:** opens as a network by default. **Columns** switches to the old view, and **Network** switches back.
- **`styles.css`:** a short "network" block at the end.

## Checked

- **Type check:** all 4 projects pass.
- **Unit tests:** 414 of 414 pass.
- **Build:** passes.
- **Biome:** clean on the changed and new files. Other files in the repo still have older Biome findings, which were not touched.
- **In Chromium**, with the fake model on the grown demo notebook, in the 货币流通 room, with no console errors:
  - the network shows;
  - wheel zoom changes what is named;
  - full screen works;
  - Replay draws the path;
  - From chat runs;
  - pointing shows the full text;
  - clicking the middle opens `/t/<root thread>`.

## Not done

- **There are no e2e tests** for the network view.
- **Maps inside maps** (all rooms on one canvas) is only in the Grand Final show (`product/grand-final-2026-12-19/`), not yet in the app.

## Update, 18 Dec afternoon: columns by default, polished

- **The default is columns again.** The founder kept the column form, and the network is one click away.
- **`thoughtMap.ts`:**
  - the first question is a bigger card (`ROOT`, 360×150);
  - each question card has a `rank` (4 the start, 3 the main line and the first side questions, 2 the next ring, 1 the rest);
  - concepts are also tied to the questions that name them.
- **`styles.css`:**
  - rank 4 is navy;
  - rank 3 has a gold border;
  - under a scale of 0.6 (`is-far`), question cards show only their short title, large.
- **Checks:** type check, unit tests and build pass. The view was checked in Chromium on the 货币流通 room.
