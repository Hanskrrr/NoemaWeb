// The thought map as a network: the first question in the middle, each side
// question in a ring further out than the one it left from, notes beside where
// they came from, and concepts tied to every question that names them. Sizes
// follow importance, so from far away only the big ideas show (see
// thoughtCanvas.ts, which draws it). Pure and deterministic: same input, same map.

import type { ThoughtEdge, ThoughtLayout, ThoughtNode } from './thoughtMap.ts';

export type NetKind = 'root' | 'question' | 'note' | 'concept' | 'source';
export interface NetNode {
  key: string;
  kind: NetKind;
  x: number;
  y: number;
  /** Radius as a bubble, when far. */
  r: number;
  /** Size as a card, when near. */
  w: number;
  h: number;
  /** 4 the start, 3 the big questions, 2 the next ring and concepts, 1 the rest. */
  imp: 1 | 2 | 3 | 4;
  /** Short words for far away: a thread's title, a note's title, a concept's name. */
  label: string;
  /** The question itself, or a note's first line. */
  title: string;
  /** The answer's point. */
  sub: string;
  full: string;
  open: ThoughtNode['open'];
  depth: number;
}
export interface NetEdge {
  a: string;
  b: string;
  kind: ThoughtEdge['kind'];
  label: string | null;
}
export interface Network {
  nodes: NetNode[];
  edges: NetEdge[];
  /** The questions in the order the thinking went. */
  path: string[];
  radius: number;
}

const SIZE: Record<string, [number, number, number]> = {
  root: [1300, 3400, 1100],
  q3: [640, 1900, 600],
  q2: [470, 1500, 480],
  q1: [340, 1250, 400],
  note: [300, 1200, 380],
  concept: [260, 1000, 300],
  source: [300, 1200, 380],
};
const RINGS = [0, 2900, 4500, 5800, 6900, 7900, 8800, 9600];
const REST: Partial<Record<string, number>> = { branch: 1250, next: 1050, 'came-from': 900, concept: 2600 };
const PULL: Partial<Record<string, number>> = { branch: 0.9, next: 0.9, 'came-from': 0.8, concept: 0.012 };

