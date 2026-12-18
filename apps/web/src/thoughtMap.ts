// The thought map of a room: the whole outcome of your thinking in it, on one
// canvas. Every question you asked, in order; every side question hanging off
// the exact words it left from, as deep as you went; the path your thinking
// took through them, out into branches and back; the notes you kept, joined to
// where they came from and to each other; and the concepts the AI read in it.
// It is meant to look as complex as the subject is: each piece is readable,
// and each was one simple step. Built from what is stored; no model involved.

import type { ItemLink, MapNode, RoomKind } from '@noema/core';

export type ThoughtKind = 'question' | 'note' | 'concept' | 'source';
export interface ThoughtNode {
  key: string;
  kind: ThoughtKind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  /** Short words for far away: a side question's thread title. */
  label?: string;
  /** A short second line: the answer's headline, or what kind of thing it is. */
  sub: string;
  /** The whole text, for reading it without zooming in. */
  full: string;
  /** What opening it shows. */
  open: { kind: RoomKind; id: string } | null;
  depth: number;
  suggested?: boolean;
  /** How much it matters in the picture: 4 the first question, 3 the main line and the first side questions, 2 the next ring, 1 the rest. */
  rank?: 1 | 2 | 3 | 4;
}
export type ThoughtEdgeKind = 'next' | 'branch' | 'came-from' | 'concept' | ItemLink['kind'];
export interface ThoughtEdge {
  from: string;
  to: string;
  kind: ThoughtEdgeKind;
  label: string | null;
}
export interface ThoughtLayout {
  nodes: ThoughtNode[];
  edges: ThoughtEdge[];
  /** The questions in the order your thinking went: out into each branch and back. */
  path: string[];
  width: number;
  height: number;
  stats: { questions: number; branches: number; deepest: number; notes: number; links: number; concepts: number };
}

export interface ThoughtInput {
  maps: MapNode[];
  notes: Array<{ id: string; title: string; threadId: string | null }>;
  sources: Array<{ id: string; title: string }>;
  concepts: Array<{ id: string; title: string; status: 'suggested' | 'kept'; members: string[] }>;
  itemLinks: Array<Pick<ItemLink, 'from' | 'to' | 'kind' | 'label' | 'status'>>;
  links: Array<{ from: string; to: string; kinds: string[] }>;
}

