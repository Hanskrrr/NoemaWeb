// Pure view helpers for the Board (spatial Knowledge Palace): zoom clamping,
// fit-to-viewport calculation, and spotlight filtering by open questions or concept.

import type { RoomView as RoomViewData } from '@noema/core';

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 1.25;
export const ZOOM_STEP = 0.15;

export type BoardFocus = { kind: 'all' } | { kind: 'open' } | { kind: 'concept'; id: string };

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 100) / 100;
}

/**
 * Compute a clean zoom level (never magnifying past 100%) so a spatial canvas
 * of `(contentW, contentH)` fits inside `(viewportW, viewportH)`.
 */
export function fitZoom(contentW: number, contentH: number, viewportW: number, viewportH: number): number {
  if (contentW <= 0 || contentH <= 0 || viewportW <= 0 || viewportH <= 0) return 1;
  const raw = Math.min(1, viewportW / contentW, viewportH / contentH);
  return clampZoom(raw);
}

/**
 * Return the set of card keys (`kind:id`) that match the active Board spotlight,
 * or null when no spotlight is active (`kind: 'all'`).
 */
export function boardFocusMatches(view: RoomViewData, focus: BoardFocus): ReadonlySet<string> | null {
  if (focus.kind === 'all') return null;
  if (focus.kind === 'concept') {
    const c = view.concepts.find((x) => x.id === focus.id);
    if (!c) return new Set();
    // Include members of the concept and any child concepts nested under it.
    const ids = new Set<string>([c.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const other of view.concepts) {
        if (!ids.has(other.id) && other.home && ids.has(other.home.id)) {
          ids.add(other.id);
          grew = true;
        }
      }
    }
    const keys = new Set<string>();
    for (const item of view.concepts) {
      if (!ids.has(item.id)) continue;
      for (const m of item.members) keys.add(m);
    }
    return keys;
  }
  // focus.kind === 'open': cards with unreturned side questions OR open brief questions.
  const openBrief = new Set(
    (view.brief?.open ?? []).flatMap((o) => (o.item && o.item.kind !== 'room' ? [`${o.item.kind}:${o.item.id}`] : [])),
  );
  const keys = new Set<string>();
  for (const cl of view.clusters) {
    for (const card of cl.cards) {
      const k = `${card.kind}:${card.id}`;
      if ((card.kind !== 'note' && card.marks.open > 0) || openBrief.has(k)) keys.add(k);
    }
  }
  return keys;
}
