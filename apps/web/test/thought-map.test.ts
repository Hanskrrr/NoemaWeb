import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MapNode } from '@noema/core';
import { layoutThought, thoughtPath } from '../src/thoughtMap.ts';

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
  title: threadId,
  origin: exact ? { messageId: 'm', exact } : null,
  split: false,
  mergedIntoId: null,
  exchanges,
});

const deep = node('t0', [
  ex('Q1', 'Why does money not always become spending?', [
    node('t1', [ex('Q2', 'What is a deposit?', [node('t2', [ex('Q3', 'Who owes me?')], 'owes')])], 'deposit'),
  ]),
  ex('Q4', 'And velocity?'),
]);

test('every question gets a card, branches sit one column further right', () => {
  const l = layoutThought({ maps: [deep], notes: [], sources: [], concepts: [], itemLinks: [], links: [] });
  const q = (id: string) => l.nodes.find((n) => n.key === `q:${id}`);
  assert.equal(l.stats.questions, 4);
  assert.equal(l.stats.branches, 2);
  assert.equal(l.stats.deepest, 2);
  assert.ok((q('Q2')?.x ?? 0) > (q('Q1')?.x ?? 0));
  assert.ok((q('Q3')?.x ?? 0) > (q('Q2')?.x ?? 0));
  // the next question of the main line comes below everything its branches took
  assert.ok((q('Q4')?.y ?? 0) > (q('Q3')?.y ?? 0));
  assert.deepEqual(l.path, ['q:Q1', 'q:Q2', 'q:Q3', 'q:Q4']);
  const branch = l.edges.find((e) => e.kind === 'branch' && e.to === 'q:Q2');
  assert.equal(branch?.label, 'deposit');
});

test('the path goes out into branches and comes back once', () => {
  const l = layoutThought({ maps: [deep], notes: [], sources: [], concepts: [], itemLinks: [], links: [] });
  const t = thoughtPath(l);
  assert.equal(t.length, 3);
  assert.deepEqual(
    t.map((s) => s.back),
    [false, false, true],
  );
});

test('notes sit beside the question they came from; links and concepts join what is there', () => {
  const l = layoutThought({
    maps: [deep],
    notes: [
      { id: 'N1', title: 'Deposits', threadId: 't1' },
      { id: 'N2', title: 'Elsewhere', threadId: 'other' },
    ],
    sources: [],
    concepts: [{ id: 'C1', title: 'deposit money', status: 'kept', members: ['note:N1', 'thread:t2'] }],
    itemLinks: [
      {
        from: { kind: 'note', id: 'N1' },
        to: { kind: 'note', id: 'N2' },
        kind: 'builds-on',
        label: null,
        status: 'accepted',
      },
    ],
    links: [],
  });
  const n1 = l.nodes.find((n) => n.key === 'note:N1');
  const q2 = l.nodes.find((n) => n.key === 'q:Q2');
  assert.ok(n1 && q2 && Math.abs(n1.y - q2.y) < 10);
  assert.ok(l.edges.some((e) => e.kind === 'came-from' && e.from === 'q:Q2' && e.to === 'note:N1'));
  assert.ok(l.edges.some((e) => e.kind === 'builds-on'));
  assert.equal(l.edges.filter((e) => e.kind === 'concept').length, 2);
  assert.equal(l.stats.links, 1);
  assert.equal(l.stats.concepts, 1);
});

test('an empty room has nothing to draw', () => {
  const l = layoutThought({ maps: [], notes: [], sources: [], concepts: [], itemLinks: [], links: [] });
  assert.equal(l.nodes.length, 0);
  assert.equal(l.stats.questions, 0);
});
