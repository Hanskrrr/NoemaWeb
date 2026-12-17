import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MapNode } from '@noema/core';
import { layoutThought } from '../src/thoughtMap.ts';
import { mentions, networkFrom, shortTitle } from '../src/thoughtNetwork.ts';

const ex = (id: string, q: string, branches: MapNode[] = []) => ({
  index: 0,
  questionId: id,
  question: q,
  answerId: `a${id}`,
  headline: null,
  gist: 'answer',
  status: 'done' as const,
  branches,
});
const node = (threadId: string, exchanges: ReturnType<typeof ex>[], exact: string | null = null): MapNode => ({
  threadId,
  title: `title of ${threadId}`,
  origin: exact ? { messageId: 'm', exact } : null,
  split: false,
  mergedIntoId: null,
  exchanges,
});
const deep = node('t0', [
  ex('Q1', 'Why does money not always become spending?', [
    node('t1', [ex('Q2', 'What is a deposit?', [node('t2', [ex('Q3', 'Who owes me a deposit?')], 'owes')])], 'deposit'),
    node('t3', [ex('Q5', 'What is velocity?')], 'velocity'),
  ]),
  ex('Q4', 'And velocity of money?'),
]);
const input = {
  maps: [deep],
  notes: [{ id: 'n1', title: 'Deposits are debts', threadId: 't1' }],
  sources: [],
  concepts: [{ id: 'c1', title: 'velocity', status: 'kept' as const, members: [] }],
  itemLinks: [],
  links: [],
};

test('the first question sits in the middle and is the biggest', () => {
  const n = networkFrom(layoutThought(input));
  const root = n.nodes.find((x) => x.key === 'q:Q1');
  assert.equal(root?.kind, 'root');
  assert.equal(root?.imp, 4);
  assert.deepEqual([root?.x, root?.y], [0, 0]);
  for (const x of n.nodes) assert.ok(x.r <= (root?.r ?? 0));
});

test('each side question sits further out than the one it left from', () => {
  const n = networkFrom(layoutThought(input));
  const d = (k: string) => {
    const x = n.nodes.find((y) => y.key === k);
    return Math.hypot(x?.x ?? 0, x?.y ?? 0);
  };
  assert.ok(d('q:Q2') > d('q:Q1'));
  assert.ok(d('q:Q3') > d('q:Q2'));
  assert.equal(n.nodes.find((x) => x.key === 'q:Q2')?.label, 'title of t1');
});

test('the same input gives the same map', () => {
  const a = networkFrom(layoutThought(input));
  const b = networkFrom(layoutThought(input));
  assert.deepEqual(
    a.nodes.map((x) => [x.key, x.x, x.y]),
    b.nodes.map((x) => [x.key, x.x, x.y]),
  );
});

test('a concept is tied to every question that names it', () => {
  const n = networkFrom(layoutThought(input));
  const tied = n.edges.filter((e) => e.kind === 'concept' && e.b === 'concept:c1').map((e) => e.a);
  assert.deepEqual(tied.sort(), ['q:Q4', 'q:Q5']);
  assert.equal(mentions('velocity and velocity', 'velocity'), 2);
  assert.equal(mentions('V is short', 'V'), 0);
});

test("the start's follow-up questions form the main line round it", () => {
  const n = networkFrom(layoutThought(input));
  const q4 = n.nodes.find((x) => x.key === 'q:Q4');
  assert.equal(q4?.imp, 3);
  assert.equal(n.nodes.find((x) => x.key === 'q:Q2')?.imp, 2);
});

test("the middle carries the room's short name", () => {
  assert.equal(shortTitle('货币流通 · 完整案例 (Money Circulation)'), '货币流通');
  assert.equal(shortTitle('Machine Learning Systems: MAIE 5532'), 'Machine Learning Systems');
  assert.equal(shortTitle('A week in Japan'), 'A week in Japan');
  const n = networkFrom(layoutThought(input), { title: 'Money (week 3)' });
  assert.equal(n.nodes.find((x) => x.kind === 'root')?.label, 'Money');
});
