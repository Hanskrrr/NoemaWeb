// A room's thought map (see thoughtMap.ts): drag to move, scroll or the
// buttons to zoom, Fit to see it all, Replay to watch the path your thinking
// took. Every card opens what it stands for.

import type { MapNode, NoteSummary, RoomKind, RoomView as RoomViewData, Source, Thread } from '@noema/core';
import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from 'react';
import { api } from './api.ts';
import { ThoughtNetwork } from './ThoughtNetwork.tsx';
import { curve, layoutThought, type ThoughtEdge, type ThoughtNode, thoughtPath } from './thoughtMap.ts';

const PAD = 60;
const KIND_WORDS: Record<string, string> = {
  explains: 'explains',
  'example-of': 'example of',
  'builds-on': 'builds on',
  'contrasts-with': 'contrasts with',
  'same-question': 'same question',
  'part-of': 'part of',
  related: 'related',
};

export function ThoughtMap({
  view,
  threads,
  notes,
  sources,
  onOpen,
}: {
  view: RoomViewData;
  threads: Thread[];
  notes: NoteSummary[];
  sources: Source[];
  onOpen: (kind: RoomKind, id: string) => void;
}) {
  const members = view.room.members as string[];
  const roots = useMemo(() => {
    const inRoom = new Set(members.filter((m) => m.startsWith('thread:')).map((m) => m.slice(7)));
    const byId = new Map(threads.map((t) => [t.id, t]));
    return [...inRoom].filter((id) => {
      const t = byId.get(id);
      return !t?.parentThreadId || t.splitAt !== null || !inRoom.has(t.parentThreadId);
    });
  }, [members, threads]);
  const rootsKey = roots.join(',');
  const [maps, setMaps] = useState<MapNode[] | null>(null);
  useEffect(() => {
    let gone = false;
    const ids = rootsKey ? rootsKey.split(',') : [];
    void Promise.all(
      ids.map((id) =>
        api.threadMap(id).then(
          (m) => m.root,
          () => null,
        ),
      ),
    ).then((all) => {
      if (!gone) setMaps(all.filter((m): m is MapNode => !!m));
    });
    return () => {
      gone = true;
    };
  }, [rootsKey]);

  const layout = useMemo(() => {
    if (!maps) return null;
    const noteIds = new Set(members.filter((m) => m.startsWith('note:')).map((m) => m.slice(5)));
    const sourceIds = new Set(members.filter((m) => m.startsWith('source:')).map((m) => m.slice(7)));
    return layoutThought({
      maps,
      notes: notes.filter((n) => noteIds.has(n.id)).map((n) => ({ id: n.id, title: n.title, threadId: n.threadId })),
      sources: sources.filter((s) => sourceIds.has(s.id)).map((s) => ({ id: s.id, title: s.title })),
      concepts: view.concepts.map((c) => ({
        id: c.id,
        title: c.title,
        status: c.status,
        members: c.members as string[],
      })),
      itemLinks: view.itemLinks,
      links: view.links,
    });
  }, [maps, members, notes, sources, view.concepts, view.itemLinks, view.links]);

  const [style, setStyle] = useState<'network' | 'columns'>('columns');
  const box = useRef<HTMLDivElement>(null);
  const [cam, setCam] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<string | null>(null);
  const [replay, setReplay] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el || !layout) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const k = Math.min(w / (layout.width + PAD * 2), h / (layout.height + PAD * 2), 1.2);
    setCam({ k, x: (w - layout.width * k) / 2, y: Math.max(PAD * k, (h - layout.height * k) / 2) });
  }, [layout]);
  useEffect(() => fit(), [fit]);
  useEffect(() => {
    const on = () => setTimeout(fit, 60);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, [fit]);
  const startReplay = () => {
    setReplay((r) => r + 1);
    setReplaying(true);
    setTimeout(() => setReplaying(false), 7200);
  };
  const fullScreen = () => {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };

  const zoomAt = (f: number, px: number, py: number) =>
    setCam((c) => {
      const k = Math.min(3, Math.max(0.05, c.k * f));
      return { k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k };
    });
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (e.buttons === 0) {
      drag.current = null;
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
      // Hold the pointer only once the press has become a drag. Holding it
      // on press sends the click to the canvas, so a card never opened.
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (d.moved) setCam((c) => ({ ...c, x: d.cx + dx, y: d.cy + dy }));
  };
  const onUp = () => {
    setTimeout(() => {
      drag.current = null;
    }, 0);
  };

  if (!layout) return <div className="thought-map" ref={wrap} aria-busy data-testid="thought-map" />;
  if (layout.nodes.length === 0)
    return (
      <div className="thought-map is-empty" data-testid="thought-map">
        <p className="hint">
          Ask a question in this room, or put a thread in it. Its thought map grows as you branch, come back and keep
          notes.
        </p>
      </div>
    );

  if (style === 'network')
    return (
      <ThoughtNetwork layout={layout} title={view.room.title} onOpen={onOpen} onColumns={() => setStyle('columns')} />
    );

  const byKey = new Map(layout.nodes.map((n) => [n.key, n]));
  const near = new Set<string>();
  if (hover) {
    near.add(hover);
    for (const e of layout.edges) {
      if (e.from === hover) near.add(e.to);
      if (e.to === hover) near.add(e.from);
    }
  }
  const lit = (e: ThoughtEdge) => !!hover && (e.from === hover || e.to === hover);
  const s = layout.stats;
  const trail = thoughtPath(layout);
  const open = (n: ThoughtNode) => {
    if (drag.current?.moved) return;
    if (n.open) onOpen(n.open.kind, n.open.id);
  };

  return (
    <div className="thought-map" ref={wrap} data-testid="thought-map">
      <div className="thought-bar">
        <p className="thought-stats" data-testid="thought-stats">
          <b>{s.questions}</b> questions · <b>{s.branches}</b> branches · <b>{s.deepest}</b> levels deep ·{' '}
          <b>{s.notes}</b> notes · <b>{s.links}</b> links · <b>{s.concepts}</b> concepts
        </p>
        <div className="thought-legend" aria-hidden>
          <span className="lg-path">your path</span>
          <span className="lg-back">back</span>
          <span className="lg-branch">branch</span>
          <span className="lg-link">link</span>
          <span className="lg-concept">concept</span>
        </div>
        <div className="thought-tools">
          <button
            type="button"
            onClick={startReplay}
            data-testid="thought-replay"
            title="Watch the path your thinking took"
          >
            ▶ Replay
          </button>
          <button
            type="button"
            onClick={() => zoomAt(1 / 1.25, (box.current?.clientWidth ?? 0) / 2, (box.current?.clientHeight ?? 0) / 2)}
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => zoomAt(1.25, (box.current?.clientWidth ?? 0) / 2, (box.current?.clientHeight ?? 0) / 2)}
            aria-label="Zoom in"
          >
            +
          </button>
          <button type="button" onClick={fit} data-testid="thought-fit">
            Fit
          </button>
          <button type="button" onClick={fullScreen} data-testid="thought-full" title="Full screen">
            ⤢
          </button>
          <button
            type="button"
            onClick={() => setStyle('network')}
            data-testid="thought-network"
            title="Show it as a network"
          >
            Network
          </button>
        </div>
      </div>
      <div
        className={`thought-canvas${cam.k < 0.6 ? ' is-far' : ''}${hover ? ' is-focus' : ''}${replaying ? ' is-replay' : ''}`}
        style={{ '--k': cam.k } as CSSProperties}
        ref={box}
        onWheel={onWheel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <svg width="100%" height="100%" role="img" aria-label="Thought map of this room">
          <g transform={`translate(${cam.x} ${cam.y}) scale(${cam.k})`}>
            <g className="tm-edges">
              {layout.edges.map((e, i) => {
                const a = byKey.get(e.from);
                const b = byKey.get(e.to);
                if (!a || !b || e.kind === 'next') return null;
                const d = curve(a, b);
                const cls =
                  e.kind === 'branch'
                    ? 'branch'
                    : e.kind === 'came-from'
                      ? 'from'
                      : e.kind === 'concept'
                        ? 'concept'
                        : 'link';
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: edges have no id of their own
                  <g key={i} className={`tm-edge ${cls}${lit(e) ? ' is-lit' : ''}`}>
                    <path d={d} />
                    {(e.kind === 'branch' || cls === 'link') && (e.label || KIND_WORDS[e.kind]) && (
                      <text
                        x={(Math.min(a.x + a.w, b.x + b.w) + Math.max(a.x, b.x)) / 2}
                        y={(a.y + a.h / 2 + b.y + b.h / 2) / 2 - 6}
                        textAnchor="middle"
                      >
                        {e.kind === 'branch' ? `“${e.label}”` : (e.label ?? KIND_WORDS[e.kind])}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
            <g className="tm-trail" key={replay}>
              {trail.map((t, i) => (
                <path
                  // biome-ignore lint/suspicious/noArrayIndexKey: the trail is in order
                  key={i}
                  d={t.d}
                  className={t.back ? 'back' : 'out'}
                  pathLength={1}
                  style={replay ? { animationDelay: `${(i * 6) / Math.max(1, trail.length)}s` } : undefined}
                  data-replay={replay ? '' : undefined}
                />
              ))}
            </g>
            <g className="tm-nodes">
              {layout.nodes.map((n) => (
                // biome-ignore lint/a11y/useSemanticElements: an SVG card that opens what it stands for
                <g
                  key={n.key}
                  className={`tm-node ${n.kind} rank-${n.rank ?? 1}${n.suggested ? ' is-suggested' : ''}${hover && !near.has(n.key) ? ' is-dim' : ''}`}
                  transform={`translate(${n.x} ${n.y})`}
                  onPointerEnter={(e) => {
                    setHover(n.key);
                    const r = box.current?.getBoundingClientRect();
                    if (r) setTip({ x: e.clientX - r.left, y: e.clientY - r.top, text: n.full });
                  }}
                  onPointerLeave={() => {
                    setHover((h) => (h === n.key ? null : h));
                    setTip(null);
                  }}
                  onClick={() => open(n)}
                  role="button"
                  tabIndex={-1}
                  data-testid={`thought-${n.kind}`}
                >
                  <rect width={n.w} height={n.h} rx={n.kind === 'concept' ? n.h / 2 : 10} />
                  <foreignObject width={n.w} height={n.h}>
                    <div className="tm-text">
                      {n.kind === 'question' && <span className="tm-label">{n.label ?? n.title}</span>}
                      <span className="tm-title">{n.title}</span>
                      {n.sub && n.kind === 'question' && <span className="tm-sub">{n.sub}</span>}
                      {n.kind !== 'question' && n.kind !== 'concept' && <span className="tm-sub">{n.sub}</span>}
                    </div>
                  </foreignObject>
                </g>
              ))}
            </g>
          </g>
        </svg>
        {tip && cam.k < 0.9 && (
          <div
            className="thought-tip"
            style={{ left: Math.min(tip.x + 14, (box.current?.clientWidth ?? 800) - 340), top: tip.y + 14 }}
          >
            {tip.text}
          </div>
        )}
      </div>
    </div>
  );
}
