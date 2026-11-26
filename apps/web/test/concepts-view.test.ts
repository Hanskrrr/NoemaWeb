import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Concept, ConceptLink } from '@noema/core';
import { buildStudyOrder, buildTopicTree, conceptRelations } from '../src/conceptsView.ts';

function makeConcept(id: string, title: string, extra: Partial<Concept> = {}): Concept {
  return {
    id,
    title,
    definition: null,
    scope: null,
    status: 'kept',
    by: 'ai',
    names: [],
    quote: null,
    home: null,
    alsoUnder: [],
    work: { questions: 0, notes: 0, materials: 1 },
    members: [],
    sources: [],
    materials: 1,
    places: 1,
    lost: false,
    also: [],
    ...extra,
  };
}

function makeLink(id: string, from: string, to: string, kind: ConceptLink['kind'], status: ConceptLink['status'] = 'accepted'): ConceptLink {
  return { id, from, to, kind, why: null, status };
}

test('conceptRelations distinguishes outgoing, incoming, symmetric, and true bidirectional links', () => {
  const a = makeConcept('A', 'moss blanket');
  const b = makeConcept('B', 'winter den');
  const c = makeConcept('C', 'ice chamber');
  const d = makeConcept('D', 'spring moss blanket');
  const byId = new Map([a, b, c, d].map((x) => [x.id, x]));

  const links: ConceptLink[] = [
    // Strictly ONE-WAY: C builds on B
    makeLink('l1', 'C', 'B', 'builds-on'),
    // True BIDIRECTIONAL: A <-> B
    makeLink('l2', 'A', 'B', 'builds-on'),
    makeLink('l3', 'B', 'A', 'builds-on'),
    // Symmetric: D contrasts with A
    makeLink('l4', 'D', 'A', 'contrasts-with'),
  ];

  // C -> B is strictly one-way
  assert.deepEqual(
    conceptRelations(c, links, byId).map((r) => r.text),
    ['builds on winter den'],
  );

  // B must NOT falsely claim C is "linked both ways" — only A is mutual, C is incoming
  assert.deepEqual(
    conceptRelations(b, links, byId).map((r) => r.text),
    ['needed for ice chamber', 'linked both ways with moss blanket'],
  );

  // A shows mutual with B and symmetric contrast with D
  assert.deepEqual(
    conceptRelations(a, links, byId).map((r) => r.text),
    ['linked both ways with winter den', 'contrasts with spring moss blanket'],
  );

  // D shows symmetric contrast with A (never "linked both ways")
  assert.deepEqual(
    conceptRelations(d, links, byId).map((r) => r.text),
    ['contrasts with moss blanket'],
  );
});

test('conceptRelations uses passive wording for incoming explains, example-of, and part-of links', () => {
  const target = makeConcept('T', 'attention');
  const ex = makeConcept('E', 'self-attention');
  const expl = makeConcept('X', 'scaling proof');
  const part = makeConcept('P', 'softmax step');
  const byId = new Map([target, ex, expl, part].map((x) => [x.id, x]));
  const links: ConceptLink[] = [
    makeLink('l1', 'E', 'T', 'example-of'),
    makeLink('l2', 'X', 'T', 'explains'),
    makeLink('l3', 'P', 'T', 'part-of'),
  ];

  assert.deepEqual(
    conceptRelations(target, links, byId, 5).map((r) => r.text),
    ['has example self-attention', 'explained by scaling proof', 'includes softmax step'],
  );
  assert.deepEqual(
    conceptRelations(ex, links, byId).map((r) => r.text),
    ['is an example of attention'],
  );
});

test('buildTopicTree indents kind-of and part-of children under their parent and handles missing parents', () => {
  const topicId = 'TOPIC';
  const blanket = makeConcept('B', 'moss blanket', {
    home: { id: topicId, how: 'in', status: 'kept' },
    work: { questions: 1, notes: 2, materials: 2 },
  });
  const spring = makeConcept('S', 'spring moss blanket', {
    home: { id: 'B', how: 'kind-of', status: 'suggested' },
    work: { questions: 0, notes: 1, materials: 1 },
  });
  const fringe = makeConcept('F', 'moss fringe', {
    home: { id: 'S', how: 'part-of', status: 'kept' },
    work: { questions: 0, notes: 1, materials: 1 },
  });
  const den = makeConcept('D', 'winter den', {
    home: { id: topicId, how: 'in', status: 'kept' },
    work: { questions: 2, notes: 1, materials: 2 },
  });

  const rows = buildTopicTree([blanket, spring, fringe, den]);
  assert.deepEqual(
    rows.map((r) => [r.concept.title, r.depth, r.parentVisible]),
    [
      ['winter den', 0, false],
      ['moss blanket', 0, false],
      ['spring moss blanket', 1, true],
      ['moss fringe', 2, true],
    ],
  );

  // When searching filters out parent 'moss blanket', child sits at depth 0 with parentVisible=false
  const filtered = buildTopicTree([spring, fringe]);
  assert.deepEqual(
    filtered.map((r) => [r.concept.title, r.depth, r.parentVisible]),
    [
      ['spring moss blanket', 0, false],
      ['moss fringe', 1, true],
    ],
  );
});

test('buildTopicTree tolerates cycles without hanging', () => {
  const x = makeConcept('X', 'alpha', { home: { id: 'Y', how: 'kind-of', status: 'kept' } });
  const y = makeConcept('Y', 'beta', { home: { id: 'X', how: 'kind-of', status: 'kept' } });
  const rows = buildTopicTree([x, y]);
  assert.equal(rows.length, 2);
});

test('buildStudyOrder numbers prerequisite steps, places contrasting concepts beside, and appends unlinked items', () => {
  const a = makeConcept('A', 'activations');
  const b = makeConcept('B', 'checkpointing');
  const c = makeConcept('C', 'recomputation');
  const d = makeConcept('D', 'unlinked idea');
  const links: ConceptLink[] = [
    makeLink('l1', 'B', 'A', 'builds-on'),
    makeLink('l2', 'C', 'B', 'contrasts-with'),
  ];

  const rows = buildStudyOrder([a, b, c, d], links);
  assert.deepEqual(
    rows.map((r) => ({ title: r.concept.title, step: r.stepLabel, reason: r.stepReason, beside: Boolean(r.beside) })),
    [
      { title: 'activations', step: '1', reason: 'start here', beside: false },
      { title: 'checkpointing', step: '2', reason: 'builds on 1', beside: false },
      { title: 'recomputation', step: '2′', reason: 'beside 2: contrasts', beside: true },
      { title: 'unlinked idea', step: '·', reason: 'not linked yet', beside: false },
    ],
  );
});