export const Q = { w: 300, h: 76, col: 400, gap: 16 };
/** The first question, bigger: the whole map starts from it. */
export const ROOT = { w: 360, h: 150 };
const NOTE = { w: 270, h: 58, gap: 14 };
const CONCEPT = { w: 210, h: 40, gap: 12 };
const SOURCE = { w: 260, h: 58, gap: 14 };

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function layoutThought(input: ThoughtInput): ThoughtLayout {
  const nodes: ThoughtNode[] = [];
  const edges: ThoughtEdge[] = [];
  const path: string[] = [];
  const firstOf = new Map<string, string>(); // threadId → its first question's key
  const byKey = new Map<string, ThoughtNode>();
  let branches = 0;
  let deepest = 0;
  const left = input.sources.length > 0 ? SOURCE.w + 160 : 0;

  const add = (n: ThoughtNode) => {
    nodes.push(n);
    byKey.set(n.key, n);
  };

  const place = (node: MapNode, depth: number, top: number): number => {
    deepest = Math.max(deepest, depth);
    let y = top;
    let prev: string | null = null;
    for (const e of node.exchanges) {
      const key = `q:${e.questionId}`;
      if (!firstOf.has(node.threadId)) firstOf.set(node.threadId, key);
      const start = path.length === 0;
      const size = start ? ROOT : Q;
      const rank = start ? 4 : (depth === 0 && prev) || (depth === 1 && !prev) ? 3 : depth === 2 && !prev ? 2 : 1;
      add({
        key,
        kind: 'question',
        x: left + depth * Q.col,
        y,
        w: size.w,
        h: size.h,
        rank,
        title: clip(e.question, 60),
        label: prev ? clip(e.question, 22) : clip(node.title || e.question, 22),
        sub: clip(e.headline ?? e.gist, 44),
        full: `${e.question}\n\n${e.headline ?? clip(e.gist, 160)}`,
        open: { kind: 'thread', id: node.threadId },
        depth,
      });
      path.push(key);
      if (prev) edges.push({ from: prev, to: key, kind: 'next', label: null });
      prev = key;
      let below = y;
      for (const b of e.branches) {
        if (b.exchanges.length === 0) continue;
        branches++;
        edges.push({
          from: key,
          to: `q:${b.exchanges[0]?.questionId}`,
          kind: 'branch',
          label: b.origin ? clip(b.origin.exact, 18) : null,
        });
        below = place(b, depth + 1, below);
      }
      y = Math.max(y + size.h + Q.gap, below);
    }
    return y;
  };

  let y = 0;
  for (const m of input.maps) y = place(m, 0, y) + 60;
  const treeBottom = Math.max(0, y - 60);
  const treeRight = left + (deepest + 1) * Q.col;

  // Notes: beside the questions they came from, in that order, in as many columns as the questions are tall.
  const notesX = treeRight + 140;
  const cameFrom = new Map<string, string>();
  for (const l of input.links) {
    const [a, b] = [l.from, l.to];
    if (!l.kinds.some((k) => k === 'came-from' || k === 'cites')) continue;
    if (a.startsWith('note:') && b.startsWith('thread:')) cameFrom.set(a.slice(5), b.slice(7));
    if (b.startsWith('note:') && a.startsWith('thread:')) cameFrom.set(b.slice(5), a.slice(7));
  }
  const anchorY = (threadId: string | null | undefined) => {
    const k = threadId ? firstOf.get(threadId) : undefined;
    return k ? (byKey.get(k)?.y ?? null) : null;
  };
  const notes = input.notes
    .map((n) => {
      const from = cameFrom.get(n.id) ?? n.threadId;
      return { n, from, at: anchorY(from) };
    })
    .sort((a, b) => (a.at ?? Number.POSITIVE_INFINITY) - (b.at ?? Number.POSITIVE_INFINITY));
  const colH = Math.max(treeBottom, 640);
  let ny = 0;
  let col = 0;
  for (const { n, from, at: want } of notes) {
    if (want !== null) ny = Math.max(ny, want - 4);
    if (ny + NOTE.h > colH && ny > 0) {
      col++;
      ny = 0;
    }
    add({
      key: `note:${n.id}`,
      kind: 'note',
      x: notesX + col * (NOTE.w + 40),
      y: ny,
      w: NOTE.w,
      h: NOTE.h,
      title: clip(n.title || 'Untitled note', 34),
      sub: 'note',
      full: n.title || 'Untitled note',
      open: { kind: 'note', id: n.id },
      depth: 0,
    });
    const q = from ? firstOf.get(from) : undefined;
    if (q) edges.push({ from: q, to: `note:${n.id}`, kind: 'came-from', label: null });
    ny += NOTE.h + NOTE.gap;
  }
  const notesRight = notes.length ? notesX + (col + 1) * (NOTE.w + 40) - 40 : treeRight;

  // Sources, to the left of the questions.
  input.sources.forEach((s, i) => {
    add({
      key: `source:${s.id}`,
      kind: 'source',
      x: 0,
      y: i * (SOURCE.h + SOURCE.gap),
      w: SOURCE.w,
      h: SOURCE.h,
      title: clip(s.title, 32),
      sub: 'source',
      full: s.title,
      open: { kind: 'source', id: s.id },
      depth: 0,
    });
  });

  const at = (ref: { kind: string; id: string }) => {
    if (ref.kind === 'thread') return firstOf.get(ref.id) ?? null;
    const k = `${ref.kind}:${ref.id}`;
    return byKey.has(k) ? k : null;
  };
  let links = 0;
  for (const l of input.itemLinks) {
    if (l.status === 'dismissed') continue;
    const a = at(l.from);
    const b = at(l.to);
    if (!a || !b || a === b) continue;
    edges.push({ from: a, to: b, kind: l.kind, label: l.label });
    links++;
  }

  // Concepts: what the AI read in it, beside what they gather.
  const conceptX = notesRight + 220;
  // A concept is also tied to the questions that name it, the most mentions first (at most 12).
  const questions = nodes.filter((n) => n.kind === 'question');
  const naming = (title: string) => {
    const t = title.trim();
    if (t.length < 2) return [];
    return questions
      .map((q) => [q.full.split(t).length - 1, q.key] as const)
      .filter(([k]) => k > 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 12)
      .map(([, key]) => key);
  };
  const memberKey = (m: string) =>
    m.startsWith('thread:') ? (firstOf.get(m.slice(7)) ?? null) : byKey.has(m) ? m : null;
  const concepts = input.concepts
    .map((c) => {
      const keys = [...new Set([...c.members.map(memberKey).filter((k): k is string => !!k), ...naming(c.title)])];
      const ys = keys.map((k) => byKey.get(k)?.y ?? 0);
      return { c, keys, at: ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : treeBottom };
    })
    .sort((a, b) => (a.c.status === b.c.status ? a.at - b.at : a.c.status === 'kept' ? -1 : 1));
  let cy = 0;
  for (const { c, keys, at: want } of concepts) {
    cy = Math.max(cy, want);
    const key = `concept:${c.id}`;
    add({
      key,
      kind: 'concept',
      x: conceptX,
      y: cy,
      w: CONCEPT.w,
      h: CONCEPT.h,
      title: clip(c.title, 18),
      sub: '',
      full: `${c.title} · concept`,
      open: null,
      depth: 0,
      suggested: c.status === 'suggested',
    });
    for (const k of keys) edges.push({ from: k, to: key, kind: 'concept', label: null });
    cy += CONCEPT.h + CONCEPT.gap;
  }

  const width = Math.max(...nodes.map((n) => n.x + n.w), 1);
  const height = Math.max(...nodes.map((n) => n.y + n.h), 1);
  return {
    nodes,
    edges,
    path,
    width,
    height,
    stats: { questions: path.length, branches, deepest, notes: notes.length, links, concepts: concepts.length },
  };
}

