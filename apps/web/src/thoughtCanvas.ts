// Draws a thought network (thoughtNetwork.ts) on a canvas, with zoom by
// meaning: far away, bubbles sized by importance with only the big ideas
// named; closer, every question named; up close, each bubble opens into a card
// with the question and the point of its answer. Also: a camera that glides,
// the thinking path replayed in gold, focus on one thing and what it touches,
// and the conversation laid out as one long chat that flies into the map.

import type { NetEdge, NetNode, Network } from './thoughtNetwork.ts';

const FONT = '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif';
const C = {
  bg: '#F7F5F0',
  navy: '#003366',
  ink: '#1b2733',
  gold: '#A68238',
  noteBar: '#C9A24A',
  conceptInk: '#5B46B0',
};
const BUB: Record<string, [string, string]> = {
  root: [C.navy, C.navy],
  question: ['#ffffff', 'rgba(0,51,102,0.55)'],
  note: ['#FFF3D6', '#C9A24A'],
  concept: ['#E8E1FA', '#8C78D8'],
  source: ['#E9F3EC', '#4b7a5d'],
};
const CARD: Record<string, { fill: string; ink: string; sub: string; r: number }> = {
  root: { fill: C.navy, ink: '#fff', sub: '#E9D9AE', r: 0.5 },
  question: { fill: '#fff', ink: C.ink, sub: C.gold, r: 0.12 },
  note: { fill: '#FFF8E6', ink: '#3d3220', sub: '#8a6d2c', r: 0.08 },
  concept: { fill: '#EFEAFB', ink: C.conceptInk, sub: '#6E56C8', r: 0.5 },
  source: { fill: '#F4F7F4', ink: '#244031', sub: '#4b7a5d', r: 0.08 },
};
const CHAT = { w: 3400, h: 900, gap: 260 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

interface Tween {
  t0: number;
  dur: number;
  fn: (p: number) => void;
  done: () => void;
}

export class ThoughtCanvas {
  cam = { x: 0, y: 0, k: 0.05 };
  hover: string | null = null;
  focus: Set<string> | null = null;
  hub: string | null = null;
  dim = 0;
  pathProg = 0;
  visited = new Set<string>();
  private net: Network = { nodes: [], edges: [], path: [], radius: 1 };
  private by = new Map<string, NetNode>();
  private pos = new Map<string, { x: number; y: number }>();
  private chatMix = new Map<string, number>();
  private chatFrame = 0;
  private tweens: Tween[] = [];
  private wraps = new Map<string, string[]>();
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private raf = 0;
  private dirty = true;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    this.ctx = ctx;
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  setNetwork(net: Network) {
    this.net = net;
    this.by = new Map(net.nodes.map((n) => [n.key, n]));
    this.pos.clear();
    this.chatMix.clear();
    this.redraw();
  }
  destroy() {
    cancelAnimationFrame(this.raf);
  }
  redraw() {
    this.dirty = true;
  }
  resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.redraw();
  }
  get busy() {
    return this.tweens.length > 0;
  }

  // ---- camera
  fitBox(x0: number, y0: number, x1: number, y1: number, margin = 0.06) {
    const k = Math.min(
      (this.w * (1 - 2 * margin)) / Math.max(1, x1 - x0),
      (this.h * (1 - 2 * margin)) / Math.max(1, y1 - y0),
    );
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k };
  }
  fitAll(margin = 0.05) {
    const ns = this.net.nodes;
    if (!ns.length) return { x: 0, y: 0, k: 0.05 };
    const x0 = Math.min(...ns.map((n) => n.x - n.r * 1.6));
    const x1 = Math.max(...ns.map((n) => n.x + n.r * 1.6));
    const y0 = Math.min(...ns.map((n) => n.y - n.r * 1.6));
    const y1 = Math.max(...ns.map((n) => n.y + n.r * 2.2));
    return this.fitBox(x0, y0, x1, y1, margin);
  }
  zoomAt(f: number, sx: number, sy: number) {
    const k = clamp(this.cam.k * f, 0.004, 3);
    const wx = this.cam.x + (sx - this.w / 2) / this.cam.k;
    const wy = this.cam.y + (sy - this.h / 2) / this.cam.k;
    this.cam.k = k;
    this.cam.x = wx - (sx - this.w / 2) / k;
    this.cam.y = wy - (sy - this.h / 2) / k;
    this.redraw();
  }
  pan(dx: number, dy: number) {
    this.cam.x -= dx / this.cam.k;
    this.cam.y -= dy / this.cam.k;
    this.redraw();
  }
  tween(dur: number, fn: (p: number) => void): Promise<void> {
    return new Promise((done) => {
      if (dur <= 0) {
        fn(1);
        done();
        this.redraw();
        return;
      }
      this.tweens.push({ t0: performance.now(), dur, fn, done });
      this.redraw();
    });
  }
  stop() {
    for (const t of this.tweens.splice(0)) {
      t.fn(1);
      t.done();
    }
  }
  flyTo(to: { x: number; y: number; k: number }, dur?: number) {
    const c0 = { ...this.cam };
    const ux = to.x - c0.x;
    const uy = to.y - c0.y;
    const u1 = Math.hypot(ux, uy);
    const lk0 = Math.log(c0.k);
    const lk1 = Math.log(to.k);
    // far hops zoom out a little on the way, so you see where you are going
    const lift = Math.max(0, Math.log((u1 * Math.min(c0.k, to.k)) / Math.max(this.w, this.h)));
    const D = dur ?? clamp(800 + Math.abs(lk1 - lk0) * 450 + lift * 400, 800, 2600);
    return this.tween(D, (p) => {
      const e = ease(p);
      const kk = Math.exp(lerp(lk0, lk1, e) - lift * Math.sin(Math.PI * e) * 0.8);
      const f = Math.abs(lk1 - lk0) < 1e-6 ? e : (1 / c0.k - 1 / Math.exp(lerp(lk0, lk1, e))) / (1 / c0.k - 1 / to.k);
      this.cam.k = kk;
      this.cam.x = c0.x + ux * clamp(f, 0, 1);
      this.cam.y = c0.y + uy * clamp(f, 0, 1);
    });
  }

  // ---- what the map does
  async replay(ms = 9000) {
    const ids = this.net.path;
    this.visited = new Set();
    await this.tween(ms, (p) => {
      this.pathProg = p;
      const upto = Math.floor(p * Math.max(0, ids.length - 1));
      for (let i = 0; i <= upto; i++) {
        const id = ids[i];
        if (id) this.visited.add(id);
      }
    });
  }
  clearReplay() {
    this.pathProg = 0;
    this.visited = new Set();
    this.redraw();
  }
  async setFocus(key: string | null, dur = 500) {
    if (key) {
      const s = new Set([key]);
      for (const e of this.net.edges) {
        if (e.a === key) s.add(e.b);
        if (e.b === key) s.add(e.a);
      }
      this.focus = s;
      this.hub = this.by.get(key)?.kind === 'concept' ? key : null;
    }
    const from = this.dim;
    const to = key ? 1 : 0;
    await this.tween(dur, (p) => {
      this.dim = lerp(from, to, p);
    });
    if (!key) {
      this.focus = null;
      this.hub = null;
    }
  }
  /** The same questions as one long chat, in the order they were asked, flying out into the map. */
  async fromChat() {
    this.clearReplay();
    const order = [...new Set(this.net.path)];
    const y0 = -((order.length - 1) * (CHAT.h + CHAT.gap)) / 2;
    const col = new Map(order.map((k, i) => [k, { x: 0, y: y0 + i * (CHAT.h + CHAT.gap) }]));
    for (const n of this.net.nodes) if (!col.has(n.key)) this.chatMix.set(n.key, 2); // hidden until the end
    for (const [k, p] of col) {
      this.chatMix.set(k, 1);
      this.pos.set(k, p);
    }
    this.chatFrame = 1;
    const top = col.get(order[0] ?? '') ?? { x: 0, y: 0 };
    this.cam = { x: 0, y: top.y + 1200, k: (this.h * 0.84) / 3100 };
    const last = col.get(order[order.length - 1] ?? '') ?? top;
    await this.tween(Math.min(5000, 700 + order.length * 220), (p) => {
      this.cam.y = top.y + 1200 + (last.y - top.y - 2400) * ease(p);
    });
    await this.flyTo(this.fitBox(-CHAT.w, top.y - CHAT.h, CHAT.w, last.y + CHAT.h, 0.04), 1200);
    void this.tween(500, (p) => {
      this.chatFrame = 1 - p;
    });
    const fly = this.flyTo(this.fitAll(), 2600);
    await Promise.all(
      order.map(
        (k, i) =>
          new Promise<void>((res) => {
            const n = this.by.get(k);
            const from = col.get(k);
            if (!n || !from) return res();
            setTimeout(() => {
              void this.tween(1700, (p) => {
                const e = ease(p);
                this.chatMix.set(k, 1 - e);
                this.pos.set(k, { x: lerp(from.x, n.x, e), y: lerp(from.y, n.y, e) });
              }).then(() => {
                this.pos.delete(k);
                this.chatMix.delete(k);
                res();
              });
            }, i * 70);
          }),
      ),
    );
    await fly;
    const rest = [...this.chatMix.keys()];
    await this.tween(600, (p) => {
      for (const k of rest) this.chatMix.set(k, 2 - p);
    });
    this.chatMix.clear();
  }

  /** The node under a point on screen, or null. */
  hit(sx: number, sy: number): NetNode | null {
    const k = this.cam.k;
    let best: NetNode | null = null;
    for (const n of this.net.nodes) {
      const [cx, cy] = this.toScreen(n.x, n.y);
      const rs = Math.max(n.r * k, 5);
      const m = this.morph(n);
      const hw = lerp(rs, (n.w * k) / 2, m);
      const hh = lerp(rs, (n.h * k) / 2, m);
      if (Math.abs(sx - cx) <= hw && Math.abs(sy - cy) <= hh) {
        if (!best || n.imp >= best.imp) best = n;
      }
    }
    return best;
  }

  // ---- drawing
  private toScreen(x: number, y: number): [number, number] {
    return [(x - this.cam.x) * this.cam.k + this.w / 2, (y - this.cam.y) * this.cam.k + this.h / 2];
  }
  private P(n: NetNode) {
    return this.pos.get(n.key) ?? n;
  }
  private morph(n: NetNode) {
    if (n.kind === 'root') return 0;
    const m0 = clamp((n.w * this.cam.k * 0.05 - 10.5) / 6, 0, 1);
    return m0 * m0 * (3 - 2 * m0);
  }
  private loop(t: number) {
    for (const tw of this.tweens.slice()) {
      const p = Math.min(1, (t - tw.t0) / tw.dur);
      tw.fn(p);
      if (p >= 1) {
        this.tweens.splice(this.tweens.indexOf(tw), 1);
        tw.done();
      }
    }
    if (this.dirty || this.tweens.length) {
      this.dirty = false;
      this.draw();
    }
    this.raf = requestAnimationFrame(this.loop);
  }
  private wrap(text: string, maxW: number, px: number, weight: number) {
    const key = `${text}|${Math.round((maxW / px) * 100)}|${weight}`;
    const got = this.wraps.get(key);
    if (got) return got;
    const ctx = this.ctx;
    ctx.font = `${weight} 100px ${FONT}`;
    const s = px / 100;
    const lines: string[] = [];
    let cur = '';
    for (const t of text.match(/[A-Za-z0-9'’.,:;!?%\-+=/()$]+\s*|\s+|./gu) ?? []) {
      const test = cur + t;
      if (ctx.measureText(test).width * s > maxW && cur) {
        lines.push(cur.trim());
        cur = t.trimStart();
      } else cur = test;
    }
    if (cur.trim()) lines.push(cur.trim());
    this.wraps.set(key, lines);
    return lines;
  }
  private text(
    lines: string[],
    x: number,
    y: number,
    px: number,
    color: string,
    weight: number,
    max: number,
    align: CanvasTextAlign,
    lh = 1.32,
  ) {
    const ctx = this.ctx;
    ctx.font = `${weight} ${px}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    const L = lines.slice(0, max);
    if (lines.length > max && L.length) L[L.length - 1] = `${(L[L.length - 1] ?? '').slice(0, -1)}…`;
    L.forEach((l, i) => {
      ctx.fillText(l, x, y + i * px * lh);
    });
    return L.length * px * lh;
  }
  private draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    this.grid();
    this.chatWindow();
    for (const e of this.net.edges) this.edge(e);
    this.path();
    const order = this.net.nodes
      .slice()
      .sort(
        (a, b) =>
          Number(a.kind === 'concept') - Number(b.kind === 'concept') ||
          a.imp - b.imp ||
          Number(a.key === this.hover) - Number(b.key === this.hover),
      );
    for (const n of order) this.node(n);
  }
  private grid() {
    const k = this.cam.k;
    let step = 200;
    while (step * k < 22) step *= 5;
    const a = Math.min(1, (step * k - 22) / 30);
    this.ctx.fillStyle = `rgba(0,51,102,${0.1 * a})`;
    const x0 = this.cam.x - this.w / 2 / k;
    const y0 = this.cam.y - this.h / 2 / k;
    for (let x = Math.floor(x0 / step) * step; x < x0 + this.w / k; x += step)
      for (let y = Math.floor(y0 / step) * step; y < y0 + this.h / k; y += step) {
        const [sx, sy] = this.toScreen(x, y);
        this.ctx.fillRect(sx - 0.7, sy - 0.7, 1.4, 1.4);
      }
  }
  private chatWindow() {
    if (this.chatFrame <= 0.01) return;
    const ctx = this.ctx;
    const fw = (CHAT.w + 900) * this.cam.k;
    const [cx] = this.toScreen(0, 0);
    const x = cx - fw / 2;
    ctx.globalAlpha = this.chatFrame;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.roundRect(x, 12, fw, this.h - 24, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,25,51,0.12)';
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x + 24, this.h - 86, fw - 48, 50, 25);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,25,51,0.18)';
    ctx.stroke();
    ctx.font = `400 15px ${FONT}`;
    ctx.fillStyle = '#9CA3AF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Message…', x + 48, this.h - 61);
    ctx.globalAlpha = 1;
  }
  private alpha(n: NetNode) {
    const mix = this.chatMix.get(n.key) ?? 0;
    if (mix > 1) return 2 - mix;
    return 1;
  }
  private edge(e: NetEdge) {
    const a = this.by.get(e.a);
    const b = this.by.get(e.b);
    if (!a || !b) return;
    const ctx = this.ctx;
    const k = this.cam.k;
    const style: Record<string, [string, number, number, number[] | null]> = {
      branch: [C.navy, 0.5, 7, null],
      next: [C.navy, 0.45, 5, [24, 18]],
      'came-from': [C.gold, 0.5, 4, null],
      concept: ['#6E56C8', 0.22, 3, null],
    };
    let [col, al, lw, dash] = style[e.kind] ?? ['#2E8B57', 0.42, 4, null];
    al *=
      Math.min(this.alpha(a), this.alpha(b)) *
      (1 - Math.max(Math.min(1, this.chatMix.get(a.key) ?? 0), Math.min(1, this.chatMix.get(b.key) ?? 0)));
    if (this.focus) {
      const f =
        this.focus.has(a.key) &&
        this.focus.has(b.key) &&
        (this.hub === null || a.key === this.hub || b.key === this.hub || !this.hub);
      al *= f ? 1.8 : 1 - 0.85 * this.dim;
      if (f && e.kind === 'concept') al = Math.max(al, 0.75 * this.dim + al * (1 - this.dim));
    }
    if (al <= 0.005) return;
    const pa = this.P(a);
    const pb = this.P(b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const [x1, y1] = this.toScreen(pa.x, pa.y);
    const [mx, my] = this.toScreen((pa.x + pb.x) / 2 - dy * 0.12, (pa.y + pb.y) / 2 + dx * 0.12);
    const [x2, y2] = this.toScreen(pb.x, pb.y);
    ctx.globalAlpha = Math.min(1, al);
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(0.8, lw * k);
    ctx.setLineDash(dash ? dash.map((d) => Math.max(2, d * k)) : []);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (e.kind === 'branch' && e.label && 44 * k >= 9) {
      const px = Math.min(44 * k, 20);
      const lx = (x1 + 2 * mx + x2) / 4;
      const ly = (y1 + 2 * my + y2) / 4;
      ctx.font = `italic 400 ${px}px ${FONT}`;
      const t = `“${e.label}”`;
      const tw = ctx.measureText(t).width;
      ctx.globalAlpha = Math.min(1, (44 * k - 9) / 5) * Math.min(1, al * 2);
      ctx.fillStyle = 'rgba(247,245,240,0.92)';
      ctx.fillRect(lx - tw / 2 - 4, ly - px * 0.65, tw + 8, px * 1.3);
      ctx.fillStyle = C.navy;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t, lx, ly);
    }
    ctx.globalAlpha = 1;
  }
  private path() {
    const ids = this.net.path;
    if (this.pathProg <= 0 || ids.length < 2) return;
    const ctx = this.ctx;
    const k = this.cam.k;
    const total = ids.length - 1;
    const upto = this.pathProg * total;
    ctx.strokeStyle = C.gold;
    ctx.lineCap = 'round';
    for (let i = 0; i < Math.min(total, Math.ceil(upto)); i++) {
      const a = this.by.get(ids[i] ?? '');
      const b = this.by.get(ids[i + 1] ?? '');
      if (!a || !b) continue;
      const f = Math.min(1, upto - i);
      const [x1, y1] = this.toScreen(a.x, a.y);
      const [x2, y2] = this.toScreen(b.x, b.y);
      const back = b.depth < a.depth;
      ctx.globalAlpha = back ? 0.55 : 0.9;
      ctx.lineWidth = Math.max(2.5, 14 * k);
      ctx.setLineDash(back ? [Math.max(4, 30 * k), Math.max(4, 24 * k)] : []);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(lerp(x1, x2, f), lerp(y1, y2, f));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  private node(n: NetNode) {
    const ctx = this.ctx;
    const k = this.cam.k;
    const p = this.P(n);
    let a = this.alpha(n);
    if (this.focus) a *= this.focus.has(n.key) ? 1 : 1 - 0.8 * this.dim;
    if (a <= 0.01) return;
    const mix = Math.min(1, this.chatMix.get(n.key) ?? 0);
    const [cx, cy] = this.toScreen(p.x, p.y);
    if (mix > 0.001 && (this.chatMix.get(n.key) ?? 0) <= 1) this.chatCard(n, cx, cy, mix, a);
    if (mix > 0.999) return;
    a *= 1 - mix;
    const rs = n.r * k;
    const big = Math.max(rs, (n.w * k) / 2);
    if (cx + big < -250 || cx - big > this.w + 250 || cy + big < -250 || cy - big > this.h + 250) return;
    const m = this.morph(n);
    const w = lerp(2 * rs, n.w * k, m);
    const h = lerp(2 * rs, n.h * k, m);
    const st = CARD[n.kind] ?? (CARD.question as (typeof CARD)[string]);
    const rad = lerp(rs, Math.min(n.h * k * st.r, (n.h * k) / 2), m);
    const [fill, ring] = BUB[n.kind] ?? (BUB.question as [string, string]);
    const visited = this.visited.has(n.key);
    const hovered = this.hover === n.key;
    ctx.globalAlpha = a;
    if (rs < 1.6) {
      ctx.fillStyle = ring;
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
      ctx.globalAlpha = 1;
      return;
    }
    if (rs > 6) {
      ctx.shadowColor = 'rgba(0,25,51,0.12)';
      ctx.shadowBlur = Math.min(22, rs * 0.35);
      ctx.shadowOffsetY = Math.min(5, rs * 0.06);
    }
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, rad);
    ctx.fillStyle = m > 0.5 ? st.fill : fill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = clamp((n.imp >= 3 ? 0.11 : 0.07) * rs, 1, 5) * (visited || hovered ? 1.8 : 1);
    ctx.strokeStyle = visited || hovered ? C.gold : n.imp >= 3 && n.kind === 'question' ? C.gold : ring;
    ctx.stroke();
    if (m > 0.6 && n.kind === 'note') {
      ctx.fillStyle = C.noteBar;
      ctx.fillRect(cx - w / 2, cy - h * 0.38, Math.max(2, 10 * k), h * 0.76);
    }
    if (m < 1) {
      ctx.globalAlpha = a * (1 - m);
      if (n.kind === 'root') {
        // the room's name, on one line if it fits, else two smaller ones
        let px = rs * 0.4;
        let lines = this.wrap(n.label, rs * 1.7, px, 700);
        if (lines.length > 1) {
          px = rs * 0.28;
          lines = this.wrap(n.label, rs * 1.6, px, 700);
        }
        const nl = Math.min(lines.length, 2);
        if (px >= 6) this.text(lines, cx, cy - (nl * px * 1.12) / 2, px, '#fff', 700, 2, 'center', 1.12);
      } else {
        const inside = clamp((rs - 46) / 3, 0, 1);
        const px =
          n.imp >= 3 ? clamp(rs * 0.62, 12, 24) : n.imp === 2 ? clamp(rs * 0.62, 9, 18) : clamp(rs * 0.72, 0, 15);
        const show = n.imp >= 3 || hovered ? 1 : clamp((px - 8.5) / 2.5, 0, 1);
        const ink =
          n.kind === 'concept' ? C.conceptInk : n.kind === 'note' ? '#7a5b1c' : n.imp >= 3 ? C.navy : '#2a3d52';
        if (show > 0 && inside < 1) {
          ctx.globalAlpha = a * (1 - m) * show * (1 - inside);
          const maxc = rs < 22 && n.imp < 3 && !hovered ? 10 : 40;
          const L = n.label.length > maxc ? `${n.label.slice(0, maxc - 1)}…` : n.label;
          const fpx = Math.max(px, hovered ? 13 : 0);
          ctx.font = `${n.imp >= 2 ? 700 : 600} ${fpx}px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          const ly = cy + rs + Math.max(3, fpx * 0.3);
          ctx.lineWidth = Math.max(3, fpx * 0.32);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(247,245,240,0.94)';
          ctx.strokeText(L, cx, ly);
          ctx.fillStyle = ink;
          ctx.fillText(L, cx, ly);
        }
        if (inside > 0) {
          ctx.globalAlpha = a * (1 - m) * inside;
          const ip = clamp(rs * 0.25, 10, 30);
          const lines = this.wrap(n.label, rs * 1.55, ip, 700);
          const nl = Math.min(lines.length, 3);
          this.text(lines, cx, cy - (nl * ip * 1.22) / 2, ip, ink, 700, 3, 'center', 1.22);
        }
      }
    }
    if (m > 0) {
      ctx.globalAlpha = a * m;
      const sw = n.w * k;
      const sh = n.h * k;
      const pad = Math.min(sw, sh) * 0.12;
      const px = sw * 0.05;
      const tx = cx - sw / 2 + pad + (n.kind === 'note' ? 8 * k : 0);
      const tw = sw - 2 * pad - (n.kind === 'note' ? 8 * k : 0);
      let ty = cy - sh / 2 + pad * 0.9;
      ty +=
        this.text(
          this.wrap(n.label, tw, px * 1.05, 700),
          tx,
          ty,
          px * 1.05,
          n.kind === 'concept' ? C.conceptInk : C.navy,
          700,
          1,
          'left',
          1.25,
        ) +
        px * 0.3;
      const body = n.kind === 'question' ? n.title : n.sub;
      if (body)
        ty += this.text(this.wrap(body, tw, px * 0.82, 400), tx, ty, px * 0.82, st.ink, 400, 2, 'left') + px * 0.25;
      if (n.kind === 'question' && n.sub && ty < cy + sh / 2 - px)
        this.text(this.wrap(`→ ${n.sub}`, tw, px * 0.8, 600), tx, ty, px * 0.8, C.gold, 600, 1, 'left');
    }
    if (this.hub === n.key) {
      ctx.globalAlpha = 1;
      const R = Math.max(rs, 14) + 8;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(110,86,200,0.55)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.font = `700 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(247,245,240,0.96)';
      ctx.strokeText(n.label, cx, cy - R - 10);
      ctx.fillStyle = C.conceptInk;
      ctx.fillText(n.label, cx, cy - R - 10);
    }
    ctx.globalAlpha = 1;
  }
  private chatCard(n: NetNode, cx: number, cy: number, mix: number, a: number) {
    const ctx = this.ctx;
    const k = this.cam.k;
    const sw = CHAT.w * k * (0.55 + 0.45 * mix);
    const sh = CHAT.h * k * (0.55 + 0.45 * mix);
    if (cy + sh < -50 || cy - sh > this.h + 50) return;
    ctx.globalAlpha = a * mix;
    const px = Math.max(1, sw * 0.022);
    const x0 = cx - sw / 2;
    const y0 = cy - sh / 2;
    const q = this.wrap(n.title || n.label, sw * 0.6, px, 400).slice(0, 3);
    ctx.font = `400 ${px}px ${FONT}`;
    const qw = Math.max(0, ...q.map((l) => ctx.measureText(l).width));
    const bw = qw + px * 1.6;
    const bh = q.length * px * 1.35 + px;
    ctx.beginPath();
    ctx.roundRect(x0 + sw - bw, y0, bw, bh, px * 0.9);
    ctx.fillStyle = '#E6ECF4';
    ctx.fill();
    this.text(q, x0 + sw - bw + px * 0.8, y0 + px * 0.5, px, C.ink, 400, 3, 'left', 1.35);
    let ty = y0 + bh + px * 0.9;
    ty +=
      this.text(this.wrap(n.sub || '', sw * 0.92, px * 1.02, 700), x0, ty, px * 1.02, C.ink, 700, 1, 'left', 1.35) +
      px * 0.25;
    ctx.fillStyle = 'rgba(27,39,51,0.13)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.roundRect(x0, ty + i * px * 1.45, sw * (i === 2 ? 0.55 : 0.92 - i * 0.07), px * 0.62, px * 0.3);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