/** A room's title, short enough for the middle of its map: the words before ' · ', '(' or ':'. */
export function shortTitle(title: string): string {
  const t = title.split(/ · |\s*[(（:：]/)[0]?.trim() ?? title;
  return t || title;
}

/** Words a question shares with a concept's name, counted; names under two characters are ignored. */
export function mentions(text: string, name: string): number {
  const n = name.trim();
  if (n.length < 2) return 0;
  return text.split(n).length - 1;
}

export function networkFrom(
  layout: ThoughtLayout,
  opts: { mainLine?: boolean; maxConceptLinks?: number; title?: string } = {},
): Network {
  const byKey = new Map(layout.nodes.map((n) => [n.key, n]));
  const kids = new Map<string, string[]>();
  const parent = new Map<string, { key: string; kind: string }>();
  for (const e of layout.edges) {
    if (e.kind !== 'branch' && e.kind !== 'next') continue;
    const list = kids.get(e.from) ?? [];
    list.push(e.to);
    kids.set(e.from, list);
    parent.set(e.to, { key: e.from, kind: e.kind });
  }
  const rootKey = layout.path[0] ?? null;
  // The start's own follow-up questions form the main line: they sit round the start, not in a chain going out.
  const chain: string[] = [];
  for (let k = rootKey; k; ) {
    const next: string | undefined = (kids.get(k) ?? []).find((c) => parent.get(c)?.kind === 'next');
    if (!next) break;
    chain.push(next);
    k = next;
  }
  const mainLine = opts.mainLine ?? chain.length > 0;
  if (rootKey && mainLine) {
    for (const k of chain) {
      const p = parent.get(k);
      if (p)
        kids.set(
          p.key,
          (kids.get(p.key) ?? []).filter((c) => c !== k),
        );
      kids.set(rootKey, [...(kids.get(rootKey) ?? []), k]);
      parent.set(k, { key: rootKey, kind: 'next' });
    }
  }
  // How far out each question sits: one ring per step away from the start.
  const ring = new Map<string, number>();
  const roots = layout.path.filter((k) => !parent.has(k));
  const walk = (k: string, d: number) => {
    if (ring.has(k)) return;
    ring.set(k, d);
    for (const c of kids.get(k) ?? []) walk(c, d + 1);
  };
  roots.forEach((k, i) => {
    walk(k, i === 0 ? 0 : 1);
  });

  const nodes: NetNode[] = [];
  const add = (n: ThoughtNode, kind: NetKind, imp: NetNode['imp'], label: string, size: string) => {
    const [r, w, h] = SIZE[size] ?? [340, 1250, 400];
    const node: NetNode = {
      key: n.key,
      kind,
      x: 0,
      y: 0,
      r,
      w,
      h,
      imp,
      label,
      title: n.title,
      sub: n.sub,
      full: n.full,
      open: n.open,
      depth: ring.get(n.key) ?? 0,
    };
    nodes.push(node);
    return node;
  };
  for (const n of layout.nodes) {
    if (n.kind === 'question') {
      const p = parent.get(n.key);
      const first = !p || p.kind === 'branch';
      const d = n.depth;
      const isRoot = n.key === rootKey;
      const imp: NetNode['imp'] = isRoot
        ? 4
        : mainLine && d === 0
          ? 3
          : d === 1 && first
            ? mainLine
              ? 2
              : 3
            : d <= 2 && first
              ? 2
              : 1;
      add(
        n,
        isRoot ? 'root' : 'question',
        imp,
        isRoot && opts.title ? shortTitle(opts.title) : (n.label ?? n.title),
        isRoot ? 'root' : imp >= 3 ? 'q3' : imp === 2 ? 'q2' : 'q1',
      );
    } else if (n.kind === 'note') add(n, 'note', 1, n.title, 'note');
    else if (n.kind === 'concept') add(n, 'concept', 2, n.title, 'concept');
    else add(n, 'source', 1, n.title, 'source');
  }
  const edges: NetEdge[] = layout.edges.map((e) => ({ a: e.from, b: e.to, kind: e.kind, label: e.label }));
  // Concepts: also every question whose words name the concept, the most first.
  const have = new Set(edges.map((e) => `${e.a}|${e.b}`));
  for (const c of nodes.filter((n) => n.kind === 'concept')) {
    const name = byKey.get(c.key)?.title ?? c.label;
    const hits = nodes
      .filter((q) => q.kind === 'question' || q.kind === 'root')
      .map((q) => [mentions(`${q.full} ${q.sub}`, name), q.key] as const)
      .filter(([k, key]) => k > 0 && !have.has(`${key}|${c.key}`))
      .sort((a, b) => b[0] - a[0])
      .slice(0, opts.maxConceptLinks ?? 12);
    for (const [, key] of hits) edges.push({ a: key, b: c.key, kind: 'concept', label: null });
  }
  place(nodes, edges, kids, ring, roots, nodes.length < 30 ? 0.8 : 1);
  let radius = 0;
  for (const n of nodes) radius = Math.max(radius, Math.hypot(n.x, n.y) + n.r * 2);
  return { nodes, edges, path: layout.path, radius: radius + 300 };
}

function place(
  nodes: NetNode[],
  edges: NetEdge[],
  kids: Map<string, string[]>,
  ring: Map<string, number>,
  roots: string[],
  sc: number,
) {
  const by = new Map(nodes.map((n) => [n.key, n]));
  const leaves = new Map<string, number>();
  const count = (k: string): number => {
    const c = kids.get(k) ?? [];
    const v = c.length ? c.reduce((s, x) => s + count(x), 0) : 1;
    leaves.set(k, v);
    return v;
  };
  // The start in the middle; each subtree gets a wedge as wide as its leaves.
  const seed = (k: string, a0: number, a1: number) => {
    const n = by.get(k);
    if (!n) return;
    const a = (a0 + a1) / 2;
    const R = (RINGS[Math.min(ring.get(k) ?? 0, RINGS.length - 1)] ?? 0) * sc;
    n.x = Math.cos(a) * R;
    n.y = Math.sin(a) * R * 0.82;
    const c = kids.get(k) ?? [];
    const tot = c.reduce((s, x) => s + (leaves.get(x) ?? 1), 0) || 1;
    let cur = a0;
    for (const x of c) {
      const span = ((a1 - a0) * (leaves.get(x) ?? 1)) / tot;
      seed(x, cur, cur + span);
      cur += span;
    }
  };
  const total = roots.reduce((s, k) => s + count(k), 0) || 1;
  let cur = -Math.PI;
  roots.forEach((k, i) => {
    if (i === 0 && roots.length > 1) {
      // the first start sits in the middle; the others share the circle
      seed(k, -Math.PI, -Math.PI + (2 * Math.PI * (leaves.get(k) ?? 1)) / total);
      cur = -Math.PI + (2 * Math.PI * (leaves.get(k) ?? 1)) / total;
      const n = by.get(k);
      if (n) {
        n.x = 0;
        n.y = 0;
      }
      return;
    }
    const span = (2 * Math.PI * (leaves.get(k) ?? 1)) / total;
    seed(k, cur, cur + span);
    cur += span;
  });
  // Everything else starts beside what it is tied to, or on a spiral.
  nodes.forEach((n, i) => {
    if (ring.has(n.key)) return;
    const tie = edges.find((e) => e.b === n.key && ring.has(e.a)) ?? edges.find((e) => e.a === n.key && ring.has(e.b));
    const t = tie ? by.get(tie.a === n.key ? tie.b : tie.a) : undefined;
    const a = i * 2.39996;
    if (t) {
      const out = Math.atan2(t.y, t.x);
      n.x = t.x + Math.cos(out + (i % 3) - 1) * 900;
      n.y = t.y + Math.sin(out + (i % 3) - 1) * 900;
    } else {
      n.x = Math.cos(a) * 9000 * sc;
      n.y = Math.sin(a) * 9000 * sc;
    }
  });
  // Relax: springs along the ties, a push between all, each question kept near its ring.
  const root = roots[0];
  const ringR = (k: string) => (RINGS[Math.min(ring.get(k) ?? 0, RINGS.length - 1)] ?? 0) * sc;
  const links = edges
    .map((e) => {
      const tree = e.kind === 'branch' || e.kind === 'next';
      const rest = tree
        ? Math.max((REST[e.kind] ?? 1050) * sc, Math.abs(ringR(e.a) - ringR(e.b)) * 1.05)
        : (REST[e.kind] ?? 1700) * sc;
      return { a: by.get(e.a), b: by.get(e.b), rest, pull: PULL[e.kind] ?? 0.01 };
    })
    .filter((l) => l.a && l.b);
  const N = nodes.length;
  for (let it = 0; it < 300; it++) {
    const alpha = 1 - it / 300;
    const fx = new Float64Array(N);
    const fy = new Float64Array(N);
    const idx = new Map(nodes.map((n, i) => [n.key, i]));
    for (const l of links) {
      const a = l.a as NetNode;
      const b = l.b as NetNode;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - l.rest) / d) * l.pull * 0.5;
      const ia = idx.get(a.key) ?? 0;
      const ib = idx.get(b.key) ?? 0;
      fx[ia] = (fx[ia] ?? 0) + dx * f;
      fy[ia] = (fy[ia] ?? 0) + dy * f;
      fx[ib] = (fx[ib] ?? 0) - dx * f;
      fy[ib] = (fy[ib] ?? 0) - dy * f;
    }
    for (let i = 0; i < N; i++) {
      const a = nodes[i] as NetNode;
      for (let j = i + 1; j < N; j++) {
        const b = nodes[j] as NetNode;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy || 1;
        const d = Math.sqrt(d2);
        const min = (a.r * 1.55 + 260 + b.r * 1.55 + 260) * sc;
        let f = d < 9000 ? (9000 * 9000 * sc) / d2 / d : 0;
        if (d < min) f += ((min - d) / d) * 0.45;
        fx[i] = (fx[i] ?? 0) - dx * f;
        fy[i] = (fy[i] ?? 0) - dy * f;
        fx[j] = (fx[j] ?? 0) + dx * f;
        fy[j] = (fy[j] ?? 0) + dy * f;
      }
    }
    nodes.forEach((n, i) => {
      if (n.key === root) return;
      let x = n.x + (fx[i] ?? 0) * alpha;
      let y = n.y + (fy[i] ?? 0) * alpha;
      const rg = ring.get(n.key);
      const want =
        rg !== undefined
          ? (RINGS[Math.min(rg, RINGS.length - 1)] ?? 0) * sc
          : n.kind === 'concept'
            ? 4200 * sc
            : 8600 * sc;
      const d = Math.hypot(x, y) || 1;
      const k = rg !== undefined ? 0.45 : 0.03;
      x += (x / d) * (want - d) * k * alpha;
      y += (y / d) * (want - d) * k * alpha;
      n.x = x;
      n.y = y;
    });
  }
  for (const n of nodes) {
    n.x = Math.round(n.x);
    n.y = Math.round(n.y);
  }
}
