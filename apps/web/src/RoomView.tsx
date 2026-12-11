// A room (ADR 0026): what is learnt about one subject, as a map. Things that
// belong together are one cluster: a source with the threads asked about it
// and the notes made from them. Each card says what was done there: questions
// asked, side questions not come back from. Lines join clusters only where
// something links them, and say how. Clusters stay where they are put: Noema
// places new ones, and you move them by dragging (or Alt+arrow keys).
// Rooms in rooms (ADR 0032): a room inside this one is a door, showing what it
// holds and its brief; it opens that room, and a card dropped on it goes in.

import {
  type Concept,
  type Curve,
  HOW_WORDS,
  type ItemLink,
  LINK_KINDS,
  LINK_WORDS,
  type LinkKind,
  type NoteSummary,
  type Room,
  placeClusters,
  placeLabels,
  type RoomKind,
  type RoomView as RoomViewData,
  roomLinkWords,
  settleClusters,
  type Source,
  type Thread,
  threadOf,
  ulid,
  type VaultTarget,
  workWeight,
  wouldLoop,
} from '@noema/core';
import {
  type CSSProperties,
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ApiFailure, api } from './api.ts';
import { type BoardFocus, boardFocusMatches, clampZoom, fitZoom, ZOOM_STEP } from './boardView.ts';
import { openMenu } from './ContextMenu.tsx';
import { deleteItems, useItems } from './itemMenu.ts';
import { addDropped, droppedItem, droppedRoom, isItemDrag, isOutsideDrag, isRoomDrag, takeOutsideDrop } from './drag.ts';
import { EditableTitle } from './EditableTitle.tsx';
import { Orb } from './LivingFrame.tsx';
import { WebFinds } from './MessageView.tsx';
import { isTopic, RoomConcepts, workLine } from './RoomConcepts.tsx';
import { RoomFolders } from './RoomFolders.tsx';
import { type PathNode, RoomPath } from './RoomPath.tsx';
import { roomMenu, useRooms } from './Rooms.tsx';
import { ThoughtMap } from './ThoughtMap.tsx';
import { CONCEPT_GLYPH, type Door, day, GLYPH, holdsOf, kindName, marksOf, plural, type RoomCard, refOf } from './roomText.ts';
import { keys, storage } from './storage.ts';

const WIDTH = 264;
// Columns stand far enough apart for the words of a link between them; a
// cluster that grows into the one below pushes it down (ADR 0027 addendum).
const GAP = 128;
const ROW_GAP = 48;
const SETTLE_GAP = 24;
const EDGE = 24;
const STEP = 24;
/** Held this long without moving, a card enters link-drawing mode; moved at once, it lifts and drags its cluster. */
const HOLD_MS = 450;

type Spot = { x: number; y: number };
type Box = { x: number; y: number; w: number; h: number };
type Cluster = RoomViewData['clusters'][number];
/** A door's place on the map is kept by "room:id", beside the clusters' "kind:id". */
const doorKey = (id: string) => `room:${id}`;
const isDoorKey = (key: string) => key.startsWith('room:');

/** The ways to see a room: Materials, Concepts, and Board (spatial palace) are primary; Path stays available in the room menu. */
export type RoomMode = 'folders' | 'concepts' | 'path' | 'board' | 'thought';
const MODES: Array<{ mode: RoomMode; label: string; glyph: string; title: string; primary: boolean }> = [
  { mode: 'folders', label: 'Materials', glyph: '☰', title: 'Rooms inside, sources, threads and notes as a filterable list', primary: true },
  { mode: 'concepts', label: 'Concepts', glyph: '◎', title: 'Key ideas in a topic tree or study order, with a live inspector', primary: true },
  { mode: 'board', label: 'Board', glyph: '▦', title: 'Your spatial knowledge palace: clusters, doors, heat and hand-drawn AI links', primary: true },
  {
    mode: 'thought',
    label: 'Thought map',
    glyph: '✷',
    title: 'The whole outcome of your thinking here: every question, branch, return, note, link and concept, on one canvas',
    primary: true,
  },
  { mode: 'path', label: 'Path', glyph: '→', title: 'As an order to study in, from the links you kept', primary: false },
];
const isMode = (m: unknown): m is RoomMode => MODES.some((x) => x.mode === m);
function modeOf(roomId: string): RoomMode {
  const mine = storage.getJson<Record<string, string>>(keys.roomViews, {})[roomId];
  if (isMode(mine)) return mine;
  const last = storage.get(keys.roomViewLast);
  return isMode(last) ? last : 'folders';
}
function rememberMode(roomId: string, mode: RoomMode) {
  const all = storage.getJson<Record<string, string>>(keys.roomViews, {});
  storage.setJson(keys.roomViews, { ...all, [roomId]: mode });
  storage.set(keys.roomViewLast, mode);
}

