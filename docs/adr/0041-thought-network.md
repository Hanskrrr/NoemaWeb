# 0041. The thought map as a network, with zoom by meaning

Date: 2026-12-18. Status: accepted for the Grand Final on 19 December; to be confirmed in review.

## Context

At the qualification day (12 December) the Thought map (ADR 0040) showed the whole outcome of a room, but as columns of small cards. The feedback after it:
- "a conversation is actually a map": show the lines, and the move from scattered messages to a network, early;
- "Money" should be big, the main nodes clear, and the links meaningful (many to many);
- an infinite canvas, more than a mind map, where a picture shows different things at different sizes.

## Decision

- **The Thought map opens as a network** (`ThoughtNetwork.tsx`). The column view stays one click away (**Columns**), and comes back with **Network**.
- **The layout** is a pure function in `thoughtNetwork.ts`, on top of `layoutThought`:
  - the first question sits in the middle, named after the room;
  - each side question sits in a ring one further out than the one it left from;
  - the start's own follow-up questions (its main line) sit round it;
  - notes sit near where they came from;
  - a few rounds of springs and pushes keep things apart.
  - It is deterministic: the same room gives the same map.
- **Size follows importance:**
  - 4: the start;
  - 3: the main line, or the first side questions;
  - 2: the next ring, and concepts;
  - 1: the rest.
- **Zoom by meaning** (`thoughtCanvas.ts`, drawn on a canvas):
  - far away, bubbles, with only the big ideas named;
  - closer, every question named;
  - up close, each bubble opens into a card with the question and the point of its answer.
- **Concepts are tied many to many.** Besides the members the AI recorded, a concept is tied to every question whose words name it (at most 12, the most mentions first).
- **Three actions:**
  - **Replay** draws the path of thinking in gold.
  - **From chat** lays the same questions out as one long chat, in the order they were asked, then flies them into the map.
  - **Click** opens what a bubble stands for.
- **Built only from what is stored.** There are no model calls, and no new endpoint, table or migration.

## Consequences

- **The picture is drawn, not made of DOM elements**, so it cannot be searched with Ctrl+F. Screen readers get a label on the canvas. The column view still has the DOM cards.
- **The layout is O(n²) per round.** It takes about 40 ms for a room of 80 items, and is memoised per room view.
- **Not covered:**
  - there are no e2e tests yet;
  - unit tests cover the layout (`test/thought-network.test.ts`);
  - the canvas was checked by hand in Chromium.

## How to reverse

1. In `ThoughtMap.tsx`, set the default style back to `'columns'`, or remove the `network` branch.
2. Delete `ThoughtNetwork.tsx`, `thoughtNetwork.ts`, `thoughtCanvas.ts` and their test.
3. Delete the "network" block at the end of `styles.css`.

Nothing is stored, so nothing needs migrating.

## Update, 18 December: columns again, polished

The founder's call after seeing the network: the column map is the form to keep. The network looked like "another mind map". So the Thought map opens as **columns** again. The network stays one click away (**Network**).

The column map is polished in `thoughtMap.ts` and `styles.css`:
- the first question is a bigger card in navy (`ROOT`, rank 4);
- the main line and the first side questions are marked in gold (rank 3);
- zoomed out (scale under 0.6), each question card shows only its short title, large;
- a concept is also tied to the questions that name it (at most 12, the most mentions first). This gives the many-to-many lines in both views.
