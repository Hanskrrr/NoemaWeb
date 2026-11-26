// Pure view models for the Concepts master-detail workspace: directional
// relations, indented topic trees, and numbered study order.

import { type Concept, type ConceptLink, LINK_WORDS, type LinkKind, type PathLink, pathOrder, workWeight } from '@noema/core';

export type ConceptsOrder = 'topic' | 'order';

export interface ConceptRelItem {
  otherId: string;
  otherTitle: string;
  text: string;
  suggested: boolean;
}

export interface ConceptOutlineRow {
  concept: Concept;
  depth: number;
  parentVisible: boolean;
  stepLabel?: string;
  stepReason?: string;
  beside?: boolean;
}

const SYMMETRIC: ReadonlySet<LinkKind> = new Set(['contrasts-with', 'same-question', 'related']);

const INCOMING_WORDS: Record<LinkKind, string> = {
  'builds-on': 'needed for',
  explains: 'explained by',
  'example-of': 'has example',
  'part-of': 'includes',
  'contrasts-with': 'contrasts with',
  'same-question': 'asks the same as',
  related: 'is related to',
};

/**
 * Concise, directionally accurate relations for one concept row.
 * Distinguishes outgoing links, incoming links (passive wording), symmetric
 * links, and true bidirectional links (both A -> B and B -> A exist).
 */
export function conceptRelations(
  c: Concept,
  links: readonly ConceptLink[],
  byId: ReadonlyMap<string, Concept>,
  limit = 2,
): ConceptRelItem[] {
  const out: ConceptRelItem[] = [];
  const seen = new Set<string>();
  for (const l of links) {
    if (l.from !== c.id && l.to !== c.id) continue;
    const isOut = l.from === c.id;
    const otherId = isOut ? l.to : l.from;
    if (otherId === c.id || seen.has(otherId)) continue;
    const other = byId.get(otherId);
    if (!other) continue;
    seen.add(otherId);
    const symmetric = SYMMETRIC.has(l.kind);
    const hasOut = links.some((r) => r.from === c.id && r.to === otherId && !SYMMETRIC.has(r.kind));
    const hasIn = links.some((r) => r.from === otherId && r.to === c.id && !SYMMETRIC.has(r.kind));
    const mutual = !symmetric && hasOut && hasIn;
    const verb = mutual ? 'linked both ways with' : isOut ? LINK_WORDS[l.kind] : INCOMING_WORDS[l.kind];
    out.push({
      otherId,
      otherTitle: other.title,
      text: `${verb} ${other.title}`,
      suggested: l.status === 'suggested',
    });
    if (out.length >= limit) break;
  }
  return out;
}

const byWorkDesc = (a: Concept, b: Concept) => workWeight(b.work) - workWeight(a.work) || a.title.localeCompare(b.title);

/**
 * Build a flat pre-order indented tree for concepts inside one topic.
 * Children whose `home` is another visible concept (`kind-of` / `part-of`)
 * sit indented directly under their parent. Safe against cycles.
 */
export function buildTopicTree(concepts: readonly Concept[]): ConceptOutlineRow[] {
  const ids = new Set(concepts.map((c) => c.id));
  const children = new Map<string, Concept[]>();
  const roots: Concept[] = [];

  for (const c of concepts) {
    const parentId = c.home && c.home.how !== 'in' && ids.has(c.home.id) && c.home.id !== c.id ? c.home.id : null;
    if (parentId) {
      const list = children.get(parentId) ?? [];
      list.push(c);
      children.set(parentId, list);
    } else {
      roots.push(c);
    }
  }

  roots.sort(byWorkDesc);
  for (const list of children.values()) list.sort(byWorkDesc);

  const out: ConceptOutlineRow[] = [];
  const visited = new Set<string>();
  const visit = (c: Concept, depth: number, parentVisible: boolean) => {
    if (visited.has(c.id)) return;
    visited.add(c.id);
    out.push({ concept: c, depth, parentVisible });
    for (const child of children.get(c.id) ?? []) visit(child, depth + 1, true);
  };

  for (const r of roots) visit(r, 0, false);
  // Any concepts trapped in a parent cycle still appear safely at depth 0.
  for (const c of [...concepts].sort(byWorkDesc)) {
    if (!visited.has(c.id)) visit(c, 0, false);
  }
  return out;
}

/**
 * Order concepts into numbered study steps (`1`, `2`, `2′`) using prerequisite
 * links and `kind-of`/`part-of` nesting, appending unlinked concepts cleanly.
 */
export function buildStudyOrder(concepts: readonly Concept[], links: readonly ConceptLink[]): ConceptOutlineRow[] {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const ids = new Set(concepts.map((c) => c.id));
  const pathLinks: PathLink[] = [
    ...links.filter((l) => ids.has(l.from) && ids.has(l.to)).map((l) => ({ from: l.from, to: l.to, kind: l.kind })),
    ...concepts.flatMap((c) =>
      c.home && c.home.how !== 'in' && ids.has(c.home.id) ? [{ from: c.id, to: c.home.id, kind: 'builds-on' as LinkKind }] : [],
    ),
  ];

  const order = pathOrder(
    concepts.map((c) => c.id),
    pathLinks,
  );
  const num = new Map<string, string>();
  order.steps.forEach((s, i) => {
    num.set(s.key, String(i + 1));
    for (const b of s.beside) num.set(b, `${i + 1}′`);
  });

  const reasonAfter = (key: string, after: readonly string[], level: number): string => {
    if (after.length === 0) return level === 0 ? 'start here' : '';
    const parts = after.flatMap((a) => {
      const link = pathLinks.find((l) => l.from === key && l.to === a);
      const n = num.get(a);
      if (!link || !n) return [];
      return [`${LINK_WORDS[link.kind]} ${n}`];
    });
    return parts.join(' · ') || (level === 0 ? 'start here' : '');
  };

  const reasonBeside = (key: string, main: string): string => {
    const link = pathLinks.find((l) => (l.from === key && l.to === main) || (l.to === key && l.from === main));
    const n = num.get(main) ?? '';
    return `beside ${n}: ${link?.kind === 'same-question' ? 'same question' : 'contrasts'}`;
  };

  const out: ConceptOutlineRow[] = [];
  for (const s of order.steps) {
    const c = byId.get(s.key);
    if (c) {
      out.push({
        concept: c,
        depth: 0,
        parentVisible: false,
        stepLabel: num.get(s.key),
        stepReason: reasonAfter(s.key, s.after, s.level),
        beside: false,
      });
    }
    for (const bId of s.beside) {
      const b = byId.get(bId);
      if (b) {
        out.push({
          concept: b,
          depth: 0,
          parentVisible: false,
          stepLabel: num.get(bId),
          stepReason: reasonBeside(bId, s.key),
          beside: true,
        });
      }
    }
  }
  for (const id of order.loose) {
    const c = byId.get(id);
    if (c) {
      out.push({
        concept: c,
        depth: 0,
        parentVisible: false,
        stepLabel: '·',
        stepReason: order.steps.length > 0 ? 'not linked yet' : undefined,
        beside: false,
      });
    }
  }
  return out;
}