export function RoomView({
  roomId,
  path,
  notebookId,
  threads,
  sources,
  notes,
  onOpen,
  onOpenTarget,
  onAddSource,
  onDeleted,
}: {
  roomId: string;
  /** The rooms passed through to get here, by their doors (ADR 0032). */
  path: string[];
  /** Add a source, which goes in this room (ADR 0030). */
  onAddSource: () => void;
  /** A key point's words, where they are in the original. */
  onOpenTarget: (target: VaultTarget) => void;
  notebookId: string;
  threads: Thread[];
  sources: Source[];
  notes: NoteSummary[];
  onOpen: (kind: RoomKind, id: string) => void;
  onDeleted: () => void;
}) {
  const rooms = useRooms();
  const items = useItems();
  const [view, setView] = useState<RoomViewData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [spots, setSpots] = useState<Map<string, Spot>>(new Map());
  const [sizes, setSizes] = useState<Map<string, { w: number; h: number }>>(new Map());
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [dropOver, setDropOver] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  // Ticks in the picker show at once; the room catches up. A tick stays until the room says the same (a slower
  // room no longer makes it flick back), or for a few seconds if the change did not go through.
  const [pending, setPending] = useState<Map<string, boolean>>(new Map());
  const roomMembers = view?.room.members;
  useEffect(() => {
    const inRoom = new Set<string>(roomMembers ?? []);
    setPending((m) => {
      if (m.size === 0) return m;
      const next = new Map([...m].filter(([k, v]) => inRoom.has(k) !== v));
      return next.size === m.size ? m : next;
    });
  }, [roomMembers]);
  // Links between cards (ADR 0027): where each card is, the link being edited, a link being drawn.
  const [cardBoxes, setCardBoxes] = useState<Map<string, Box>>(new Map());
  const [editing, setEditing] = useState<string | null>(null);
  const [linking, setLinking] = useState<{ key: string; title: string } | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [roomWidth, setRoomWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [boardFocus, setBoardFocus] = useState<BoardFocus>({ kind: 'all' });
  const [boardSelected, setBoardSelected] = useState<string | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const mapScroll = useRef<HTMLDivElement>(null);
  /**
   * A press on a card: moved at once, the card's cluster lifts and moves (dropping on a door puts it in that room);
   * held still for a moment, it enters link-drawing mode to connect to another card; let go without moving, it was a click.
   */
  const gesture = useRef<{
    cardKey: string;
    clusterKey: string;
    sx: number;
    sy: number;
    x0: number;
    y0: number;
    mode: 'press' | 'connect' | 'lift';
    timer: number;
    el: HTMLElement;
    pointerId: number;
    over: string | null;
    /** A door (ADR 0032) always moves when dragged; a card dropped onto a door goes in that room. */
    door: boolean;
    overDoor: string | null;
  } | null>(null);
  const [pressing, setPressing] = useState<string | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  const [liftedOverDoor, setLiftedOverDoor] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<{ from: string; x: number; y: number; moved: boolean; over: string | null; overDoor: string | null } | null>(null);
  // Rooms in rooms (ADR 0032): putting a room in this one; a card just put in a room inside.
  const [puttingRoom, setPuttingRoom] = useState(false);
  const [putInto, setPutInto] = useState<{ ref: { kind: RoomKind; id: string }; title: string; door: string } | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mode, setMode] = useState<RoomMode>(() => modeOf(roomId));
  // The concept chosen in Concepts (ADR 0036); a question started about one, waiting in the bar at the foot.
  const [conceptOn, setConceptOn] = useState<string | null>(null);
  const [askSeed, setAskSeed] = useState<{ text: string; n: number } | null>(null);
  const show = (m: RoomMode) => {
    setMode(m);
    rememberMode(roomId, m);
  };
  const swallow = useRef(false);

  const load = useCallback(async () => {
    try {
      const v = await api.room(roomId);
      setView(v);
      setProblem(null);
      // Where clusters are on screen wins over what the server last heard (a drag may be on its way).
      setSpots((had) => {
        const next = new Map<string, Spot>();
        const keep = (key: string, x: number | null, y: number | null) => {
          const mine = had.get(key);
          if (mine) next.set(key, mine);
          else if (x !== null && y !== null) next.set(key, { x, y });
        };
        for (const c of v.clusters) keep(c.key, c.x, c.y);
        for (const d of v.doors) keep(doorKey(d.id), d.x, d.y);
        return next;
      });
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : 'The room could not be opened.');
    }
  }, [roomId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn again whenever a room changes
  useEffect(() => {
    void load();
  }, [load, rooms.changed]);

  // While the room is being read, it is drawn again as summaries come in.
  const reading = view?.reading ?? null;
  const busy = reading?.phase === 'summaries' || reading?.phase === 'links' || reading?.phase === 'concepts' || reading?.phase === 'brief';
  // biome-ignore lint/correctness/useExhaustiveDependencies: view changes on each poll response and schedules the next 700ms tick while busy
  useEffect(() => {
    if (!busy) return;
    const t = window.setTimeout(() => void load(), 700);
    return () => window.clearTimeout(t);
  }, [busy, view, load]);
  const startReading = async () => {
    try {
      const r = await api.readRoom(roomId);
      setView((v) => (v ? { ...v, reading: r.reading } : v));
    } catch (err) {
      setStatus(err instanceof ApiFailure ? err.message : 'The room could not be read.');
    }
  };
  /** Stop the reading (ADR 0038): what was read is kept, the next reading carries on. */
  const stopReading = async () => {
    try {
      await api.stopReading(roomId);
      await load();
    } catch {
      setStatus('The reading could not be stopped.');
    }
  };

  // Drawing a link: pick the other card; Escape stops.
  useEffect(() => {
    if (!linking) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setLinking(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [linking]);
  const linkTo = async (to: { kind: RoomKind; id: string }) => {
    const from = linking;
    setLinking(null);
    if (from) await connect(from.key, `${to.kind}:${to.id}`);
  };
  /** A line drawn from one card to another: made at once, then the AI says what it means (ADR 0029). */
  const connect = async (fromKey: string, toKey: string) => {
    const ends = (l: ItemLink) => [`${l.from.kind}:${l.from.id}`, `${l.to.kind}:${l.to.id}`];
    const same = view?.itemLinks.find((l) => {
      const [a, b] = ends(l);
      return (a === fromKey && b === toKey) || (a === toKey && b === fromKey);
    });
    if (same) {
      setStatus('Those two are linked already: here is that link.');
      if (same.status === 'suggested') setReviewing(true);
      else setEditing(same.id);
      return;
    }
    let made: ItemLink;
    try {
      made = await api.createLink(notebookId, ulid(), refOf(fromKey), refOf(toKey), 'related');
    } catch (err) {
      setStatus(err instanceof ApiFailure ? err.message : 'The link could not be made.');
      return;
    }
    setStatus(null);
    setChoosing(made.id);
    setEditing(made.id);
    await load();
    try {
      await api.chooseLink(made.id);
    } catch (err) {
      setStatus(err instanceof ApiFailure ? err.message : 'The AI could not choose this time. Pick the kind yourself.');
    } finally {
      setChoosing(null);
      await load();
    }
  };
  const changeLink = async (id: string, patch: Parameters<typeof api.updateLink>[1] | 'delete') => {
    try {
      if (patch === 'delete') await api.deleteLink(id);
      else await api.updateLink(id, patch);
      await load();
    } catch (err) {
      setStatus(err instanceof ApiFailure ? err.message : 'The link could not be changed.');
    }
  };

  const headOf = (c: Cluster) => c.cards[0] as RoomCard;
  /** Where clusters (by their first card) and doors were put, told to the server. */
  const save = (places: Array<{ key: string; at: Spot }>) => {
    const items = places.filter((p) => !isDoorKey(p.key)).map(({ key, at }) => ({ ...refOf(key), x: at.x, y: at.y }));
    const doors = places.filter((p) => isDoorKey(p.key)).map(({ key, at }) => ({ room: key.slice('room:'.length), x: at.x, y: at.y }));
    if (items.length) void api.placeInRoom(roomId, items).catch(() => {});
    if (doors.length) void api.placeDoors(roomId, doors).catch(() => {});
  };
  /** What is placed on the map: the rooms in it first (ADR 0032), then the clusters. */
  const blocks = (v: RoomViewData) => [...v.doors.map((d) => doorKey(d.id)), ...v.clusters.map((c) => c.key as string)];

  // Measure the clusters; place the new ones, and keep them there.
  useLayoutEffect(() => {
    if (!view || !canvas.current) return;
    const measured = new Map<string, { w: number; h: number }>();
    for (const el of canvas.current.querySelectorAll<HTMLElement>('[data-cluster]')) {
      measured.set(el.dataset.cluster as string, { w: el.offsetWidth, h: el.offsetHeight });
    }
    const same =
      measured.size === sizes.size && [...measured].every(([k, s]) => sizes.get(k)?.w === s.w && sizes.get(k)?.h === s.h);
    if (!same) setSizes(measured);
    // Where each card is in unscaled canvas coordinates, for the links.
    const origin = canvas.current.getBoundingClientRect();
    const boxes = new Map<string, Box>();
    for (const el of canvas.current.querySelectorAll<HTMLElement>('[data-card-key]')) {
      const r = el.getBoundingClientRect();
      boxes.set(el.dataset.cardKey as string, {
        x: Math.round((r.left - origin.left) / zoom),
        y: Math.round((r.top - origin.top) / zoom),
        w: Math.round(r.width / zoom),
        h: Math.round(r.height / zoom),
      });
    }
    const moved =
      boxes.size !== cardBoxes.size ||
      [...boxes].some(([k, b]) => {
        const o = cardBoxes.get(k);
        return !o || o.x !== b.x || o.y !== b.y || o.w !== b.w || o.h !== b.h;
      });
    if (moved) setCardBoxes(boxes);
    // Measure the scroll viewport (not canvas.clientWidth, which drops the 2px border
    // and would otherwise shrink by 2px per render whenever zoom !== 1 pins canvas.style.width).
    const width = mapScroll.current?.clientWidth || canvas.current.offsetWidth;
    if (width !== roomWidth) setRoomWidth(width);
    const all = blocks(view);
    const unplaced = all.filter((k) => !spots.has(k));
    if (unplaced.length > 0) {
      const columns = Math.max(1, Math.floor((width - 2 * EDGE + GAP) / (WIDTH + GAP)));
      const placed = placeClusters(
        all.map((k) => ({
          key: k,
          w: measured.get(k)?.w ?? WIDTH,
          h: measured.get(k)?.h ?? 120,
          x: spots.get(k)?.x ?? null,
          y: spots.get(k)?.y ?? null,
        })),
        { columns, columnWidth: WIDTH, gap: GAP, rowGap: ROW_GAP, left: EDGE, top: EDGE },
      );
      const next = new Map(spots);
      for (const [k, at] of placed) next.set(k, at);
      setSpots(next);
      save(unplaced.map((k) => ({ key: k, at: placed.get(k) as Spot })));
      return;
    }
    // Clusters that grew into each other (a summary came in) or were dropped on each other: set apart.
    if (gesture.current?.mode === 'lift') return;
    const settled = settleClusters(
      all.flatMap((k) => {
        const at = spots.get(k);
        const size = measured.get(k);
        return at && size ? [{ key: k, ...at, ...size }] : [];
      }),
      SETTLE_GAP,
    );
    if (settled.size === 0) return;
    const next = new Map(spots);
    for (const [k, at] of settled) next.set(k, at);
    setSpots(next);
    save([...settled].map(([key, at]) => ({ key, at })));
  });

  // A press on a card: moved at once, lifts and drags its cluster (dropping onto a door puts it in that room);
  // held still a moment, starts drawing a link to another card. Alt+arrows move too.
  // A door (ADR 0032) always moves when dragged.
  const down = (e: PointerEvent<HTMLDivElement>, key: string) => {
    if (e.button !== 0 || linking) return;
    const target = e.target as HTMLElement;
    if (target.closest('.room-point, .room-card-jump, input, select, textarea, a')) return;
    const at = spots.get(key);
    if (!at) return;
    const door = isDoorKey(key);
    const cardKey = door ? key : (target.closest<HTMLElement>('[data-card-key]')?.dataset.cardKey ?? key);
    const el = e.currentTarget;
    const pointerId = e.pointerId;
    const sx = e.clientX;
    const sy = e.clientY;
    const timer = door
      ? 0
      : window.setTimeout(() => {
          const g = gesture.current;
          if (!g || g.mode !== 'press') return;
          g.mode = 'connect';
          try {
            el.setPointerCapture(pointerId);
          } catch {
            // the pointer is already gone
          }
          setPressing(null);
          const origin = canvas.current?.getBoundingClientRect();
          setConnecting({
            from: cardKey,
            x: origin ? (sx - origin.left) / zoom : at.x,
            y: origin ? (sy - origin.top) / zoom : at.y,
            moved: false,
            over: null,
            overDoor: null,
          });
        }, HOLD_MS);
    gesture.current = { cardKey, clusterKey: key, sx, sy, x0: at.x, y0: at.y, mode: 'press', timer, el, pointerId, over: null, door, overDoor: null };
    if (!door) setPressing(cardKey);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const rawDx = e.clientX - g.sx;
    const rawDy = e.clientY - g.sy;
    const dx = rawDx / zoom;
    const dy = rawDy / zoom;
    if (g.mode === 'press') {
      if (Math.hypot(rawDx, rawDy) < 6) return;
      if (g.timer) window.clearTimeout(g.timer);
      g.mode = 'lift';
      setPressing(null);
      setLifted(g.clusterKey);
      try {
        g.el.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone
      }
    }
    if (g.mode === 'lift') {
      setSpots((m) => new Map(m).set(g.clusterKey, { x: Math.max(0, Math.round(g.x0 + dx)), y: Math.max(0, Math.round(g.y0 + dy)) }));
      // Dragging a card onto a door puts it into that room (ADR 0032).
      let hitDoor: string | null = null;
      if (!g.door && view) {
        const origin = canvas.current?.getBoundingClientRect();
        if (origin) {
          const px = (e.clientX - origin.left) / zoom;
          const py = (e.clientY - origin.top) / zoom;
          for (const d of view.doors) {
            const dk = doorKey(d.id);
            const dat = spots.get(dk);
            const dsz = sizes.get(dk);
            if (dat && dsz && px >= dat.x && px <= dat.x + dsz.w && py >= dat.y && py <= dat.y + dsz.h) {
              hitDoor = d.id;
              break;
            }
          }
        }
      }
      g.overDoor = hitDoor;
      setLiftedOverDoor((was) => (was === hitDoor ? was : hitDoor));
      return;
    }
    const origin = canvas.current?.getBoundingClientRect();
    if (!origin) return;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const hit = under?.closest<HTMLElement>('[data-card-key]')?.dataset.cardKey ?? null;
    g.over = hit && hit !== g.cardKey ? hit : null;
    // Over a door while drawing a link: let go, and the thing goes in that room too (ADR 0032).
    g.overDoor = g.over ? null : (under?.closest<HTMLElement>('[data-door-id]')?.dataset.doorId ?? null);
    setConnecting({ from: g.cardKey, x: (e.clientX - origin.left) / zoom, y: (e.clientY - origin.top) / zoom, moved: true, over: g.over, overDoor: g.overDoor });
  };
  const up = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.timer) window.clearTimeout(g.timer);
    setPressing(null);
    // Let go without moving: a click, which the card's button takes.
    if (g.mode === 'press') return;
    swallow.current = true;
    setTimeout(() => {
      swallow.current = false;
    }, 0);
    if (g.mode === 'lift') {
      setLifted(null);
      setLiftedOverDoor(null);
      if (!g.door && g.overDoor) {
        setSpots((m) => new Map(m).set(g.clusterKey, { x: g.x0, y: g.y0 }));
        void putInDoor(g.cardKey, g.overDoor);
        return;
      }
      const at = spots.get(g.clusterKey);
      if (at && (at.x !== g.x0 || at.y !== g.y0)) save([{ key: g.clusterKey, at }]);
      // Drawn again, so a cluster dropped onto another is set apart.
      setSpots((m) => new Map(m));
      return;
    }
    setConnecting(null);
    if (g.over) void connect(g.cardKey, g.over);
    else if (g.overDoor) void putInDoor(g.cardKey, g.overDoor);
  };
  /** A card dropped onto a door goes in that room too; it stays here until taken out (ADR 0032). */
  const putInDoor = async (cardKey: string, doorId: string) => {
    const ref = refOf(cardKey);
    const card = view?.clusters.flatMap((c) => c.cards).find((c) => c.kind === ref.kind && c.id === ref.id);
    const door = view?.doors.find((d) => d.id === doorId);
    await rooms.add(doorId, [ref]);
    setPutInto({ ref, title: card?.title ?? '', door: door?.title ?? '' });
  };
  const cancel = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.timer) window.clearTimeout(g.timer);
    setPressing(null);
    setLifted(null);
    setLiftedOverDoor(null);
    setConnecting(null);
  };
  const nudge = (e: KeyboardEvent, key: string) => {
    if (!e.altKey) return;
    const delta = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
    const at = spots.get(key);
    if (!delta || !at) return;
    e.preventDefault();
    const next = { x: Math.max(0, at.x + (delta[0] ?? 0)), y: Math.max(0, at.y + (delta[1] ?? 0)) };
    setSpots((m) => new Map(m).set(key, next));
    save([{ key, at: next }]);
  };

  /** Everything placed again by Noema, in the order they came in. */
  const arrange = () => {
    if (!view || !canvas.current) return;
    const width = canvas.current.clientWidth;
    const columns = Math.max(1, Math.floor((width - 2 * EDGE + GAP) / (WIDTH + GAP)));
    const all = blocks(view);
    const placed = placeClusters(
      all.map((k) => ({ key: k, w: sizes.get(k)?.w ?? WIDTH, h: sizes.get(k)?.h ?? 120, x: null, y: null })),
      { columns, columnWidth: WIDTH, gap: GAP, rowGap: ROW_GAP, left: EDGE, top: EDGE },
    );
    setSpots(new Map(placed));
    save(all.map((k) => ({ key: k, at: placed.get(k) as Spot })));
  };

  // Dropping: a thread, source or note from a list; files and links from outside, read as sources.
  const dropAt = (e: DragEvent): Spot => {
    const r = canvas.current?.getBoundingClientRect();
    return {
      x: Math.max(0, Math.round((e.clientX - (r?.left ?? 0)) / zoom - 24)),
      y: Math.max(0, Math.round((e.clientY - (r?.top ?? 0)) / zoom - 16)),
    };
  };
  // In Folders there is no map: Noema places what is dropped when the Board is next seen.
  const onDrop = (e: DragEvent) => {
    setDropOver(false);
    const at = canvas.current ? dropAt(e) : undefined;
    const item = droppedItem(e);
    if (item) {
      e.preventDefault();
      void rooms.add(roomId, [{ ...rooms.unit(item), ...at }]);
      return;
    }
    // A room from the sidebar: it goes in this one, as a door where it was let go (ADR 0032).
    const inner = droppedRoom(e);
    if (inner) {
      e.preventDefault();
      if (inner.id === roomId) setStatus('A room cannot be put inside itself.');
      else void rooms.putRoom(roomId, inner.id, at);
      return;
    }
    if (!isOutsideDrag(e)) return;
    e.preventDefault();
    const drop = takeOutsideDrop(e);
    if (drop.files.length + drop.links.length === 0) return;
    setStatus('Reading what you dropped…');
    void addDropped(notebookId, drop, (done, total) => setStatus(`Reading what you dropped: ${done} of ${total}…`)).then(
      async ({ added, problems }) => {
        if (added.length) {
          await rooms.add(
            roomId,
            added.map((x, i) => ({ kind: 'source' as const, id: x.id, ...(at ? { x: at.x + i * STEP, y: at.y + i * STEP } : {}) })),
          );
        }
        setStatus(
          [added.length ? `Added ${plural(added.length, 'source')} to this room.` : '', ...problems].filter(Boolean).join(' ') ||
            null,
        );
      },
    );
  };

  if (problem) {
    return (
      <div className="empty" role="alert">
        <p className="empty-title">{problem}</p>
      </div>
    );
  }
  if (!view) return <p className="hint room-loading">Opening the room…</p>;

  const room = view.room;
  const clusterOf = new Map(view.clusters.map((c) => [c.key, c]));
  const box = (key: string) => {
    const at = spots.get(key);
    const size = sizes.get(key);
    return at && size ? { ...at, ...size } : null;
  };
  let maxX = 0;
  let maxY = 0;
  for (const k of blocks(view)) {
    const b = box(k);
    if (b) {
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
  }
  const doorBoxes = view.doors.flatMap((d) => box(doorKey(d.id)) ?? []);
  const titleOfRoom = (id: string) => rooms.rooms.find((r) => r.id === id)?.title || 'Untitled room';
  const through = [...path, roomId];

  /** Right-click on a thing, in any view of the room. */
  const cardMenu = (c: RoomCard) => (e: MouseEvent) =>
    openMenu(
      e,
      roomMenu(rooms, { kind: c.kind, id: c.id, title: c.title }, [
        { label: 'Open', onSelect: () => onOpen(c.kind, c.id) },
        ...(mode === 'board'
          ? [
              {
                label: 'Link to…',
                hint: 'Then pick the card it links to (or hold this card and drag to it)',
                onSelect: () => setLinking({ key: `${c.kind}:${c.id}`, title: c.title }),
                testId: 'menu-link-to',
              },
            ]
          : []),
        {
          label: 'Take out of this room',
          onSelect: () => rooms.remove(roomId, { kind: c.kind, id: c.id }),
          hint: c.explicit ? undefined : 'It came with something in this room; it stays out until you put it back.',
          testId: 'menu-take-out',
        },
      ]).concat(deleteItems(items, { kind: c.kind, id: c.id, title: c.title })),
      c.title || 'Untitled',
    );

  const focusSet = boardFocusMatches(view, boardFocus);
  const openBoardCount = boardFocusMatches(view, { kind: 'open' })?.size ?? 0;
  const boardConcepts = view.concepts.filter((c) => !isTopic(c, view.concepts));
  const canvasW = Math.max(maxX + EDGE, roomWidth || 0);
  const canvasH = Math.max(420, maxY + 160);
  const fitBoard = () => {
    const vp = mapScroll.current;
    if (!vp) return;
    const contentW = maxX + EDGE;
    const contentH = Math.max(420, maxY + 80);
    setZoom(fitZoom(contentW, contentH, vp.clientWidth - 16, Math.max(420, window.innerHeight - 280)));
  };

  const cardButton = (c: RoomCard, head: boolean) => {
    const open = c.kind !== 'note' ? c.marks.open : 0;
    const marks = marksOf(c);
    const key = `${c.kind}:${c.id}`;
    const gist = view.gists[key];
    const pickable = linking !== null && linking.key !== key;
    const selectedOnBoard = boardSelected === key;
    const dimmed = focusSet !== null && !focusSet.has(key);
    const focused = focusSet !== null && focusSet.has(key);
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: right-click is a shortcut; its button selects or opens the thing
      <div
        className={`room-card${head ? ' is-head' : ''} kind-${c.kind}${pickable || connecting?.over === key ? ' is-target' : ''}${linking?.key === key || connecting?.from === key ? ' is-linking' : ''}${pressing === key ? ' is-pressing' : ''}${reading?.current.includes(key) ? ' is-reading' : ''}${selectedOnBoard ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}${focused ? ' is-focused' : ''}`}
        style={{ '--heat': Math.min(1, c.marks.questions / 12) } as CSSProperties}
        onMouseEnter={() => setFocusKey(key)}
        onMouseLeave={() => setFocusKey((k) => (k === key ? null : k))}
        onFocus={() => setFocusKey(key)}
        onContextMenu={cardMenu(c)}
        data-card-key={key}
        data-testid="room-card"
        data-kind={c.kind}
        data-id={c.id}
      >
        <button
          type="button"
          className="room-card-open"
          onClick={() => {
            if (swallow.current) return;
            if (pickable) void linkTo({ kind: c.kind, id: c.id });
            else if (!linking) setBoardSelected((was) => (was === key ? null : key));
          }}
          onDoubleClick={() => {
            if (!linking) onOpen(c.kind, c.id);
          }}
          title={pickable ? `Link “${linking?.title}” to this` : c.quote ? `Asked about “${c.quote}”` : 'Click to inspect · Double-click to open · Drag to move · Hold to link'}
          data-testid="room-card-open"
        >
          {head && (
            <span className="room-card-kind">
              <span aria-hidden>{GLYPH[c.kind]} </span>
              {kindName(c)}
              <span className="room-card-day">{day(c.marks.at)}</span>
            </span>
          )}
          <span className="room-card-title">
            {!head && <span aria-hidden>{GLYPH[c.kind]} </span>}
            {c.title || 'Untitled'}
          </span>
          {(marks || open > 0) && (
            <span className="room-card-marks" data-testid="room-card-marks">
              {marks}
              {open > 0 && (
                <span className="room-open" title="Side questions you did not come back from">
                  {marks ? ' · ' : ''}
                  {open} open
                </span>
              )}
            </span>
          )}
        </button>
        <button
          type="button"
          className="room-card-jump"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(c.kind, c.id);
          }}
          title={`Open “${c.title || 'Untitled'}”`}
          aria-label={`Open “${c.title || 'Untitled'}”`}
          data-testid="room-card-jump"
        >
          ↗
        </button>
        {gist && (
          <div className={`room-gist${gist.fresh ? '' : ' is-stale'}`} data-testid="room-gist">
            <p title={gist.fresh ? `Written by ${gist.model}` : 'Written before it changed: read the room again'}>
              <span className="room-gist-by">AI{gist.fresh ? '' : ', older'} · </span>
              {gist.text}
            </p>
          </div>
        )}
      </div>
    );
  };

  // The picker: everything in the notebook, ticked if in this room.
  const members = new Set(room.members as string[]);
  const cards = new Map<string, RoomCard>(view.clusters.flatMap((c) => c.cards.map((x) => [`${x.kind}:${x.id}`, x] as const)));
  const titleOf = (key: string | null) => (key ? (cards.get(key)?.title ?? '') : '');
  // Suggested links and concept proposals share one unified Review queue.
  const suggested = view.itemLinks.filter((l) => l.status === 'suggested');
  const kept = view.itemLinks.filter((l) => l.status === 'accepted');
  // With concepts kept (ADR 0036), Path goes concept by concept.
  // The path, with concepts (ADR 0038): the kept concepts, topic by topic; a topic holds them, it is not a step.
  const keptConcepts = view.concepts.filter((c) => c.status === 'kept' && !isTopic(c, view.concepts));
  const conceptById = new Map(view.concepts.map((c) => [c.id, c]));
  const suggestedConcepts = view.concepts
    .filter((c) => c.status === 'suggested')
    .sort((a, b) => workWeight(b.work) - workWeight(a.work) || a.title.localeCompare(b.title));
  const suggestedHomes = view.concepts
    .filter((c) => c.status === 'kept')
    .flatMap((c) => [
      ...(c.home?.status === 'suggested' ? [{ c, home: c.home, main: true }] : []),
      ...c.alsoUnder.filter((h) => h.status === 'suggested').map((home) => ({ c, home, main: false })),
    ])
    .filter((x) => conceptById.has(x.home.id));
  const conceptReviewCount = suggestedConcepts.length + suggestedHomes.length;
  const totalReview = suggested.length + view.webFinds.length + conceptReviewCount;
  const hasContent = view.clusters.length > 0 || view.doors.length > 0;
  const needsAiRead = hasContent && (!view.brief || view.unread > 0 || view.conceptsToRead.materials > 0);
  const readButtonLabel = busy
    ? 'Reading…'
    : !view.brief
      ? view.unread > 0
        ? `Read with AI · ${view.unread} new`
        : 'Read with AI'
      : view.unread > 0
        ? `Read with AI · ${view.unread} new`
        : view.conceptsToRead.materials > 0
          ? `Update · ${view.conceptsToRead.materials}`
          : 'Read again';
  const openRoomMenu = (e: MouseEvent<HTMLButtonElement>) => {
    openMenu(
      e,
      [
        {
          label: picking ? 'Hide item picker' : 'Choose what is in it…',
          onSelect: () => setPicking((p) => !p),
          testId: 'room-pick',
        },
        ...(hasContent && !needsAiRead && !busy
          ? [{ label: 'Read again with AI', onSelect: () => void startReading(), testId: 'room-read-again' }]
          : []),
        {
          label: 'View as Study path',
          checked: mode === 'path',
          onSelect: () => show('path'),
          testId: 'room-mode-path',
        },
        ...(rooms.rooms.length > 1
          ? [{ label: 'Merge into…', onSelect: () => setMerging((m) => !m), testId: 'room-merge' }]
          : []),
        {
          label: 'Delete room',
          onSelect: () => setConfirming(true),
          testId: 'room-delete',
        },
      ],
      room.title || 'Untitled room',
    );
  };
  const visibleModes = MODES.filter((m) => m.primary || m.mode === mode);
  const topicOf = (c: Concept): Concept | null => {
    let at: Concept | undefined = c;
    for (let i = 0; at?.home && i < 20; i++) at = conceptById.get(at.home.id);
    return at && at.id !== c.id && isTopic(at, view.concepts) ? at : null;
  };
  const pathGroups: Array<{ topic: Concept | null; concepts: Concept[] }> = [];
  for (const c of keptConcepts) {
    const t = topicOf(c);
    const g = pathGroups.find((x) => x.topic?.id === (t?.id ?? undefined) || (!x.topic && !t));
    if (g) g.concepts.push(c);
    else pathGroups.push({ topic: t, concepts: [c] });
  }
  pathGroups.sort((a, b) => (a.topic ? 0 : 1) - (b.topic ? 0 : 1));
  const underConcept = new Set(keptConcepts.flatMap((c) => c.members as string[]));
  const looseOfConcepts = [...cards.values()].filter((c) => !underConcept.has(`${c.kind}:${c.id}`));
  const byId = new Map(threads.map((t) => [t.id, t]));
  const q = filter.trim().toLowerCase();
  const match = (title: string) => !q || title.toLowerCase().includes(q);
  const groups: Array<{ name: string; items: Array<{ kind: RoomKind; id: string; title: string }> }> = [
    { name: 'Sources', items: sources.map((x) => ({ kind: 'source' as const, id: x.id, title: x.title })) },
    {
      name: 'Threads',
      items: threads.filter((t) => threadOf(t.id, byId) === t.id).map((t) => ({ kind: 'thread' as const, id: t.id, title: t.title })),
    },
    { name: 'Notes', items: notes.map((n) => ({ kind: 'note' as const, id: n.id, title: n.title })) },
  ];

  return (
    <section className="room" aria-label={`Room: ${room.title}`} data-testid="room">
      <header className="room-head">
        <div className="room-title">
          <RoomWhere room={room} path={path} />
          <EditableTitle
            title={room.title}
            label="Rename this room"
            onRename={async (title) => {
              await api.renameRoom(roomId, title);
              await rooms.refresh();
            }}
            testId="room-rename"
            inputTestId="room-title-input"
          />
          <p className="room-meta" data-testid="room-meta">
            {plural(room.counts.sources, 'source')} · {plural(room.counts.threads, 'thread')} · {plural(room.counts.notes, 'note')}
            {room.counts.rooms > 0 && ` · ${plural(room.counts.rooms, 'room')} inside`}
            {view.concepts.some((c) => c.status === 'kept') && ` · ${plural(view.concepts.filter((c) => c.status === 'kept').length, 'concept')}`}
          </p>
        </div>
        <div className="room-actions">
          {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, styled as a switch */}
          <div className="room-modes" role="group" aria-label="How to see this room" data-testid="room-modes">
            {visibleModes.map((m) => (
              <button
                key={m.mode}
                type="button"
                className={mode === m.mode ? 'is-on' : ''}
                aria-pressed={mode === m.mode}
                onClick={() => show(m.mode)}
                title={m.title}
                data-testid={`room-mode-${m.mode}`}
              >
                <span aria-hidden>{m.glyph} </span>
                {m.label}
              </button>
            ))}
          </div>
          {(needsAiRead || busy) && (
            <button
              type="button"
              className={`ai-button${needsAiRead ? ' is-strong' : ''}${busy ? ' is-busy' : ''}`}
              onClick={() => void startReading()}
              disabled={busy}
              data-testid="room-read"
            >
              <Orb size="small" />
              {readButtonLabel}
            </button>
          )}
          {busy && (
            <button type="button" className="quiet" onClick={() => void stopReading()} title="What was read is kept; the next reading carries on" data-testid="room-read-stop">
              Stop
            </button>
          )}
          {totalReview > 0 && (
            <button
              type="button"
              className={`ai-button${reviewing ? ' is-strong is-on' : ''}`}
              onClick={() => setReviewing((r) => !r)}
              aria-expanded={reviewing}
              data-testid="room-review-open"
            >
              <Orb size="small" />
              Review {totalReview}
            </button>
          )}
          <button
            type="button"
            className="quiet room-more"
            onClick={openRoomMenu}
            aria-label="More room actions"
            title="Choose items, Study path, Merge, Delete"
            data-testid="room-more"
          >
            ⋯
          </button>
        </div>
      </header>
      {merging && (
        <div className="askbox confirm-row room-confirm" data-testid="room-merge-pick">
          <span>Merge “{room.title}” into:</span>
          {rooms.rooms
            .filter((r) => r.id !== roomId)
            .map((r) => (
              <button
                key={r.id}
                type="button"
                className="quiet"
                onClick={() => {
                  setMerging(false);
                  void api.mergeRoom(roomId, r.id).then(
                    async () => {
                      await rooms.refresh();
                      rooms.openRoom(r.id);
                    },
                    (err: unknown) => setStatus(err instanceof ApiFailure ? err.message : 'The rooms could not be merged.'),
                  );
                }}
                data-testid="room-merge-into"
              >
                ⌂ {r.title}
              </button>
            ))}
          <span className="hint">What is put in this room goes there, and this room goes.</span>
          <button type="button" className="quiet" onClick={() => setMerging(false)}>
            Cancel
          </button>
        </div>
      )}
      {confirming && (
        <div className="askbox confirm-row room-confirm" role="alert" data-testid="room-delete-confirm">
          <span>
            Delete “{room.title}”? What is in it stays where it is; only the room and its map go.
            {room.rooms.length > 0 && ` The ${room.rooms.length === 1 ? 'room in it stays a room' : `${room.rooms.length} rooms in it stay rooms`}.`}
          </span>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              void api.deleteRoom(roomId).then(onDeleted, (err: unknown) =>
                setStatus(err instanceof ApiFailure ? err.message : 'The room could not be deleted.'),
              );
            }}
            data-testid="room-delete-yes"
          >
            Delete
          </button>
          <button type="button" className="quiet" onClick={() => setConfirming(false)}>
            Keep it
          </button>
        </div>
      )}
      {picking && (
        <section className="room-picker" aria-label="Choose what is in this room" data-testid="room-picker">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a source, thread or note"
            aria-label="Find a source, thread or note"
            data-testid="room-picker-filter"
          />
          <div className="room-picker-groups">
            {groups.map((g) => {
              const shown = g.items.filter((x) => match(x.title));
              return (
                <fieldset key={g.name} className="room-picker-group">
                  <legend>
                    {g.name} <span className="room-count">{shown.length}</span>
                  </legend>
                  {shown.length === 0 && <p className="hint">None{q ? ' with those words' : ''}.</p>}
                  {shown.map((x) => {
                    const key = `${x.kind}:${x.id}`;
                    const inIt = pending.get(key) ?? members.has(key);
                    const card = cards.get(key);
                    const via = card && !card.explicit ? titleOf(card.via) : '';
                    return (
                      <label key={key} className="room-picker-row" data-testid="room-picker-row" data-kind={x.kind} data-id={x.id}>
                        <input
                          type="checkbox"
                          checked={inIt}
                          onChange={() => {
                            setPending((m) => new Map(m).set(key, !inIt));
                            const done = inIt
                              ? rooms.remove(roomId, { kind: x.kind, id: x.id })
                              : rooms.add(roomId, [{ kind: x.kind, id: x.id }]);
                            void done.finally(() =>
                              window.setTimeout(
                                () =>
                                  setPending((m) => {
                                    if (!m.has(key)) return m;
                                    const next = new Map(m);
                                    next.delete(key);
                                    return next;
                                  }),
                                4000,
                              ),
                            );
                          }}
                        />
                        <span className="room-picker-title">{x.title || 'Untitled'}</span>
                        {via && <span className="hint room-picker-via">with “{via}”</span>}
                      </label>
                    );
                  })}
                </fieldset>
              );
            })}
          </div>
        </section>
      )}
      {status && (
        <p className="hint room-status" role="status" data-testid="room-status">
          {status}
        </p>
      )}
      {putInto && (
        <p className="hint room-status room-put-into" role="status" data-testid="room-put-into">
          “{putInto.title || 'Untitled'}” is in “{putInto.door}” now, and still here.
          <button
            type="button"
            className="quiet inline"
            onClick={() => {
              const ref = putInto.ref;
              setPutInto(null);
              void rooms.remove(roomId, ref);
            }}
            data-testid="room-put-into-move"
          >
            Take it out of “{room.title}”
          </button>
          <button type="button" className="quiet inline" onClick={() => setPutInto(null)} aria-label="Close">
            ×
          </button>
        </p>
      )}
      {hasContent && (
        <RoomBrief
          view={view}
          busy={busy}
          onFindSources={async () => {
            await api.findSources(roomId);
            await load();
            setReviewing(true);
          }}
          onOpen={(item) => (item.kind === 'room' ? rooms.openRoom(item.id, through) : onOpen(item.kind, item.id))}
          titles={cards}
        />
      )}
      {linking && (
        <p className="room-linking" role="status" data-testid="room-linking">
          Pick the card “{linking.title || 'Untitled'}” links to. Escape stops.
          <button type="button" className="quiet inline" onClick={() => setLinking(null)}>
            Stop
          </button>
        </p>
      )}
      {reviewing && totalReview > 0 && (
        <UnifiedReview
          concepts={suggestedConcepts}
          homes={suggestedHomes}
          allConcepts={view.concepts}
          links={suggested}
          webFinds={view.webFinds}
          titles={cards}
          onSelectConcept={(id) => {
            setConceptOn(id);
            show('concepts');
            setReviewing(false);
          }}
          onKeepConcept={(id) => void api.keepConcept(id).then(() => rooms.refresh())}
          onDropConcept={(id) => void api.dropConcept(id).then(() => rooms.refresh())}
          onKeepHome={(id, parentId) => void api.keepConceptHome(id, parentId).then(() => rooms.refresh())}
          onDropHome={(id, parentId) => void api.dismissConceptHome(id, parentId).then(() => rooms.refresh())}
          onKeepAllConcepts={() => void api.keepAllConcepts(roomId).then(() => rooms.refresh())}
          onChangeLink={(id, patch) => void changeLink(id, patch)}
          onKeepAllLinks={() => void Promise.all(suggested.map((l) => api.updateLink(l.id, { status: 'accepted' }))).then(load, load)}
          onKeepEverything={() =>
            void Promise.all([
              conceptReviewCount > 0 ? api.keepAllConcepts(roomId) : Promise.resolve(),
              ...suggested.map((l) => api.updateLink(l.id, { status: 'accepted' })),
            ]).then(() => rooms.refresh())
          }
          onWebChanged={() => void rooms.refresh()}
          onClose={() => setReviewing(false)}
        />
      )}
      <div className="room-body">
      {mode === 'folders' && (
        <RoomFolders
          view={view}
          through={through}
          onConcept={(id) => {
            setConceptOn(id);
            show('concepts');
          }}
          onOpen={onOpen}
          onOpenTarget={onOpenTarget}
          onDropHere={onDrop}
          empty={
            <div className="room-empty" data-testid="room-empty">
              <p className="empty-title">Nothing in this room yet</p>
              <p className="hint">
                Drag threads, sources and notes here from the sidebar, or drop files and links from your computer to read
                them as sources. Or open ⋯ to choose what is in it.
              </p>
            </div>
          }
        />
      )}
      {mode === 'concepts' && (
        <RoomConcepts
          view={view}
          selected={conceptOn}
          onSelect={setConceptOn}
          busy={busy}
          onRead={() => void startReading()}
          onOpen={onOpen}
          onOpenRoomItem={(item) => (item.kind === 'room' ? rooms.openRoom(item.id, through) : onOpen(item.kind, item.id))}
          onOpenTarget={onOpenTarget}
          onAskAbout={(text) => setAskSeed((s) => ({ text, n: (s?.n ?? 0) + 1 }))}
        />
      )}
      {mode === 'path' && keptConcepts.length > 0 && (
        <div className="room-path-topics" data-testid="room-path-topics">
          {pathGroups.map((g) => (
            <section key={g.topic?.id ?? 'none'} className="path-topic" data-testid="path-topic">
              {pathGroups.length > 1 || g.topic ? (
                <h3 className="path-topic-title">
                  {g.topic ? (
                    <button
                      type="button"
                      className="quiet inline"
                      onClick={() => {
                        setConceptOn(g.topic?.id ?? null);
                        show('concepts');
                      }}
                    >
                      {CONCEPT_GLYPH} {g.topic.title}
                    </button>
                  ) : (
                    'Not in a topic'
                  )}
                </h3>
              ) : null}
              <RoomPath
                nodes={g.concepts.map(
                  (c): PathNode => ({
                    key: c.id,
                    title: c.title,
                    glyph: CONCEPT_GLYPH,
                    kind: 'concept',
                    text: c.definition,
                    open: (view.brief?.open ?? []).filter((o) => o.item && c.members.includes(`${o.item.kind}:${o.item.id}` as never)).map((o) => o.question),
                    sides: 0,
                    onOpen: () => {
                      setConceptOn(c.id);
                      show('concepts');
                    },
                    things: c.members.flatMap((k) => {
                      const card = cards.get(k);
                      return card ? [{ key: k, glyph: GLYPH[card.kind], kind: card.kind, title: card.title, onOpen: () => onOpen(card.kind, card.id) }] : [];
                    }),
                  }),
                )}
                links={view.conceptLinks.filter((l) => l.status === 'accepted').map((l) => ({ from: l.from, to: l.to, kind: l.kind }))}
                empty={null}
                compact={pathGroups.length > 1}
              />
            </section>
          ))}
          {looseOfConcepts.length > 0 && (
            <p className="path-loose" data-testid="path-unplaced">
              <span className="hint">Under no concept yet:</span>
              {looseOfConcepts.map((c) => (
                <button key={`${c.kind}:${c.id}`} type="button" className="path-chip" onClick={() => onOpen(c.kind, c.id)} onContextMenu={cardMenu(c)}>
                  <span aria-hidden>{GLYPH[c.kind]} </span>
                  {c.title || 'Untitled'}
                </button>
              ))}
            </p>
          )}
        </div>
      )}
      {mode === 'path' && keptConcepts.length === 0 && (
        <RoomPath
          nodes={[...cards.values()].map(
            (c): PathNode => ({
              key: `${c.kind}:${c.id}`,
              title: c.title,
              glyph: GLYPH[c.kind],
              kind: c.kind,
              text: view.gists[`${c.kind}:${c.id}`]?.text ?? null,
              open: (view.brief?.open ?? []).filter((o) => o.item?.kind === c.kind && o.item.id === c.id).map((o) => o.question),
              sides: c.kind === 'note' ? 0 : c.marks.open,
              onOpen: () => onOpen(c.kind, c.id),
              onMenu: cardMenu(c),
            }),
          )}
          links={kept.map((l) => ({ from: `${l.from.kind}:${l.from.id}`, to: `${l.to.kind}:${l.to.id}`, kind: l.kind }))}
          empty={
            <div className="room-empty" data-testid="room-empty">
              <p className="empty-title">Nothing in this room yet</p>
              <p className="hint">Put threads, sources and notes in it; the links you keep between them make the path.</p>
            </div>
          }
        />
      )}
      {mode === 'thought' && <ThoughtMap view={view} threads={threads} notes={notes} sources={sources} onOpen={onOpen} />}
      {mode === 'board' && (view.clusters.length > 0 || view.doors.length > 0) && (
        <div className="board-toolbar" data-testid="board-toolbar">
          <div className="board-toolbar-group">
            {/* biome-ignore lint/a11y/useSemanticElements: spotlight filter buttons for the spatial canvas */}
            <div className="board-focus-pills" role="group" aria-label="Spotlight on board" data-testid="board-focus">
              <button
                type="button"
                className={boardFocus.kind === 'all' ? 'is-on' : ''}
                aria-pressed={boardFocus.kind === 'all'}
                onClick={() => setBoardFocus({ kind: 'all' })}
                data-testid="board-focus-all"
              >
                All
              </button>
              {openBoardCount > 0 && (
                <button
                  type="button"
                  className={`is-open-filter${boardFocus.kind === 'open' ? ' is-on' : ''}`}
                  aria-pressed={boardFocus.kind === 'open'}
                  onClick={() => setBoardFocus((f) => (f.kind === 'open' ? { kind: 'all' } : { kind: 'open' }))}
                  data-testid="board-focus-open"
                >
                  ? Still open · {openBoardCount}
                </button>
              )}
            </div>
            {boardConcepts.length > 0 && (
              <select
                className="board-concept-select"
                value={boardFocus.kind === 'concept' ? boardFocus.id : ''}
                onChange={(e) => setBoardFocus(e.target.value ? { kind: 'concept', id: e.target.value } : { kind: 'all' })}
                aria-label="Spotlight a concept on the board"
                data-testid="board-concept-focus"
              >
                <option value="">Spotlight concept…</option>
                {boardConcepts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {CONCEPT_GLYPH} {c.title}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="room-legend" data-testid="room-legend">
            {LINK_KINDS.filter((k) => kept.some((l) => l.kind === k)).map((k) => (
              <span key={k} className={`legend-kind kind-${k}`}>
                {LINK_WORDS[k]}
              </span>
            ))}
            <span className="hint room-gesture-hint">Click to inspect · Drag to move · Hold to link</span>
          </div>
          <div className="board-toolbar-group board-toolbar-right">
            {/* biome-ignore lint/a11y/useSemanticElements: zoom controls for the spatial board */}
            <div className="board-zoom" role="group" aria-label="Board zoom" data-testid="board-zoom">
              <button type="button" className="quiet" onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))} aria-label="Zoom out" data-testid="board-zoom-out">
                −
              </button>
              <button type="button" className="quiet board-zoom-pct" onClick={() => setZoom(1)} title="Reset zoom to 100%" data-testid="board-zoom-reset">
                {Math.round(zoom * 100)}%
              </button>
              <button type="button" className="quiet" onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))} aria-label="Zoom in" data-testid="board-zoom-in">
                +
              </button>
              <button type="button" className="quiet" onClick={fitBoard} title="Fit the whole board in view" data-testid="board-zoom-fit">
                Fit
              </button>
            </div>
            {blocks(view).length > 1 && (
              <button type="button" className="quiet" onClick={arrange} title="Place every cluster again, in the order they came in" data-testid="room-arrange">
                Arrange
              </button>
            )}
          </div>
        </div>
      )}
      {/* The map scrolls sideways in its own space: with the Assistant beside it, nothing goes under it. */}
      {mode === 'board' && (() => {
        const selectedCard = boardSelected ? (cards.get(boardSelected) ?? null) : null;
        return (
      <div className={`board-workspace${selectedCard ? ' has-inspector' : ''}`}>
      <div className="room-map" ref={mapScroll} data-testid="room-map">
      <div
        className="room-stage"
        style={zoom === 1 ? undefined : { width: Math.round(canvasW * zoom), height: Math.round(canvasH * zoom) }}
      >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a surface things are dropped on */}
      <div
        ref={canvas}
        className={`room-canvas${dropOver ? ' drop-over' : ''}${connecting ? ' is-connecting' : ''}`}
        style={{
          minWidth: maxX + EDGE,
          minHeight: Math.max(420, maxY + 160),
          ...(zoom === 1 ? {} : { width: canvasW, height: canvasH, transform: `scale(${zoom})`, transformOrigin: '0 0' }),
        }}
        onDragOver={(e) => {
          if (!isItemDrag(e) && !isOutsideDrag(e) && !isRoomDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDropOver(true);
        }}
        onDragLeave={(e) => {
          if (!canvas.current?.contains(e.relatedTarget as Node)) setDropOver(false);
        }}
        onDrop={onDrop}
        data-testid="room-canvas"
      >
        <svg className="room-lines" aria-hidden width={maxX + EDGE} height={Math.max(420, maxY + 160)}>
          {view.links.map((l) => {
            const a = box(l.from);
            const b = box(l.to);
            if (!a || !b) return null;
            // From the side facing the other, to the side facing back.
            const right = b.x > a.x + a.w;
            const left = b.x + b.w < a.x;
            const p1 = right
              ? { x: a.x + a.w, y: a.y + Math.min(a.h / 2, 40) }
              : left
                ? { x: a.x, y: a.y + Math.min(a.h / 2, 40) }
                : b.y > a.y
                  ? { x: a.x + a.w / 2, y: a.y + a.h }
                  : { x: a.x + a.w / 2, y: a.y };
            const p2 = right
              ? { x: b.x, y: b.y + Math.min(b.h / 2, 40) }
              : left
                ? { x: b.x + b.w, y: b.y + Math.min(b.h / 2, 40) }
                : b.y > a.y
                  ? { x: b.x + b.w / 2, y: b.y }
                  : { x: b.x + b.w / 2, y: b.y + b.h };
            const horizontal = right || left;
            const bend = horizontal ? Math.max(40, Math.abs(p2.x - p1.x) / 2) : Math.max(30, Math.abs(p2.y - p1.y) / 2);
            const d = horizontal
              ? `M${p1.x},${p1.y} C${p1.x + (right ? bend : -bend)},${p1.y} ${p2.x + (right ? -bend : bend)},${p2.y} ${p2.x},${p2.y}`
              : `M${p1.x},${p1.y} C${p1.x},${p1.y + (b.y > a.y ? bend : -bend)} ${p2.x},${p2.y + (b.y > a.y ? -bend : bend)} ${p2.x},${p2.y}`;
            const words = l.kinds.map(roomLinkWords).join(' · ');
            return (
              <g key={`${l.from}>${l.to}`} className="room-line" data-testid="room-line">
                <path d={d} />
                <text x={p1.x + (p2.x - p1.x) * 0.3} y={p1.y + (p2.y - p1.y) * 0.3 - 6} textAnchor="middle">
                  {words}
                </text>
              </g>
            );
          })}
        </svg>
        {connecting?.moved && cardBoxes.get(connecting.from) && (
          <svg className="connect-line" aria-hidden width={maxX + EDGE} height={Math.max(420, maxY + 160)}>
            {(() => {
              const a = cardBoxes.get(connecting.from) as Box;
              const t = connecting.over ? cardBoxes.get(connecting.over) : connecting.overDoor ? box(doorKey(connecting.overDoor)) : null;
              const x1 = connecting.x >= a.x + a.w / 2 ? a.x + a.w : a.x;
              const y1 = a.y + Math.min(a.h / 2, 28);
              const x2 = t ? (t.x > x1 ? t.x : t.x + t.w) : connecting.x;
              const y2 = t ? t.y + Math.min(t.h / 2, 28) : connecting.y;
              const bend = Math.max(40, Math.abs(x2 - x1) / 2) * (x2 >= x1 ? 1 : -1);
              return <path d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`} />;
            })()}
          </svg>
        )}
        <ItemLinks
          links={kept}
          choosing={choosing}
          boxes={cardBoxes}
          titles={cards}
          focus={focusKey}
          editing={editing}
          onEdit={setEditing}
          onChange={(id, patch) => void changeLink(id, patch)}
          width={maxX + EDGE}
          height={Math.max(420, maxY + 160)}
          room={canvasW}
          others={doorBoxes}
        />
        {view.doors.map((d) => {
          const k = doorKey(d.id);
          const at = spots.get(k);
          const also = (rooms.rooms.find((r) => r.id === d.id)?.parents ?? []).filter((p) => p !== roomId).map(titleOfRoom);
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: moved by pointer; Alt+arrows on its button do the same
            <div
              key={k}
              className={`room-cluster room-door-place${lifted === k ? ' is-lifted' : ''}`}
              data-cluster={k}
              style={at ? { left: at.x, top: at.y } : { left: 0, top: 0, visibility: 'hidden' }}
              onPointerDown={(e) => down(e, k)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={cancel}
              onKeyDown={(e) => nudge(e, k)}
              data-testid="room-door-place"
            >
              <DoorCard
                door={d}
                also={also}
                target={connecting?.overDoor === d.id || liftedOverDoor === d.id}
                onOpen={() => {
                  if (!swallow.current) rooms.openRoom(d.id, through);
                }}
                onMenu={(e) =>
                  openMenu(
                    e,
                    [
                      { label: 'Open', onSelect: () => rooms.openRoom(d.id, through) },
                      {
                        label: 'Take out of this room',
                        hint: 'It stays a room, with all in it',
                        onSelect: () => rooms.takeRoom(roomId, d.id),
                        testId: 'menu-door-take-out',
                      },
                    ],
                    d.title || 'Untitled room',
                  )
                }
              />
            </div>
          );
        })}
        {view.clusters.length === 0 && view.doors.length === 0 && (
          <div className="room-empty" data-testid="room-empty">
            <p className="empty-title">Nothing in this room yet</p>
            <p className="hint">
              Drag threads, sources and notes here from the sidebar, or drop files and links from your computer to read them
              as sources. Or choose what is in it.
            </p>
          </div>
        )}
        {view.clusters.map((c) => {
          const at = spots.get(c.key);
          const [head, ...rest] = c.cards;
          if (!head) return null;
          const lines = view.links.filter((l) => l.from === c.key || l.to === c.key);
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: moved by pointer; Alt+arrows on its cards do the same
            <div
              key={c.key}
              className={`room-cluster${lifted === c.key ? ' is-lifted' : ''}`}
              data-cluster={c.key}
              style={at ? { left: at.x, top: at.y } : { left: 0, top: 0, visibility: 'hidden' }}
              onPointerDown={(e) => down(e, c.key)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={cancel}
              onKeyDown={(e) => nudge(e, c.key)}
              data-testid="room-cluster"
              data-key={c.key}
            >
              {cardButton(head, true)}
              {rest.length > 0 && (
                <ul className="room-members">
                  {rest.map((x) => (
                    <li key={`${x.kind}:${x.id}`}>{cardButton(x, false)}</li>
                  ))}
                </ul>
              )}
              {lines.length > 0 && (
                <p className="sr-only">
                  {lines
                    .map((l) => {
                      const other = clusterOf.get(l.from === c.key ? l.to : l.from);
                      return `${l.kinds.map(roomLinkWords).join(', ')} ${other ? headOf(other).title : ''}`;
                    })
                    .join('; ')}
                </p>
              )}
            </div>
          );
        })}
      </div>
      </div>
      </div>
      {selectedCard && (
        <BoardInspector
          card={selectedCard}
          view={view}
          titles={cards}
          onOpen={() => onOpen(selectedCard.kind, selectedCard.id)}
          onOpenTarget={onOpenTarget}
          onLinkTo={() => setLinking({ key: `${selectedCard.kind}:${selectedCard.id}`, title: selectedCard.title })}
          onSelectCard={(k) => setBoardSelected(k)}
          onEditLink={(id) => setEditing(id)}
          onOpenConcept={(id) => {
            setConceptOn(id);
            show('concepts');
          }}
          onSpotlightConcept={(id) => setBoardFocus((f) => (f.kind === 'concept' && f.id === id ? { kind: 'all' } : { kind: 'concept', id }))}
          activeSpotlightConcept={boardFocus.kind === 'concept' ? boardFocus.id : null}
          onAskAbout={(text) => setAskSeed((s) => ({ text, n: (s?.n ?? 0) + 1 }))}
          onClose={() => setBoardSelected(null)}
        />
      )}
      </div>
        );
      })()}
      </div>
      <CreateHere
        title={room.title}
        puttingRoom={puttingRoom}
        onRoom={() => setPuttingRoom((p) => !p)}
        roomPanel={
          puttingRoom ? (
            <RoomHere
              room={room}
              onPut={async (childId) => {
                if (await rooms.putRoom(roomId, childId)) setPuttingRoom(false);
              }}
              onMake={async (title) => {
                const made = await rooms.create(title);
                if (made && (await rooms.putRoom(roomId, made.id))) setPuttingRoom(false);
              }}
              onClose={() => setPuttingRoom(false)}
            />
          ) : null
        }
        web={view.webAvailable ? room.web : null}
        onToggleWeb={async () => {
          await api.setRoomWeb(roomId, !room.web);
          await rooms.refresh();
        }}
        onAsk={async (question) => {
          const threadId = ulid();
          await api.createThread(notebookId, threadId);
          // In the room before the question, so its first answer knows the room.
          await api.addToRoom(roomId, [{ kind: 'thread', id: threadId }]);
          await api.ask(threadId, ulid(), question);
          await rooms.refresh();
          onOpen('thread', threadId);
        }}
        onNote={async () => {
          const noteId = ulid();
          await api.createNote(notebookId, noteId);
          await api.addToRoom(roomId, [{ kind: 'note', id: noteId }]);
          await rooms.refresh();
          onOpen('note', noteId);
        }}
        onSource={onAddSource}
        seed={askSeed}
      />
    </section>
  );
}

/**
 * The room's brief (ADR 0030), redesigned as a calm, collapsible 1-line bar:
 * shows the gist and an open-questions pill at a glance; expands on click for
 * full brief prose, clickable open questions and web source search.
 */
function RoomBrief({
  view,
  busy,
  onFindSources,
  onOpen,
  titles,
}: {
  view: RoomViewData;
  busy: boolean;
  onFindSources: () => Promise<void>;
  onOpen: (item: { kind: RoomKind | 'room'; id: string }) => void;
  titles: Map<string, RoomCard>;
}) {
  const { brief, reading, unread } = view;
  const [expanded, setExpanded] = useState(false);
  const [dismissedStatus, setDismissedStatus] = useState<string | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const things = view.clusters.reduce((n, c) => n + c.cards.length, 0);
  const pieces = view.conceptsToRead.pieces;
  const doors = view.doors.length;
  const held = [...(things ? [plural(things, 'thing')] : []), ...(doors ? [plural(doors, 'room')] : [])].join(' · ');
  const titleOfItem = (item: { kind: RoomKind | 'room'; id: string }) =>
    item.kind === 'room' ? (view.doors.find((d) => d.id === item.id)?.title ?? '') : (titles.get(`${item.kind}:${item.id}`)?.title ?? '');
  const status = !reading
    ? null
    : reading.phase === 'summaries'
      ? `Summarizing ${Math.min(reading.done + 1, reading.total)} of ${reading.total}…`
      : reading.phase === 'links'
        ? 'Looking for links between them…'
        : reading.phase === 'concepts'
          ? reading.total > 0
            ? `Reading your threads and notes for concepts: ${Math.min(reading.done, reading.total)} of ${plural(reading.total, 'piece')}…`
            : 'Putting the concepts in order…'
          : reading.phase === 'brief'
            ? 'Writing the brief: what the room adds up to…'
            : reading.phase === 'failed'
              ? reading.error
              : reading.stopped
                ? 'Stopped. What was read is kept; Read again carries on from there.'
                : `Read. ${reading.total ? `${reading.total === 1 ? '1 summary' : `${reading.total} summaries`} written` : 'Nothing new to summarize'}; ${plural(reading.suggested, 'link')} suggested${reading.suggested ? ': in Review' : ''}.${reading.concepts ? ` ${plural(reading.concepts, 'concept')} suggested.` : ''}${reading.error ? ` ${reading.error}` : ''}`;
  const progress =
    reading && busy
      ? reading.phase === 'summaries' && reading.total > 0
        ? (reading.done / reading.total) * 0.7
        : reading.phase === 'links'
          ? 0.75
          : reading.phase === 'concepts'
            ? 0.76 + (reading.total > 0 ? (0.16 * Math.min(reading.done, reading.total)) / reading.total : 0.12)
            : 0.94
      : null;
  const statusVisible = Boolean(status && (busy || reading?.phase === 'failed' || status !== dismissedStatus));
  const estCalls = unread + 2 + (pieces > 0 ? pieces + 3 : 0);

  return (
    <section
      className={`room-brief${busy ? ' is-reading' : ''}${brief ? '' : ' is-empty'}${expanded ? ' is-expanded' : ''}`}
      aria-label="Room brief"
      data-testid="room-brief"
    >
      <div className="room-brief-strip">
        <Orb size="small" />
        {brief ? (
          <>
            <button
              type="button"
              className="room-brief-toggle"
              onClick={() => setExpanded((x) => !x)}
              aria-expanded={expanded}
              data-testid="room-brief-toggle"
            >
              <span className={`room-brief-line${brief.fresh ? '' : ' is-stale'}`} data-testid="room-brief-text">
                {brief.text}
              </span>
              {!brief.fresh && <span className="room-brief-badge is-stale">older</span>}
              <span className="room-brief-chevron" aria-hidden>
                {expanded ? '▾' : '▸'}
              </span>
            </button>
            {brief.open.length > 0 && (
              <button
                type="button"
                className={`room-open-pill${expanded ? ' is-on' : ''}`}
                onClick={() => setExpanded((x) => !x)}
                aria-expanded={expanded}
                data-testid="room-open-pill"
              >
                ? {brief.open.length} open
              </button>
            )}
          </>
        ) : (
          <p className="room-brief-invite">
            <strong>Not read with AI yet</strong>
            <span className="hint">
              {' · '}about {estCalls} calls{pieces > 0 ? `, ${pieces} for concepts` : ''}
              {doors > 0 ? ' · sub-rooms join via their briefs' : ''}
            </span>
          </p>
        )}
      </div>
      {progress !== null && (
        <div className="room-brief-progress" aria-hidden>
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      {statusVisible && status && (
        <p className={`hint room-brief-status${reading?.phase === 'failed' ? ' is-error' : ''}`} role="status" data-testid="room-reading">
          <span>{status}</span>
          {!busy && (
            <button type="button" className="quiet inline" onClick={() => setDismissedStatus(status)} aria-label="Dismiss status">
              ×
            </button>
          )}
        </p>
      )}
      {brief && expanded && (
        <div className="room-brief-expanded" data-testid="room-brief-expanded">
          <div className="room-brief-main">
            <p className="room-brief-label">
              AI · read {day(brief.at)} · {held}
              {brief.fresh ? '' : ' · older: things changed since'}
            </p>
            <p className={`room-brief-text${brief.fresh ? '' : ' is-stale'}`}>{brief.text}</p>
          </div>
          {brief.open.length > 0 && (
            <div className="room-brief-col" data-testid="room-open">
              <p className="room-brief-label">Still open</p>
              <ul>
                {brief.open.map((o, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
                  <li key={i}>
                    {o.item ? (
                      <button
                        type="button"
                        className="room-open-q"
                        onClick={() => o.item && onOpen(o.item)}
                        title={`Open “${titleOfItem(o.item)}”`}
                        data-testid="room-open-q"
                      >
                        {o.question} <span aria-hidden>↗</span>
                      </button>
                    ) : (
                      <span>{o.question}</span>
                    )}
                  </li>
                ))}
              </ul>
              {view.webAvailable && (
                <button
                  type="button"
                  className="ai-button room-find-sources"
                  disabled={finding === 'busy'}
                  onClick={() => {
                    setFinding('busy');
                    onFindSources().then(
                      () => setFinding(null),
                      (err: unknown) => setFinding(err instanceof ApiFailure ? err.message : 'The web could not be searched.'),
                    );
                  }}
                  title="One search of the web for each open question; what it finds waits in Review"
                  data-testid="room-find-sources"
                >
                  <Orb size="small" />
                  {finding === 'busy' ? 'Searching the web…' : 'Find sources for these'}
                </button>
              )}
              {finding && finding !== 'busy' && (
                <p className="hint is-error" role="alert">
                  {finding}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Making things in the room (ADR 0030): a question starts a thread here; a note or a source goes in it. */
function CreateHere({
  title,
  puttingRoom,
  onRoom,
  roomPanel,
  web,
  onToggleWeb,
  onAsk,
  onNote,
  onSource,
  seed,
}: {
  title: string;
  /** A question started elsewhere in the room (Ask about this concept, ADR 0036), to finish and send. */
  seed?: { text: string; n: number } | null;
  /** Putting a room in this one (ADR 0032): whether its panel is open, how to open it, and the panel. */
  puttingRoom: boolean;
  onRoom: () => void;
  roomPanel: ReactNode;
  /** Whether its questions may search the web; null when the web cannot be searched with this model. */
  web: boolean | null;
  onToggleWeb: () => Promise<void>;
  onAsk: (question: string) => Promise<void>;
  onNote: () => Promise<void>;
  onSource: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new seed, once
  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    const el = box.current;
    if (el) {
      el.focus();
      el.setSelectionRange(seed.text.length, seed.text.length);
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [seed?.n]);
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : 'It could not be made.');
      setBusy(false);
    }
  };
  const ask = () => {
    const q = text.trim();
    if (q && !busy) void run(() => onAsk(q));
  };
  return (
    <div className="room-create" data-testid="room-create">
      {problem && (
        <p className="hint is-error" role="alert">
          {problem}
        </p>
      )}
      {roomPanel}
      <div className="room-create-bar">
        <button type="button" className="quiet" onClick={() => void run(onNote)} disabled={busy} data-testid="room-note-here">
          ▤ Note here
        </button>
        <button type="button" className="quiet" onClick={onSource} disabled={busy} data-testid="room-source-here">
          ❡ Source here
        </button>
        <button
          type="button"
          className={puttingRoom ? 'active' : 'quiet'}
          onClick={onRoom}
          aria-expanded={puttingRoom}
          title="Put a smaller room inside this one, or make one"
          data-testid="room-room-here"
        >
          ⌂ Room here
        </button>
        {web !== null && (
          <button
            type="button"
            className={`room-web-toggle${web ? ' is-on' : ''}`}
            onClick={() => void onToggleWeb()}
            aria-pressed={web}
            title={web ? 'Questions asked here may search the web (DeepSeek search). Click to stop.' : 'Questions asked here do not search the web. Click to let them.'}
            data-testid="room-web"
          >
            ◎ Web {web ? 'on' : 'off'}
          </button>
        )}
        <textarea
          ref={box}
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              ask();
            }
          }}
          placeholder={`Ask in “${title}”: a new thread here, answered with what this room holds…`}
          aria-label={`Ask in the room “${title}”`}
          data-testid="room-ask"
        />
        <button type="button" className="primary" onClick={ask} disabled={busy || !text.trim()} data-testid="room-ask-send">
          Ask
        </button>
      </div>
    </div>
  );
}

const DOOR_GLYPH: Record<'thread' | 'source' | 'note' | 'room', string> = { ...GLYPH, room: '⌂' };
const cut = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

/**
 * The way into this room (ADR 0032), above its name: the rooms passed through to get here, each one click back;
 * opened another way, the rooms it is in.
 */
function RoomWhere({ room, path }: { room: Room; path: string[] }) {
  const rooms = useRooms();
  const byId = new Map(rooms.rooms.map((r) => [r.id, r]));
  // The way you came, while it still holds: each room inside the one before it.
  const chain = [...path, room.id];
  const holds = chain.every((id, i) => i === 0 || (byId.get(id)?.parents ?? (id === room.id ? room.parents : [])).includes(chain[i - 1] as string));
  const title = (id: string) => byId.get(id)?.title || 'Untitled room';
  if (path.length > 0 && holds) {
    return (
      <nav className="room-path" aria-label="The way you came in" data-testid="room-path">
        {path.map((id, i) => (
          <Fragment key={id}>
            <button type="button" className="room-trail-room" onClick={() => rooms.openRoom(id, path.slice(0, i))} data-testid="room-path-room">
              ⌂ {title(id)}
            </button>
            <span className="room-path-sep" aria-hidden>
              ›
            </span>
          </Fragment>
        ))}
      </nav>
    );
  }
  if (room.parents.length === 0) return null;
  return (
    <nav className="room-path" aria-label="The rooms it is in" data-testid="room-path">
      <span className="hint">Inside</span>
      {room.parents.map((id) => (
        <button key={id} type="button" className="room-trail-room" onClick={() => rooms.openRoom(id)} data-testid="room-path-room">
          ⌂ {title(id)}
        </button>
      ))}
    </nav>
  );
}

/**
 * A room inside this one (ADR 0032), as a door: its name, a picture of what it holds (a tile for each thing, in
 * its colour), a few of its things, its brief if it was read. It opens the room; a card drawn onto it goes in.
 */
function DoorCard({
  door,
  also,
  target,
  onOpen,
  onMenu,
}: {
  door: Door;
  also: string[];
  target: boolean;
  onOpen: () => void;
  onMenu: (e: MouseEvent) => void;
}) {
  const c = door.counts;
  const holds = holdsOf(c);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: right-click is a shortcut; its button opens the room
    <div className={`room-door${target ? ' is-target' : ''}`} onContextMenu={onMenu} data-door-id={door.id} data-testid="room-door">
      <button type="button" className="room-door-open" onClick={onOpen} title={`Open the room “${door.title}”`} data-testid="room-door-open">
        <span className="room-card-kind">
          <span aria-hidden>⌂ </span>Room inside
        </span>
        <span className="room-card-title">{door.title || 'Untitled room'}</span>
        {door.kinds.length > 0 && (
          <span className="room-door-picture" aria-hidden>
            {door.kinds.map((k, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed picture
              <i key={i} className={`room-door-tile is-${k}`} />
            ))}
          </span>
        )}
        <span className="room-card-marks">{holds || 'Nothing in it yet'}</span>
      </button>
      {door.brief ? (
        <p className={`room-door-brief${door.fresh ? '' : ' is-stale'}`} data-testid="room-door-brief">
          <span className="room-gist-by">AI{door.fresh ? '' : ', older'} · </span>
          {cut(door.brief, 240)}
        </p>
      ) : (
        door.things.length > 0 && (
          <ul className="room-door-things">
            {door.things.map((t, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
              <li key={i}>
                <span aria-hidden>{DOOR_GLYPH[t.kind]} </span>
                {t.title || 'Untitled'}
              </li>
            ))}
          </ul>
        )
      )}
      {also.length > 0 && <p className="hint room-door-also">Also in {also.join(', ')}</p>}
    </div>
  );
}

/** Putting a room in this one (ADR 0032): a room there is (none that would end up inside itself), or a new one. */
function RoomHere({
  room,
  onPut,
  onMake,
  onClose,
}: {
  room: Room;
  onPut: (childId: string) => Promise<void>;
  onMake: (title: string) => Promise<void>;
  onClose: () => void;
}) {
  const rooms = useRooms();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const doors = rooms.rooms.flatMap((r) => r.rooms.map((child) => ({ parent: r.id, child })));
  const can = rooms.rooms.filter((r) => r.id !== room.id && !room.rooms.includes(r.id) && !wouldLoop(doors, room.id, r.id));
  const run = (what: Promise<void>) => {
    setBusy(true);
    void what.finally(() => setBusy(false));
  };
  return (
    <div className="room-here" data-testid="room-here">
      <p className="room-here-head">
        Put a room inside “{room.title}”: a smaller part of its subject. It shows here as a door; what is in it stays in it.
      </p>
      <div className="room-here-rooms">
        {can.map((r) => (
          <button key={r.id} type="button" className="room-trail-room" onClick={() => run(onPut(r.id))} disabled={busy} data-testid="room-here-pick">
            ⌂ {r.title || 'Untitled room'}
          </button>
        ))}
        {can.length === 0 && <span className="hint">No other room can go in it.</span>}
      </div>
      <form
        className="room-here-new"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && !busy) run(onMake(title.trim()));
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Or a new room inside it"
          aria-label="Name of a new room inside this one"
          maxLength={200}
          data-testid="room-here-new"
        />
        <button type="submit" disabled={busy || !title.trim()} data-testid="room-here-make">
          Make
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
      </form>
    </div>
  );
}

/** How a link reads, from its first end: its own words, or its kind's. */
const linkWords = (l: ItemLink) => l.label || LINK_WORDS[l.kind];

/**
 * Links between cards (ADRs 0027, 0029): kept links, each a line in its
 * kind's colour with an arrow from one end to the other. Its words show for
 * the card in focus (a dot in its colour otherwise), and open the editor:
 * change its kind or words, turn it around, delete it. A line the AI is still
 * choosing the meaning of glows.
 */
function ItemLinks({
  links,
  choosing,
  boxes,
  titles,
  focus,
  editing,
  onEdit,
  onChange,
  width,
  height,
  room,
  others,
}: {
  links: ItemLink[];
  /** The link whose kind the AI is choosing. */
  choosing: string | null;
  boxes: Map<string, Box>;
  titles: Map<string, RoomCard>;
  focus: string | null;
  editing: string | null;
  onEdit: (id: string | null) => void;
  onChange: (id: string, patch: Parameters<typeof api.updateLink>[1] | 'delete') => void;
  width: number;
  height: number;
  /** How wide the room is on screen: a link between cards one above the other goes round the side with room. */
  room: number;
  /** Other things on the map words must not cover: the doors (ADR 0032). */
  others: Box[];
}) {
  const labelEls = useRef(new Map<string, HTMLElement>());
  const [labelSizes, setLabelSizes] = useState<Map<string, { w: number; h: number }>>(new Map());
  const drawn = links.flatMap((l) => {
    const from = `${l.from.kind}:${l.from.id}`;
    const to = `${l.to.kind}:${l.to.id}`;
    const a = boxes.get(from);
    const b = boxes.get(to);
    if (!a || !b) return [];
    // Side by side: from the facing sides. One above the other: out of a side and back in.
    const right = b.x >= a.x + a.w - 4;
    const left = b.x + b.w <= a.x + 4;
    const ay = a.y + Math.min(a.h / 2, 28);
    const by = b.y + Math.min(b.h / 2, 28);
    let curve: Curve;
    if (right || left) {
      const x1 = right ? a.x + a.w : a.x;
      const x2 = right ? b.x : b.x + b.w;
      const bend = Math.max(40, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
      curve = [
        { x: x1, y: ay },
        { x: x1 + bend, y: ay },
        { x: x2 - bend, y: by },
        { x: x2, y: by },
      ];
    } else {
      const outer = Math.max(a.x + a.w, b.x + b.w);
      const inner = Math.min(a.x, b.x);
      const toRight = outer + 150 <= room || inner < 150;
      const x1 = toRight ? a.x + a.w : a.x;
      const x2 = toRight ? b.x + b.w : b.x;
      const out = toRight ? outer + 76 : inner - 76;
      curve = [
        { x: x1, y: ay },
        { x: out, y: ay },
        { x: out, y: by },
        { x: x2, y: by },
      ];
    }
    const [p0, p1, p2, p3] = curve;
    const d = `M${p0.x},${p0.y} C${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`;
    return [{ l, from, to, d, curve }];
  });
  const text = (l: ItemLink) => (l.id === choosing ? 'AI is choosing…' : linkWords(l));
  const lit = (x: { from: string; to: string; l: ItemLink }) => !focus || x.from === focus || x.to === focus || x.l.id === editing;
  // Words show for the card in focus, the link open, the one being chosen; a dot otherwise.
  const worded = (x: { from: string; to: string; l: ItemLink }) =>
    x.l.id === editing || x.l.id === choosing || (focus !== null && (x.from === focus || x.to === focus));
  // Words go on their line where they cover no card and no other words; sizes are measured once drawn.
  const spots = placeLabels(
    drawn.map((x) => ({
      id: x.l.id,
      curve: x.curve,
      ...(worded(x) ? (labelSizes.get(x.l.id) ?? { w: Math.min(116, 16 + text(x.l).length * 6.5), h: 20 }) : { w: 12, h: 12 }),
    })),
    [...boxes.values(), ...others],
  );
  useLayoutEffect(() => {
    const next = new Map<string, { w: number; h: number }>();
    for (const [id, el] of labelEls.current) if (!el.classList.contains('is-dot')) next.set(id, { w: el.offsetWidth, h: el.offsetHeight });
    const same = [...next].every(([id, z]) => labelSizes.get(id)?.w === z.w && labelSizes.get(id)?.h === z.h);
    if (!same) setLabelSizes(next);
  });
  const mid = (id: string) => spots.get(id) ?? { x: 0, y: 0 };
  const open = drawn.find((x) => x.l.id === editing);
  return (
    <>
      <svg className="item-lines" aria-hidden width={width} height={height}>
        <defs>
          {LINK_KINDS.map((k) => (
            <marker key={k} id={`item-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className={`kind-${k}`} d="M1 1L9 5L1 9" />
            </marker>
          ))}
        </defs>
        {drawn.map((x) => (
          <path
            key={x.l.id}
            d={x.d}
            className={`item-line kind-${x.l.kind}${lit(x) ? '' : ' is-faded'}${x.l.id === choosing ? ' is-choosing' : ''}`}
            markerEnd={`url(#item-arrow-${x.l.kind})`}
            data-testid="item-line"
            data-kind={x.l.kind}
          />
        ))}
      </svg>
      {drawn.map((x) => (
        <button
          key={x.l.id}
          ref={(el) => {
            if (el) labelEls.current.set(x.l.id, el);
            else labelEls.current.delete(x.l.id);
          }}
          type="button"
          className={`link-label kind-${x.l.kind}${worded(x) ? '' : ' is-dot'}${lit(x) ? '' : ' is-faded'}${x.l.id === editing ? ' is-open' : ''}${x.l.id === choosing ? ' is-choosing' : ''}`}
          style={{ left: mid(x.l.id).x, top: mid(x.l.id).y }}
          onClick={() => onEdit(x.l.id === editing ? null : x.l.id)}
          aria-expanded={x.l.id === editing}
          aria-label={worded(x) ? undefined : linkWords(x.l)}
          title={`“${titles.get(x.from)?.title ?? ''}” ${linkWords(x.l)} “${titles.get(x.to)?.title ?? ''}”${x.l.why ? ` · ${x.l.why}` : ''}`}
          data-testid="link-label"
          data-status={x.l.status}
          data-kind={x.l.kind}
          data-link-id={x.l.id}
        >
          {worded(x) ? text(x.l) : ''}
        </button>
      ))}
      {open && (
        <LinkEditor
          key={`${open.l.id}:${open.l.updatedAt}`}
          link={open.l}
          choosing={open.l.id === choosing}
          from={titles.get(open.from)?.title ?? ''}
          to={titles.get(open.to)?.title ?? ''}
          at={{ x: Math.min(Math.max(mid(open.l.id).x, 172), width - 172), y: mid(open.l.id).y }}
          onClose={() => onEdit(null)}
          onChange={(patch) => {
            if (patch === 'delete' || (typeof patch === 'object' && patch.status === 'dismissed')) onEdit(null);
            onChange(open.l.id, patch);
          }}
        />
      )}
    </>
  );
}

function LinkEditor({
  link,
  choosing,
  from,
  to,
  at,
  onClose,
  onChange,
}: {
  link: ItemLink;
  choosing: boolean;
  from: string;
  to: string;
  at: { x: number; y: number };
  onClose: () => void;
  onChange: (patch: Parameters<typeof api.updateLink>[1] | 'delete') => void;
}) {
  const [label, setLabel] = useState(link.label ?? '');
  const by = link.by === 'ai' ? 'Suggested by the AI' : link.by === 'assistant' ? 'Made by the Assistant' : link.why ? 'Drawn by you; the AI chose what it means' : 'Drawn by you';
  const saveLabel = () => {
    if ((link.label ?? '') !== label.trim()) onChange({ label: label.trim() || null });
  };
  return (
    <section
      className="link-editor"
      style={{ left: at.x, top: at.y + 18 }}
      aria-label="This link"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      data-testid="link-editor"
    >
      <p className="link-editor-says">
        “{from || 'Untitled'}” <strong>{link.label || LINK_WORDS[link.kind]}</strong> “{to || 'Untitled'}”
      </p>
      {choosing ? (
        <p className="hint link-editor-by is-choosing" data-testid="link-choosing">
          <Orb size="small" /> The AI is reading both and choosing what this line means…
        </p>
      ) : (
        <p className="hint link-editor-by" data-testid="link-by">
          {by}
          {link.status === 'suggested' ? ', not kept yet' : ''}
          {link.why ? `: ${link.why}` : '.'}
        </p>
      )}
      <div className="link-editor-row">
        <label>
          <span className="sr-only">Kind</span>
          <select
            value={link.kind}
            onChange={(e) => onChange({ kind: e.target.value as LinkKind })}
            data-testid="link-kind"
          >
            {LINK_KINDS.map((k) => (
              <option key={k} value={k}>
                {LINK_WORDS[k]}
              </option>
            ))}
          </select>
        </label>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={saveLabel}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveLabel();
          }}
          placeholder="Or your own words"
          aria-label="Your own words for this link"
          maxLength={200}
          data-testid="link-words"
        />
      </div>
      <div className="link-editor-row">
        {link.status === 'suggested' && (
          <button type="button" onClick={() => onChange({ status: 'accepted' })} data-testid="link-keep">
            Keep
          </button>
        )}
        <button type="button" className="quiet" onClick={() => onChange({ flip: true })} data-testid="link-flip">
          Turn around
        </button>
        {link.status === 'suggested' ? (
          <button type="button" className="quiet" onClick={() => onChange({ status: 'dismissed' })} data-testid="link-dismiss">
            Dismiss
          </button>
        ) : (
          <button type="button" className="quiet" onClick={() => onChange('delete')} data-testid="link-delete">
            Delete
          </button>
        )}
        <button type="button" className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}

/** One unified Review panel for every AI suggestion in the room: concepts, placements, links, and web finds. */
function UnifiedReview({
  concepts,
  homes,
  allConcepts,
  links,
  webFinds,
  titles,
  onSelectConcept,
  onKeepConcept,
  onDropConcept,
  onKeepHome,
  onDropHome,
  onKeepAllConcepts,
  onChangeLink,
  onKeepAllLinks,
  onKeepEverything,
  onWebChanged,
  onClose,
}: {
  concepts: Concept[];
  homes: Array<{ c: Concept; home: NonNullable<Concept['home']>; main: boolean }>;
  allConcepts: Concept[];
  links: ItemLink[];
  webFinds: RoomViewData['webFinds'];
  titles: Map<string, RoomCard>;
  onSelectConcept: (id: string) => void;
  onKeepConcept: (id: string) => void;
  onDropConcept: (id: string) => void;
  onKeepHome: (id: string, parentId?: string) => void;
  onDropHome: (id: string, parentId?: string) => void;
  onKeepAllConcepts: () => void;
  onChangeLink: (id: string, patch: Parameters<typeof api.updateLink>[1]) => void;
  onKeepAllLinks: () => void;
  onKeepEverything: () => void;
  onWebChanged: () => void;
  onClose: () => void;
}) {
  const byConceptId = new Map(allConcepts.map((c) => [c.id, c]));
  const title = (r: { kind: RoomKind; id: string }) => titles.get(`${r.kind}:${r.id}`)?.title || 'Untitled';
  const conceptTotal = concepts.length + homes.length;
  const total = conceptTotal + links.length + webFinds.length;
  return (
    <section className="room-review unified-review" aria-label="AI suggestions to review" data-testid="room-review">
      <header className="room-review-head">
        <Orb size="small" />
        <strong>Review · {plural(total, 'suggestion')}</strong>
        <span className="hint">Keep what fits; dismissed suggestions stay dismissed.</span>
        {conceptTotal + links.length > 0 && (
          <button type="button" className="quiet" onClick={onKeepEverything} data-testid="unified-review-keep-all">
            Keep all
          </button>
        )}
        <button type="button" className="quiet" onClick={onClose} aria-label="Close review">
          ×
        </button>
      </header>
      {conceptTotal > 0 && (
        <div className="unified-review-group" data-testid="unified-review-concepts">
          <div className="unified-review-subhead">
            <span>Concepts &amp; placements · {conceptTotal}</span>
            <button type="button" className="quiet inline" onClick={onKeepAllConcepts} data-testid="unified-keep-concepts">
              Keep all concepts
            </button>
          </div>
          <ul>
            {concepts.map((c) => (
              <li key={c.id} className="review-row" data-testid="unified-review-concept">
                <p className="review-says">
                  <button type="button" className="quiet inline review-name" onClick={() => onSelectConcept(c.id)}>
                    {CONCEPT_GLYPH} {c.title}
                  </button>
                  <span className="hint">
                    {' · '}
                    {isTopic(c, allConcepts) ? 'topic' : c.home ? `${HOW_WORDS[c.home.how]} ${byConceptId.get(c.home.id)?.title ?? ''}` : 'top level'}
                    {!isTopic(c, allConcepts) && ` · ${workLine(c)}`}
                  </span>
                </p>
                <div className="review-actions">
                  <button type="button" onClick={() => onKeepConcept(c.id)} data-testid="unified-concept-keep">
                    Keep
                  </button>
                  <button type="button" className="quiet" onClick={() => onDropConcept(c.id)} data-testid="unified-concept-drop">
                    Not this
                  </button>
                </div>
              </li>
            ))}
            {homes.map(({ c, home, main }) => (
              <li key={`${c.id}>${home.id}`} className="review-row" data-testid="unified-review-home">
                <p className="review-says">
                  <button type="button" className="quiet inline review-name" onClick={() => onSelectConcept(c.id)}>
                    ↳ {c.title}
                  </button>
                  <span className="hint">
                    {' '}
                    {HOW_WORDS[home.how]} {byConceptId.get(home.id)?.title}
                    {main ? '' : ' (also)'}
                  </span>
                </p>
                <div className="review-actions">
                  <button type="button" onClick={() => onKeepHome(c.id, home.id)}>
                    Keep
                  </button>
                  <button type="button" className="quiet" onClick={() => onDropHome(c.id, home.id)}>
                    Not this
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {links.length > 0 && (
        <div className="unified-review-group" data-testid="unified-review-links">
          <div className="unified-review-subhead">
            <span>Links between materials · {links.length}</span>
            <button type="button" className="quiet inline" onClick={onKeepAllLinks} data-testid="review-keep-all">
              Keep all links
            </button>
          </div>
          <ul>
            {links.map((l) => (
              <li key={l.id} className="review-row" data-testid="review-row" data-link-id={l.id}>
                <p className="review-says">
                  “{title(l.from)}” <span className={`legend-kind kind-${l.kind}`}>{linkWords(l)}</span> “{title(l.to)}”
                </p>
                {l.why && <p className="hint review-why">{l.why}</p>}
                <div className="review-actions">
                  <button type="button" onClick={() => onChangeLink(l.id, { status: 'accepted' })} data-testid="link-keep">
                    Keep
                  </button>
                  <label>
                    <span className="sr-only">Kind</span>
                    <select value={l.kind} onChange={(e) => onChangeLink(l.id, { kind: e.target.value as LinkKind })} data-testid="link-kind">
                      {LINK_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {LINK_WORDS[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="quiet" onClick={() => onChangeLink(l.id, { flip: true })} data-testid="link-flip">
                    Turn around
                  </button>
                  <button type="button" className="quiet" onClick={() => onChangeLink(l.id, { status: 'dismissed' })} data-testid="link-dismiss">
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {webFinds.length > 0 && (
        <div className="unified-review-group room-review-web" data-testid="room-review-web">
          <WebFinds key={webFinds.map((f) => f.id).join()} finds={webFinds} title="Sources for what is still open" onAdded={onWebChanged} />
        </div>
      )}
    </section>
  );
}

/** Persistent side inspector for a selected Board card: full AI summary, clickable quotes, concepts here, links, and open questions. */
function BoardInspector({
  card,
  view,
  titles,
  onOpen,
  onOpenTarget,
  onLinkTo,
  onSelectCard,
  onEditLink,
  onOpenConcept,
  onSpotlightConcept,
  activeSpotlightConcept,
  onAskAbout,
  onClose,
}: {
  card: RoomCard;
  view: RoomViewData;
  titles: Map<string, RoomCard>;
  onOpen: () => void;
  onOpenTarget: (target: VaultTarget) => void;
  onLinkTo: () => void;
  onSelectCard: (key: string) => void;
  onEditLink: (linkId: string) => void;
  onOpenConcept: (conceptId: string) => void;
  onSpotlightConcept: (conceptId: string) => void;
  activeSpotlightConcept: string | null;
  onAskAbout: (text: string) => void;
  onClose: () => void;
}) {
  const key = `${card.kind}:${card.id}`;
  const gist = view.gists[key];
  const marks = marksOf(card);
  const openSides = card.kind !== 'note' ? card.marks.open : 0;
  const openBrief = (view.brief?.open ?? []).filter((o) => o.item && o.item.kind !== 'room' && `${o.item.kind}:${o.item.id}` === key);
  const cardLinks = view.itemLinks.filter(
    (l) => l.status === 'accepted' && (`${l.from.kind}:${l.from.id}` === key || `${l.to.kind}:${l.to.id}` === key),
  );
  const cardConcepts = view.concepts.filter((c) => !isTopic(c, view.concepts) && (c.members as string[]).includes(key));

  return (
    <aside className={`board-inspector kind-${card.kind}`} aria-label={`Inspect “${card.title || 'Untitled'}”`} data-testid="board-inspector">
      <div className="board-inspector-top">
        <span className="board-inspector-kind">
          <span aria-hidden>{GLYPH[card.kind]} </span>
          {kindName(card)}
          {marks ? ` · ${marks}` : ''}
        </span>
        <button type="button" className="quiet inline" onClick={onClose} aria-label="Close inspector" data-testid="board-inspector-close">
          ×
        </button>
      </div>
      <h3 className="board-inspector-title" data-testid="board-inspector-title">
        {card.title || 'Untitled'}
      </h3>
      <div className="board-inspector-actions">
        <button type="button" className="primary" onClick={onOpen} data-testid="board-inspector-open">
          Open ↗
        </button>
        <button type="button" className="quiet" onClick={onLinkTo} data-testid="board-inspector-link">
          Link to…
        </button>
        <button type="button" className="quiet" onClick={() => onAskAbout(`About “${card.title || 'Untitled'}”: `)} data-testid="board-inspector-ask">
          Ask about this
        </button>
      </div>
      {gist && (
        <div className={`board-inspector-gist${gist.fresh ? '' : ' is-stale'}`} data-testid="board-inspector-gist">
          <p className="concepts-label">
            AI · summary{gist.fresh ? '' : ' · older'}
          </p>
          <p className="board-inspector-gist-text">{gist.text}</p>
          {gist.points.length > 0 && (
            <ul className="room-points">
              {gist.points.map((p, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
                <li key={i}>
                  {p.target ? (
                    <button
                      type="button"
                      className="room-point"
                      onClick={() => p.target && onOpenTarget(p.target)}
                      title={p.target.quote ? `“${p.target.quote}”` : 'Open where it is'}
                      data-testid="room-point"
                    >
                      <span aria-hidden>↗ </span>
                      {p.text}
                    </button>
                  ) : (
                    <span className="room-point is-unfound" title="Its words were not found in the original">
                      {p.text}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {cardConcepts.length > 0 && (
        <div className="board-inspector-section" data-testid="board-inspector-concepts">
          <p className="concepts-label">Concepts here · {cardConcepts.length}</p>
          <div className="board-inspector-chips">
            {cardConcepts.map((c) => (
              <span key={c.id} className={`concept-chip${activeSpotlightConcept === c.id ? ' is-on' : ''}`}>
                <button type="button" className="quiet inline" onClick={() => onSpotlightConcept(c.id)} title="Spotlight this concept on the Board" data-testid="board-inspector-spotlight">
                  {CONCEPT_GLYPH} {c.title}
                </button>
                <button type="button" className="quiet inline" onClick={() => onOpenConcept(c.id)} title="Open in Concepts" aria-label={`Open ${c.title} in Concepts`}>
                  ↗
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      {cardLinks.length > 0 && (
        <div className="board-inspector-section" data-testid="board-inspector-links">
          <p className="concepts-label">Links · {cardLinks.length}</p>
          <ul className="board-inspector-link-list">
            {cardLinks.map((l) => {
              const out = `${l.from.kind}:${l.from.id}` === key;
              const otherKey = out ? `${l.to.kind}:${l.to.id}` : `${l.from.kind}:${l.from.id}`;
              const otherTitle = titles.get(otherKey)?.title || 'Untitled';
              return (
                <li key={l.id}>
                  <span className={`legend-kind kind-${l.kind}`}>{linkWords(l)}</span>{' '}
                  <button type="button" className="quiet inline" onClick={() => onSelectCard(otherKey)}>
                    {out ? `→ ${otherTitle}` : `← ${otherTitle}`}
                  </button>{' '}
                  <button type="button" className="quiet inline hint" onClick={() => onEditLink(l.id)}>
                    Edit
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(openBrief.length > 0 || openSides > 0) && (
        <div className="concept-open-box">
          <p className="concepts-label">Still open</p>
          <ul className="concept-open-list">
            {openBrief.map((o, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
              <li key={i}>
                <span>? {o.question}</span>{' '}
                <button type="button" className="quiet inline" onClick={() => onAskAbout(o.question)}>
                  Ask ↗
                </button>
              </li>
            ))}
            {openSides > 0 && <li>{plural(openSides, 'side question')} you did not come back from</li>}
          </ul>
        </div>
      )}
    </aside>
  );
}
