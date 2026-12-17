// A room's thought map as a network (thoughtNetwork.ts, drawn by
// thoughtCanvas.ts): scroll to zoom by meaning, drag to move, point at a
// bubble to read it, click to open it. Replay draws the path your thinking
// took; From chat lays the same questions out as one long chat first, then
// lets them fly into the map.

import type { RoomKind } from '@noema/core';
import { type PointerEvent, useEffect, useMemo, useRef, useState, type WheelEvent } from 'react';
import { ThoughtCanvas } from './thoughtCanvas.ts';
import type { ThoughtLayout } from './thoughtMap.ts';
import { networkFrom } from './thoughtNetwork.ts';

export function ThoughtNetwork({
  layout,
  title,
  onOpen,
  onColumns,
}: {
  layout: ThoughtLayout;
  title?: string;
  onOpen: (kind: RoomKind, id: string) => void;
  onColumns: () => void;
}) {
  const net = useMemo(() => networkFrom(layout, { title }), [layout, title]);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eng = useRef<ThoughtCanvas | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const e = new ThoughtCanvas(el);
    eng.current = e;
    const ro = new ResizeObserver(() => e.resize());
    ro.observe(el);
    const onFull = () =>
      setTimeout(() => {
        e.resize();
        e.cam = e.fitAll();
      }, 60);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      ro.disconnect();
      document.removeEventListener('fullscreenchange', onFull);
      e.destroy();
      eng.current = null;
    };
  }, []);
  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    e.resize();
    e.setNetwork(net);
    e.cam = e.fitAll();
  }, [net]);

  const at = (ev: { clientX: number; clientY: number }) => {
    const r = canvas.current?.getBoundingClientRect();
    return r ? { x: ev.clientX - r.left, y: ev.clientY - r.top } : { x: 0, y: 0 };
  };
  const onWheel = (ev: WheelEvent<HTMLCanvasElement>) => {
    const p = at(ev);
    eng.current?.zoomAt(Math.exp(-ev.deltaY * 0.0015), p.x, p.y);
    setTip(null);
  };
  const onDown = (ev: PointerEvent<HTMLCanvasElement>) => {
    drag.current = { x: ev.clientX, y: ev.clientY, moved: false };
  };
  const onMove = (ev: PointerEvent<HTMLCanvasElement>) => {
    const e = eng.current;
    if (!e) return;
    const d = drag.current;
    if (d && ev.buttons !== 0) {
      const dx = ev.clientX - d.x;
      const dy = ev.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
        d.moved = true;
        ev.currentTarget.setPointerCapture(ev.pointerId);
      }
      if (d.moved) {
        e.pan(dx, dy);
        d.x = ev.clientX;
        d.y = ev.clientY;
        setTip(null);
      }
      return;
    }
    const p = at(ev);
    const n = e.hit(p.x, p.y);
    if ((n?.key ?? null) !== e.hover) {
      e.hover = n?.key ?? null;
      e.redraw();
    }
    setTip(n ? { x: p.x, y: p.y, text: n.full } : null);
  };
  const onUp = (ev: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const p = at(ev);
    const n = eng.current?.hit(p.x, p.y);
    if (n?.open) onOpen(n.open.kind, n.open.id);
  };
  const run = async (f: (e: ThoughtCanvas) => Promise<void>) => {
    const e = eng.current;
    if (!e) return;
    e.stop();
    setBusy(true);
    try {
      await f(e);
    } finally {
      setBusy(false);
    }
  };
  const zoom = (f: number) => {
    const el = canvas.current;
    eng.current?.zoomAt(f, (el?.clientWidth ?? 0) / 2, (el?.clientHeight ?? 0) / 2);
  };
  const fullScreen = () => {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };
  const s = layout.stats;

  return (
    <div className="thought-map is-network" ref={wrap} data-testid="thought-map">
      <div className="thought-bar">
        <p className="thought-stats" data-testid="thought-stats">
          <b>{s.questions}</b> questions · <b>{s.branches}</b> branches · <b>{s.deepest}</b> levels deep ·{' '}
          <b>{s.notes}</b> notes · <b>{s.links}</b> links · <b>{s.concepts}</b> concepts
        </p>
        <div className="thought-legend" aria-hidden>
          <span className="lg-path">your path</span>
          <span className="lg-branch">branch</span>
          <span className="lg-link">link</span>
          <span className="lg-concept">concept</span>
        </div>
        <div className="thought-tools">
          <button
            type="button"
            onClick={() =>
              void run(async (e) => {
                e.clearReplay();
                await e.flyTo(e.fitAll());
                await e.replay();
              })
            }
            data-testid="thought-replay"
            title="Watch the path your thinking took"
          >
            ▶ Replay
          </button>
          <button
            type="button"
            onClick={() => void run((e) => e.fromChat())}
            data-testid="thought-from-chat"
            title="The same questions as one long chat, then as a map"
          >
            From chat
          </button>
          <button type="button" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out">
            −
          </button>
          <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={() => void run((e) => e.flyTo(e.fitAll()))} data-testid="thought-fit">
            Fit
          </button>
          <button type="button" onClick={fullScreen} data-testid="thought-full" title="Full screen">
            ⤢
          </button>
          <button type="button" onClick={onColumns} data-testid="thought-columns" title="Show it as columns">
            Columns
          </button>
        </div>
      </div>
      <div className={`thought-canvas${busy ? ' is-busy' : ''}`}>
        <canvas
          ref={canvas}
          className="thought-net"
          role="img"
          aria-label="Thought map of this room: the first question in the middle, side questions further out"
          data-testid="thought-net"
          onWheel={onWheel}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerLeave={() => setTip(null)}
        />
        {tip && (
          <div className="thought-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
            {tip.text}
          </div>
        )}
      </div>
    </div>
  );
}
