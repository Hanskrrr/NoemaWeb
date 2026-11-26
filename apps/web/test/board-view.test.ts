import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RoomView } from '@noema/core';
import { boardFocusMatches, clampZoom, fitZoom } from '../src/boardView.ts';

test('clampZoom bounds zoom cleanly between 0.5 and 1.25', () => {
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(clampZoom(1.9), 1.25);
  assert.equal(clampZoom(0.854), 0.85);
  assert.equal(clampZoom(Number.NaN), 1);
});

test('fitZoom scales large boards down to fit viewport and never zooms past 100%', () => {
  assert.equal(fitZoom(800, 500, 1200, 700), 1);
  assert.equal(fitZoom(1600, 600, 1000, 700), 0.63);
  assert.equal(fitZoom(3000, 2000, 800, 600), 0.5);
});

test('boardFocusMatches spotlights open questions and concept members including nested sub-concepts', () => {
  const view = {
    brief: {
      text: 'Brief',
      open: [{ question: 'Why?', item: { kind: 'note', id: 'N1' } }],
      at: '2026-11-26',
      fresh: true,
    },
    clusters: [
      {
        key: 'source:S1',
        x: 24,
        y: 24,
        cards: [
          { kind: 'source', id: 'S1', title: 'Paper', explicit: true, via: null, quote: null, marks: { questions: 2, open: 1, at: '' } },
          { kind: 'thread', id: 'T1', title: 'Thread', explicit: false, via: 'source:S1', quote: null, marks: { questions: 1, open: 0, at: '' } },
        ],
      },
      {
        key: 'note:N1',
        x: 400,
        y: 24,
        cards: [{ kind: 'note', id: 'N1', title: 'Note', explicit: true, via: null, quote: null, marks: { questions: 0, open: 0, at: '' } }],
      },
    ],
    concepts: [
      {
        id: 'C1',
        title: 'parent',
        home: null,
        members: ['source:S1'],
      },
      {
        id: 'C2',
        title: 'child',
        home: { id: 'C1', how: 'kind-of', status: 'kept' },
        members: ['note:N1'],
      },
    ],
  } as unknown as RoomView;

  assert.equal(boardFocusMatches(view, { kind: 'all' }), null);

  const open = boardFocusMatches(view, { kind: 'open' });
  assert.deepEqual([...(open ?? [])].sort(), ['note:N1', 'source:S1']);

  const byConcept = boardFocusMatches(view, { kind: 'concept', id: 'C1' });
  assert.deepEqual([...(byConcept ?? [])].sort(), ['note:N1', 'source:S1']);

  const leafOnly = boardFocusMatches(view, { kind: 'concept', id: 'C2' });
  assert.deepEqual([...(leafOnly ?? [])], ['note:N1']);
});
