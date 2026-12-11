# 0040. The thought map: show the whole outcome of a room's thinking

Date: 2026-12-11. Status: accepted for the pitch on 12 December; to be confirmed in review.

## Context

On 21 November we dropped a zoomable map of a room because it was "even harder to navigate" (see the 26 November handoff). We tried to navigate *by* it.

At the final presentation on 28 November, the teacher's feedback was different: show the complicated outcome of the process and don't simplify it. It is hard to read for a stranger, but readable for the person who made it. The founder agreed, as long as each step stays easy.

The pitch for 12 December is built on that line: "Don't simplify the world; make each step simple."

## Decision

- **What it is.** Each room gets one more view, **Thought map** (`✷`), beside Materials, Concepts and Board. It draws, on one canvas:
  - every question in the room's threads, in order;
  - every side question, hanging off the exact words it left from, as deep as it went;
  - the path the thinking took, out into each branch and dashed back;
  - the notes, beside the question they came from;
  - the links between things;
  - the concepts the AI read.
- **It is a picture of the outcome, not a way to navigate.** You still open a card to work in it.
  - Pointing at a card shows its whole text, so it is readable without zooming.
  - **Replay** draws the path in order.
  - **⤢** shows it full screen.
- **Built only from what is stored:** thread maps (`/api/threads/:id/map`) and the room view. There are no model calls and no new endpoint, table or migration.
- **The layout is a pure function** in `apps/web/src/thoughtMap.ts`, with unit tests. Questions go in columns by depth, notes in columns beside them, concepts on the right.

## Consequences

- A room with many questions looks complex on purpose. This is the opposite of the 21 November choice for the Board, which stays calm.
- **The layout is simple.** It is tree columns, not force-directed. Very wide rooms get tall, so Fit and zoom are needed.
- **Not yet covered:** there is no e2e test for this view yet. Unit tests cover the layout.

## How to reverse

1. Remove the `thought` mode from `MODES` in `RoomView.tsx`.
2. Delete `ThoughtMap.tsx`, `thoughtMap.ts`, its test, and the "thought map" block at the end of `styles.css`.

Nothing is stored, so nothing needs migrating.