/** A smooth curve from the right side of one box to the left side of another (or around, when they stack). */
export function curve(a: ThoughtNode, b: ThoughtNode): string {
  const ay = a.y + a.h / 2;
  const by = b.y + b.h / 2;
  if (Math.abs(a.x - b.x) < 4) {
    // Same column: bow out to the right.
    const x = a.x + a.w;
    const bow = 40 + Math.min(160, Math.abs(by - ay) / 4);
    return `M${x} ${ay} C${x + bow} ${ay} ${x + bow} ${by} ${x} ${by}`;
  }
  const [s, t] = a.x < b.x ? [a, b] : [b, a];
  const sx = s.x + s.w;
  const sy = s.y + s.h / 2;
  const tx = t.x;
  const ty = t.y + t.h / 2;
  const dx = Math.max(40, (tx - sx) / 2);
  return `M${sx} ${sy} C${sx + dx} ${sy} ${tx - dx} ${ty} ${tx} ${ty}`;
}

/** The path your thinking took, as one line: out into each branch, and dashed back to where you were. */
export function thoughtPath(layout: ThoughtLayout): Array<{ d: string; back: boolean }> {
  const byKey = new Map(layout.nodes.map((n) => [n.key, n]));
  const out: Array<{ d: string; back: boolean }> = [];
  for (let i = 0; i + 1 < layout.path.length; i++) {
    const a = byKey.get(layout.path[i] ?? '');
    const b = byKey.get(layout.path[i + 1] ?? '');
    if (!a || !b) continue;
    if (b.depth > a.depth) {
      out.push({ d: curve(a, b), back: false });
    } else if (b.depth === a.depth) {
      const x = a.x + 22;
      out.push({ d: `M${x} ${a.y + a.h} L${x} ${b.y}`, back: false });
    } else {
      // Back: from the end of a branch to the next question where you were.
      const ax = a.x + 30;
      const bx = b.x + b.w - 30;
      const mid = (a.y + a.h + b.y) / 2;
      out.push({ d: `M${ax} ${a.y + a.h} C${ax} ${mid} ${bx} ${mid - 20} ${bx} ${b.y}`, back: true });
    }
  }
  return out;
}
