import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useData } from '../data/DataContext';
import { breakableIcon, progressionIcon, shopkeeperIcon, strokeIcon } from '../utils/iconPaths';
import type { AreaData, CastleSide, MapLayerToggles, MapScope, RoomData } from '../types';

const CELL = 16;
const GAP_CELLS = 4;
const CASTLE_CELLS = 64;
const CASTLE_PX = CASTLE_CELLS * CELL;
const MIN_SCALE = 0.06;
const MAX_SCALE = 6;
const TOP_SAFE = 78;

interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

interface HoverState {
  areaId: string;
  roomId: string;
  sx: number;
  sy: number;
}

interface CastleCanvasProps {
  scope: MapScope;
  layers: MapLayerToggles;
  selectedRoomId: string | null;
  selectedAreaId: string | null;
  visitedRooms: Record<string, boolean>;
  highlightedRoomIds: Set<string>;
  highlightedAreaIds: Set<string>;
  focusRoomRequest: { roomId: string; nonce: number } | null;
  focusAreaRequest: { areaId: string; nonce: number } | null;
  markMode: boolean;
  bottomInset: number;
  rightInset: number;
  onSelectRoom: (roomId: string) => void;
  onClearSelection: () => void;
  onToggleVisited: (roomId: string) => void;
}

interface MapDebugStats {
  frames: number;
  lastRenderMs: number;
  roomsDrawn: number;
  scale: number;
  x: number;
  y: number;
  lastFrameAt: number;
}

declare global {
  interface Window {
    __sotnMapDebug?: MapDebugStats;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Top offset for canvas rulers in standalone mode. The fixed
 *  top-edge sampler strip suppresses iOS's status-bar blur, so the
 *  axis can sit just below the Dynamic Island: on Dynamic Island
 *  phones the status-bar frame is 54pt, the top safe area 59-62pt, and the
 *  island is ~11pt from the top and ~36.7pt tall (bottom ~48pt).
 *  inset+0 puts the line on the safe-area boundary (~62pt, ~14pt
 *  below the island), label pills at inset+8..22. A compact call
 *  island widens sideways but
 *  keeps the same bottom; the expanded call card is transient.
 *  Tab mode: no offset. */
let cachedStandaloneTopPad: number | null = null;
function standaloneTopPad(): number {
  if (cachedStandaloneTopPad !== null) return cachedStandaloneTopPad;
  let pad = 0;
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) {
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)';
      document.body.appendChild(probe);
      pad = parseFloat(getComputedStyle(probe).paddingTop) || 0;
      probe.remove();
    }
  } catch {
    pad = 0;
  }
  cachedStandaloneTopPad = pad;
  return pad;
}

/** Last settled viewport, restored on reload when scope/layout still match. */
const VIEWPORT_STORAGE_KEY = 'sotn-viewport-v1';
const VIEWPORT_SAVE_THROTTLE_MS = 500;

interface SavedViewport {
  x: number;
  y: number;
  scale: number;
  scope: MapScope;
  stacked: boolean;
  ts: number;
}

function loadSavedViewport(): SavedViewport | null {
  try {
    const raw = window.localStorage.getItem(VIEWPORT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedViewport> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const { x, y, scale, scope: savedScope, stacked, ts } = parsed;
    if (
      typeof x !== 'number' || !Number.isFinite(x) ||
      typeof y !== 'number' || !Number.isFinite(y) ||
      typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0 ||
      (savedScope !== 'both' && savedScope !== 'normal' && savedScope !== 'inverted') ||
      typeof stacked !== 'boolean'
    ) {
      return null;
    }
    return {
      x,
      y,
      scale,
      scope: savedScope,
      stacked,
      ts: typeof ts === 'number' && Number.isFinite(ts) ? ts : 0,
    };
  } catch {
    return null;
  }
}

function storeSavedViewport(record: SavedViewport): void {
  try {
    window.localStorage.setItem(VIEWPORT_STORAGE_KEY, JSON.stringify(record));
  } catch {
    /* storage unavailable — the viewport simply will not persist */
  }
}

/** Below this width the two castles stack vertically instead of side by side. */
const STACK_BREAKPOINT = 768;

function isStackedLayout(scope: MapScope, width: number): boolean {
  return scope === 'both' && width > 0 && width < STACK_BREAKPOINT;
}

/** Pixel size of the whole castle world for the current scope + layout. */
function castleWorldSize(scope: MapScope, stacked: boolean): { w: number; h: number } {
  if (scope !== 'both') return { w: CASTLE_PX, h: CASTLE_PX };
  const span = (CASTLE_CELLS * 2 + GAP_CELLS) * CELL;
  return stacked ? { w: CASTLE_PX, h: span } : { w: span, h: CASTLE_PX };
}

/** World offset of a castle plate: side-by-side on desktop, stacked on mobile. */
function castleOffset(
  side: CastleSide,
  scope: MapScope,
  stacked: boolean
): { ox: number; oy: number } {
  if (scope !== 'both' || side !== 'inverted') return { ox: 0, oy: 0 };
  const gap = (CASTLE_CELLS + GAP_CELLS) * CELL;
  return stacked ? { ox: 0, oy: gap } : { ox: gap, oy: 0 };
}

function roomOrigin(
  room: RoomData,
  scope: MapScope,
  stacked: boolean
): { px: number; py: number } {
  const { ox, oy } = castleOffset(room.castle, scope, stacked);
  return { px: room.x * CELL + ox, py: room.y * CELL + oy };
}

interface PaintedRoom {
  room: RoomData;
  px: number;
  py: number;
  area: AreaData | undefined;
  dimmed: boolean;
  isSelectedArea: boolean;
  isSaturn: boolean;
  isVisited: boolean;
}

const outlinedSaveSprites = new Map<string, HTMLCanvasElement>();

/** Makes a display-resolution sprite with a hard, even white pixel outline. */
function outlinedSaveSprite(
  img: HTMLImageElement,
  width: number,
  height: number,
  dpr: number
): HTMLCanvasElement | null {
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  const border = Math.max(1, Math.round(0.625 * dpr));
  const key = `${pixelWidth}x${pixelHeight}x${border}`;
  const cached = outlinedSaveSprites.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth + border * 2;
  canvas.height = pixelHeight + border * 2;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.drawImage(img, border, border, pixelWidth, pixelHeight);

  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const occupied = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < occupied.length; i += 1) {
    occupied[i] = data[i * 4 + 3] >= 32 ? 1 : 0;
  }

  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const index = y * canvas.width + x;
      if (occupied[index]) continue;
      let outline = false;
      for (let dy = -border; dy <= border && !outline; dy += 1) {
        for (let dx = -border; dx <= border; dx += 1) {
          if (dx * dx + dy * dy > border * border) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (
            nx >= 0 &&
            nx < canvas.width &&
            ny >= 0 &&
            ny < canvas.height &&
            occupied[ny * canvas.width + nx]
          ) {
            outline = true;
            break;
          }
        }
      }
      if (!outline) continue;
      const offset = index * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  outlinedSaveSprites.set(key, canvas);
  return canvas;
}

/** Draws the game save polyhedron with a crisp white outline. */
function drawSaveImage(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  img: HTMLImageElement,
  view: ViewTransform,
  dpr: number
) {
  const height = size * view.scale;
  const width = height * (img.naturalWidth / img.naturalHeight);
  const outlined = outlinedSaveSprite(img, width, height, dpr);
  if (!outlined) return;
  const screenX = view.x + cx * view.scale;
  const screenY = view.y + cy * view.scale;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    outlined,
    screenX - outlined.width / (2 * dpr),
    screenY - outlined.height / (2 * dpr),
    outlined.width / dpr,
    outlined.height / dpr
  );
  ctx.restore();
}

/** Mixes a hex colour toward white by `amount` (0-1), preserving hue ratios. */
function tintTowardWhite(hex: string, amount: number): string {
  const raw = hex.replace('#', '');
  if (raw.length !== 6) return hex;
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const t = clamp(amount, 0, 1);
  const mix = (channel: number) => Math.round(channel + (255 - channel) * t);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function topInsetFor(w: number): number {
  // Mobile header stacks hamburger + search icon (two 44px rows).
  return w < 768 ? 120 : TOP_SAFE;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function CastleCanvas({
  scope,
  layers,
  selectedRoomId,
  selectedAreaId,
  visitedRooms,
  highlightedRoomIds,
  highlightedAreaIds,
  focusRoomRequest,
  focusAreaRequest,
  markMode,
  bottomInset,
  rightInset,
  onSelectRoom,
  onClearSelection,
  onToggleVisited,
}: CastleCanvasProps) {
  const data = useData();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const viewRef = useRef<ViewTransform>({ x: 0, y: 0, scale: 0.5 });
  const userInteractedRef = useRef(false);
  /** Latest scope for the stable viewport saver/flush callbacks. */
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  /** Initial restore is attempted exactly once, on the first resize. */
  const initialViewportHandledRef = useRef(false);
  /** Last scope the scope-change effect handled (null = not yet run). */
  const handledScopeRef = useRef<MapScope | null>(null);
  const viewportDirtyRef = useRef(false);
  const viewportSaveTimerRef = useRef<number | null>(null);
  const viewportLastSaveAtRef = useRef(0);
  const hoverRef = useRef<HoverState | null>(null);
  /** Last room a touch/pen pointer rested on — drives the coordinate chip. */
  const touchFocusRef = useRef<{ roomId: string; sx: number; sy: number } | null>(null);
  const saveIconRef = useRef<HTMLImageElement | null>(null);
  const warpIconRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const debugRef = useRef<MapDebugStats>({
    frames: 0,
    lastRenderMs: 0,
    roomsDrawn: 0,
    scale: 0,
    x: 0,
    y: 0,
    lastFrameAt: 0,
  });

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    mode: 'none' as 'none' | 'pan' | 'pinch',
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
    startTime: 0,
    lastX: 0,
    lastY: 0,
    lastT: 0,
    vx: 0,
    vy: 0,
    pinchDist: 1,
    pinchScale: 1,
    pinchWorldX: 0,
    pinchWorldY: 0,
  });
  const inertiaRef = useRef({ vx: 0, vy: 0, raf: null as number | null });
  const animRef = useRef<number | null>(null);

  const visibleRooms = useMemo(
    () => (scope === 'both' ? data.rooms : data.rooms.filter((r) => r.castle === scope)),
    [data.rooms, scope]
  );

  // Connection/corridor rooms that belong to the selected area's region:
  // flood the *whole* corridor chain touching the area (same flood the
  // perimeter outline uses), not just the first tile past each doorway.
  // The fill pass uses this so corridor tiles take the area's colour and
  // are exempt from dimming, exactly like the area's own rooms.
  const adjacentConnections = useMemo(() => {
    if (!selectedAreaId) return new Set<string>();
    const result = new Set<string>();
    const seen = new Set<string>();
    const queue: RoomData[] = [];
    for (const room of data.roomsByArea.get(selectedAreaId) ?? []) {
      seen.add(room.id);
      queue.push(room);
    }
    while (queue.length > 0) {
      const room = queue.shift()!;
      const byCoord = data.roomsByCoord[room.castle];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const neighbour = byCoord.get(`${room.x + dx},${room.y + dy}`);
        if (!neighbour || seen.has(neighbour.id)) continue;
        if (neighbour.areaId !== 'connection') continue;
        seen.add(neighbour.id);
        result.add(neighbour.id);
        queue.push(neighbour);
      }
    }
    return result;
  }, [data, selectedAreaId]);

  /**
   * Progression chevrons, worked out once from the room graph:
   * - only real passages count (door/open on both sides), so walled-off
   *   neighbours along the same border never fake a direction;
   * - at least two areas must be involved, including multi-exit warp junctions;
   * - stacked doorway rooms sharing a pair are clustered to a single chevron.
   */
  const progressionByRoom = useMemo(() => {
    type Cand = { id: string; pairKey: string; dx: number; dy: number; x: number; y: number; castle: CastleSide };
    const dirs = [
      { dx: 0, dy: -1, edge: 'top' },
      { dx: 0, dy: 1, edge: 'bottom' },
      { dx: -1, dy: 0, edge: 'left' },
      { dx: 1, dy: 0, edge: 'right' },
    ] as const;
    const oppEdge = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;

    // First-playthrough order (not data numericId): chevrons point the way
    // you first travel through each doorway.
    const ORDER: Record<CastleSide, string[]> = {
      normal: [
        'entrance', 'alchemy-laboratory', 'underground-garden', 'marble-gallery',
        'cursed-prison', 'outer-wall', 'long-library', 'royal-chapel',
        'olroxs-quarters', 'colosseum', 'clock-tower', 'underground-caverns',
        'abandoned-mine', 'catacombs', 'castle-keep',
      ],
      inverted: [
        'reverse-keep', 'reverse-clock-tower', 'reverse-outer-wall', 'forbidden-library',
        'anti-chapel', 'death-wings-lair', 'reverse-colosseum', 'reverse-caverns',
        'soul-prison', 'necromancy-laboratory', 'reverse-entrance', 'hell-garden',
        'cave', 'floating-catacombs', 'black-marble-gallery',
      ],
    };
    const rankOf = (castle: CastleSide, areaId: string) => {
      const idx = ORDER[castle].indexOf(areaId);
      return idx >= 0 ? idx : 90 + (data.areaById.get(areaId)?.numericId ?? 0);
    };
    // One-way doors whose first traversal goes backwards in the order:
    // Marble Gallery -> Entrance, Black Marble Gallery -> Reverse Entrance,
    // and Olrox's Quarters -> Royal Chapel (the connecting statue can
    // only be broken from the Olrox side, so that doorway is first
    // crossed westward even though Royal Chapel is reached earlier).
    const REVERSED_PAIRS = new Set([
      'normal|entrance|marble-gallery',
      'normal|olroxs-quarters|royal-chapel',
      'inverted|black-marble-gallery|reverse-entrance',
    ]);

    const cands = new Map<string, Cand>();
    for (const room of data.rooms) {
      // Progression markers belong to the separate grey connection rooms.
      // Loading transition tiles are classified as connections in rooms.json.
      if (room.areaId !== 'connection') continue;
      const byCoord = data.roomsByCoord[room.castle];
      const exits: { dx: number; dy: number; areaId: string; warp: boolean }[] = [];
      for (const dir of dirs) {
        if (room.walls[dir.edge] === 'wall') continue;
        const neighbour = byCoord.get(`${room.x + dir.dx},${room.y + dir.dy}`);
        if (!neighbour || neighbour.areaId === 'connection') continue;
        if (neighbour.walls[oppEdge[dir.edge]] === 'wall') continue;
        exits.push({ dx: dir.dx, dy: dir.dy, areaId: neighbour.areaId, warp: neighbour.roomType === 'warp' });
      }
      const distinct = [...new Set(exits.map((e) => e.areaId))];
      const warpExit = exits.find((exit) => exit.warp);
      if (distinct.length < 2 && !warpExit) continue;
      const pairKey = [...distinct].sort().join('|');
      const reversed = REVERSED_PAIRS.has(`${room.castle}|${pairKey}`);
      const sortedDistinct = [...distinct].sort(
        (a, b) => rankOf(room.castle, a) - rankOf(room.castle, b)
      );
      const toAreaId = reversed ? sortedDistinct[0] : sortedDistinct[sortedDistinct.length - 1];
      // Only the original Normal Entrance warp is first entered by teleporting:
      // its switch is on the warp side. Other chevrons lead toward the warp.
      // Do not apply this exception to the added Garden warp or Reverse Entrance.
      const toExit = warpExit
        ? room.id === 'N-16-38'
          ? exits.find((exit) => !exit.warp)
          : warpExit
        : exits.find((e) => e.areaId === toAreaId);
      if (!toExit) continue;
      cands.set(room.id, {
        id: room.id,
        pairKey: `${room.castle}|${[...distinct].sort().join('|')}${warpExit ? '|warp' : ''}`,
        dx: toExit.dx,
        dy: toExit.dy,
        x: room.x,
        y: room.y,
        castle: room.castle,
      });
    }

    const result = new Map<string, { dx: number; dy: number }>();
    const visited = new Set<string>();
    for (const start of cands.values()) {
      if (visited.has(start.id)) continue;
      const cluster: Cand[] = [];
      const stack = [start];
      visited.add(start.id);
      while (stack.length > 0) {
        const cur = stack.pop() as Cand;
        cluster.push(cur);
        const byCoord = data.roomsByCoord[cur.castle];
        for (const dir of dirs) {
          const neighbour = byCoord.get(`${cur.x + dir.dx},${cur.y + dir.dy}`);
          if (!neighbour || visited.has(neighbour.id)) continue;
          const next = cands.get(neighbour.id);
          if (next && next.pairKey === start.pairKey) {
            visited.add(next.id);
            stack.push(next);
          }
        }
      }
      cluster.sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
      const rep = cluster[0];
      result.set(rep.id, { dx: rep.dx, dy: rep.dy });
    }
    return result;
  }, [data]);

  /** Rooms holding a shopkeeper counter (Master Librarian interaction). */
  const shopkeeperRoomIds = useMemo(() => {
    const ids = new Set<string>();
    for (const area of data.areas) {
      for (const interaction of area.interactions ?? []) {
        if (/librarian/i.test(interaction.title)) ids.add(interaction.roomId);
      }
    }
    return ids;
  }, [data.areas]);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      drawRef.current();
    });
  }, []);

  const stopInertia = useCallback(() => {
    if (inertiaRef.current.raf !== null) {
      window.cancelAnimationFrame(inertiaRef.current.raf);
      inertiaRef.current.raf = null;
    }
    inertiaRef.current.vx = 0;
    inertiaRef.current.vy = 0;
  }, []);

  const cancelAnimation = useCallback(() => {
    if (animRef.current !== null) {
      window.cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
  }, []);

  /** Minimum zoom keeps the map at least as large as its fitted screen size. */
  const minZoomForViewport = useCallback(
    (w = sizeRef.current.w, h = sizeRef.current.h) => {
      if (w <= 0 || h <= 0) return MIN_SCALE;
      const world = castleWorldSize(scope, isStackedLayout(scope, w));
      const padX = w < 700 ? 16 : 48;
      const availW = Math.max(1, w - padX * 2);
      const availH = Math.max(1, h - topInsetFor(w) - (w < 700 ? 22 : 40));
      // Portrait screens are usually width-limited; landscape screens are
      // usually height-limited. Use the tighter fit so the full pair stays visible.
      return Math.max(0.08, Math.min(availW / world.w, availH / world.h));
    },
    [scope]
  );

  /** Keeps the view inside the castle plate without empty-space overscroll. */
  const clampView = useCallback(
    (view: ViewTransform): ViewTransform => {
      const { w, h } = sizeRef.current;
      if (w <= 0 || h <= 0) return view;
      const world = castleWorldSize(scope, isStackedLayout(scope, w));
      // Clamp against the same available rect fitView uses (below the top
      // bar, above the bottom inset) so the minimum-zoom resting position
      // is exactly the initial fit position — no jump on first zoom-out.
      const padX = w < 700 ? 16 : 48;
      const top = topInsetFor(w);
      const bottom = w < 700 ? 22 : 40;
      const clampAxis = (
        pos: number,
        loBound: number,
        hiBound: number,
        extent: number
      ) => {
        const span = hiBound - loBound;
        if (extent * view.scale <= span) {
          return loBound + (span - extent * view.scale) / 2;
        }
        return Math.min(Math.max(pos, hiBound - extent * view.scale), loBound);
      };
      return {
        x: clampAxis(view.x, padX, w - padX, world.w),
        y: clampAxis(view.y, top, h - bottom, world.h),
        scale: view.scale,
      };
    },
    [scope]
  );

  /** Persists the settled viewport (flushed on settle/hide/unload). */
  const flushViewportSave = useCallback(() => {
    if (viewportSaveTimerRef.current !== null) {
      window.clearTimeout(viewportSaveTimerRef.current);
      viewportSaveTimerRef.current = null;
    }
    if (!viewportDirtyRef.current) return;
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;
    const view = viewRef.current;
    if (
      !Number.isFinite(view.x) ||
      !Number.isFinite(view.y) ||
      !Number.isFinite(view.scale) ||
      view.scale <= 0
    ) {
      viewportDirtyRef.current = false;
      return;
    }
    viewportDirtyRef.current = false;
    viewportLastSaveAtRef.current = Date.now();
    storeSavedViewport({
      x: view.x,
      y: view.y,
      scale: view.scale,
      scope: scopeRef.current,
      stacked: isStackedLayout(scopeRef.current, w),
      ts: Date.now(),
    });
  }, []);

  /** Throttled trailing saver for in-gesture view changes. */
  const queueViewportSave = useCallback(() => {
    viewportDirtyRef.current = true;
    if (viewportSaveTimerRef.current !== null) return;
    const elapsed = Date.now() - viewportLastSaveAtRef.current;
    const delay = Math.max(0, VIEWPORT_SAVE_THROTTLE_MS - elapsed);
    viewportSaveTimerRef.current = window.setTimeout(() => {
      viewportSaveTimerRef.current = null;
      flushViewportSave();
    }, delay);
  }, [flushViewportSave]);

  /**
   * Applies the saved viewport when scope and stacked-layout class still
   * match the current ones. Returns false (caller fits) otherwise.
   */
  const tryRestoreSavedViewport = useCallback((): boolean => {
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return false;
    const saved = loadSavedViewport();
    const currentScope = scopeRef.current;
    if (!saved || saved.scope !== currentScope) return false;
    if (saved.stacked !== isStackedLayout(currentScope, w)) return false;
    const scale = clamp(
      saved.scale,
      Math.max(MIN_SCALE, minZoomForViewport(w, h)),
      MAX_SCALE
    );
    viewRef.current = clampView({ x: saved.x, y: saved.y, scale });
    userInteractedRef.current = true;
    queueViewportSave();
    scheduleRender();
    return true;
  }, [clampView, minZoomForViewport, queueViewportSave, scheduleRender]);

  const animateTo = useCallback(
    (rawTarget: ViewTransform, duration = 420, centerTarget = false) => {
      // Focusing an area may need to expose empty canvas around the castle
      // edge to put that area in the centre. Ordinary pan/zoom stays clamped.
      const target = centerTarget ? rawTarget : clampView(rawTarget);
      cancelAnimation();
      stopInertia();
      const from = { ...viewRef.current };
      const started = performance.now();
      userInteractedRef.current = true;
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / duration);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const next = {
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased,
          scale: from.scale + (target.scale - from.scale) * eased,
        };
        viewRef.current = centerTarget ? next : clampView(next);
        queueViewportSave();
        drawRef.current();
        if (t < 1) {
          animRef.current = window.requestAnimationFrame(step);
        } else {
          animRef.current = null;
          flushViewportSave();
        }
      };
      animRef.current = window.requestAnimationFrame(step);
    },
    [cancelAnimation, stopInertia, clampView, flushViewportSave, queueViewportSave]
  );

  const fitView = useCallback(() => {
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;
    const world = castleWorldSize(scope, isStackedLayout(scope, w));
    const padX = w < 700 ? 16 : 48;
    const top = topInsetFor(w);
    const bottom = w < 700 ? 22 : 40;
    const availW = Math.max(1, w - padX * 2);
    const availH = Math.max(1, h - top - bottom);
    const scale = clamp(
      Math.max(minZoomForViewport(w, h), Math.min(availW / world.w, availH / world.h)),
      0.08,
      2.5
    );
    const x = padX + (availW - world.w * scale) / 2;
    const y = top + (availH - world.h * scale) / 2;
    viewRef.current = clampView({ x, y, scale });
    queueViewportSave();
    scheduleRender();
  }, [clampView, minZoomForViewport, scope, scheduleRender, queueViewportSave]);

  const ensureRoomVisible = useCallback(
    (roomId: string) => {
      const room = data.roomById.get(roomId);
      if (!room) return;
      const { w, h } = sizeRef.current;
      const view = viewRef.current;
      const { px, py } = roomOrigin(room, scope, isStackedLayout(scope, w));
      const cx = view.x + (px + CELL / 2) * view.scale;
      const cy = view.y + (py + CELL / 2) * view.scale;
      const left = 24;
      const right = w - rightInset - 24;
      const top = topInsetFor(w) + 10;
      const bottom = h - bottomInset - 24;
      let nx = view.x;
      let ny = view.y;
      if (cx < left) nx += left - cx;
      else if (cx > right) nx -= cx - right;
      if (cy < top) ny += top - cy;
      else if (cy > bottom) ny -= cy - bottom;
      if (nx !== view.x || ny !== view.y) {
        viewRef.current = clampView({ x: nx, y: ny, scale: view.scale });
        queueViewportSave();
        scheduleRender();
      }
    },
    [bottomInset, data.roomById, rightInset, scheduleRender, scope, clampView, queueViewportSave]
  );

  const focusRoom = useCallback(
    (roomId: string) => {
      const room = data.roomById.get(roomId);
      if (!room) return;
      const { w, h } = sizeRef.current;
      const { px, py } = roomOrigin(room, scope, isStackedLayout(scope, w));
      const scale = clamp(Math.max(viewRef.current.scale, 1.7), MIN_SCALE, MAX_SCALE);
      const availW = Math.max(1, w - rightInset);
      const availH = Math.max(1, h - bottomInset - topInsetFor(w));
      const x = availW / 2 - (px + CELL / 2) * scale;
      const y = topInsetFor(w) + availH / 2 - (py + CELL / 2) * scale;
      animateTo({ x, y, scale });
    },
    [animateTo, bottomInset, data.roomById, rightInset, scope]
  );

  const focusArea = useCallback(
    (areaId: string) => {
      const areaRooms = data.roomsByArea.get(areaId);
      if (!areaRooms || areaRooms.length === 0) return;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const stacked = isStackedLayout(scope, sizeRef.current.w);
      for (const room of areaRooms) {
        const { px, py } = roomOrigin(room, scope, stacked);
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px + CELL);
        maxY = Math.max(maxY, py + CELL);
      }
      const { w, h } = sizeRef.current;
      const availW = Math.max(1, w - rightInset);
      const availH = Math.max(1, h - bottomInset - topInsetFor(w));
      const bw = Math.max(CELL * 3, maxX - minX);
      const bh = Math.max(CELL * 3, maxY - minY);
      const scale = clamp(
        Math.max(
          minZoomForViewport(w, h),
          Math.min((availW * 0.82) / bw, (availH * 0.82) / bh)
        ),
        0.12,
        2.6
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      animateTo({
        x: availW / 2 - cx * scale,
        y: topInsetFor(w) + availH / 2 - cy * scale,
        scale,
      }, 420, true);
    },
    [animateTo, bottomInset, data.roomsByArea, minZoomForViewport, rightInset, scope]
  );

  const hitTest = useCallback(
    (clientX: number, clientY: number): RoomData | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const view = viewRef.current;
      const wx = (clientX - rect.left - view.x) / view.scale;
      const wy = (clientY - rect.top - view.y) / view.scale;
      const cellX = Math.floor(wx / CELL);
      const cellY = Math.floor(wy / CELL);

      if (scope === 'both') {
        if (isStackedLayout(scope, sizeRef.current.w)) {
          if (cellX < 0 || cellX >= CASTLE_CELLS) return null;
          if (cellY >= 0 && cellY < CASTLE_CELLS) {
            return data.roomsByCoord.normal.get(`${cellX},${cellY}`) ?? null;
          }
          const invertedY = cellY - (CASTLE_CELLS + GAP_CELLS);
          if (invertedY >= 0 && invertedY < CASTLE_CELLS) {
            return data.roomsByCoord.inverted.get(`${cellX},${invertedY}`) ?? null;
          }
          return null;
        }
        if (cellY < 0 || cellY >= CASTLE_CELLS) return null;
        if (cellX >= 0 && cellX < CASTLE_CELLS) {
          return data.roomsByCoord.normal.get(`${cellX},${cellY}`) ?? null;
        }
        const invertedX = cellX - (CASTLE_CELLS + GAP_CELLS);
        if (invertedX >= 0 && invertedX < CASTLE_CELLS) {
          return data.roomsByCoord.inverted.get(`${invertedX},${cellY}`) ?? null;
        }
        return null;
      }

      if (cellY < 0 || cellY >= CASTLE_CELLS) return null;
      if (scope === 'normal') {
        return data.roomsByCoord.normal.get(`${cellX},${cellY}`) ?? null;
      }
      return data.roomsByCoord.inverted.get(`${cellX},${cellY}`) ?? null;
    },
    [data.roomsByCoord, scope]
  );

  const updateHover = useCallback(
    (clientX: number, clientY: number) => {
      const room = hitTest(clientX, clientY);
      const canvas = canvasRef.current;
      if (!room || !canvas) {
        if (hoverRef.current) {
          hoverRef.current = null;
          scheduleRender();
        }
        return;
      }
      const rect = canvas.getBoundingClientRect();
      hoverRef.current = {
        areaId: room.areaId,
        roomId: room.id,
        sx: clientX - rect.left,
        sy: clientY - rect.top,
      };
      scheduleRender();
    },
    [hitTest, scheduleRender]
  );

  const updateTouchFocus = useCallback(
    (clientX: number, clientY: number) => {
      const room = hitTest(clientX, clientY);
      const canvas = canvasRef.current;
      if (!room || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      touchFocusRef.current = {
        roomId: room.id,
        sx: clientX - rect.left,
        sy: clientY - rect.top,
      };
      scheduleRender();
    },
    [hitTest, scheduleRender]
  );

  const handleTap = useCallback(
    (clientX: number, clientY: number) => {
      const room = hitTest(clientX, clientY);
      if (!room) {
        onClearSelection();
        return;
      }
      if (markMode) onToggleVisited(room.id);
      else onSelectRoom(room.id);
    },
    [hitTest, markMode, onClearSelection, onSelectRoom, onToggleVisited]
  );

  const zoomAt = useCallback(
    (sx: number, sy: number, factor: number) => {
      cancelAnimation();
      const view = viewRef.current;
      const nextScale = clamp(view.scale * factor, minZoomForViewport(), MAX_SCALE);
      const worldX = (sx - view.x) / view.scale;
      const worldY = (sy - view.y) / view.scale;
      viewRef.current = clampView({
        x: sx - worldX * nextScale,
        y: sy - worldY * nextScale,
        scale: nextScale,
      });
      userInteractedRef.current = true;
      queueViewportSave();
      scheduleRender();
    },
    [cancelAnimation, scheduleRender, clampView, minZoomForViewport, queueViewportSave]
  );

  // Keep the canvas backing store in sync with its CSS size and DPR.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (!initialViewportHandledRef.current) {
        // First resize on mount: restore the saved viewport for this scope
        // when one matches, otherwise keep the existing first-fit behaviour.
        initialViewportHandledRef.current = true;
        if (!tryRestoreSavedViewport()) fitView();
      } else if (!userInteractedRef.current) fitView();
      else {
        const view = viewRef.current;
        const minScale = minZoomForViewport(w, h);
        if (view.scale < minScale) {
          const worldX = (w / 2 - view.x) / view.scale;
          const worldY = (h / 2 - view.y) / view.scale;
          viewRef.current = clampView({
            x: w / 2 - worldX * minScale,
            y: h / 2 - worldY * minScale,
            scale: minScale,
          });
          queueViewportSave();
        }
        scheduleRender();
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();
    return () => ro.disconnect();
  }, [clampView, fitView, minZoomForViewport, scheduleRender, queueViewportSave, tryRestoreSavedViewport]);

  // Refit whenever the castle scope changes. The first run is mount, where
  // the resize effect above already restored or fitted the initial view —
  // leave that alone so a saved viewport is never refitted over on load.
  useEffect(() => {
    if (handledScopeRef.current === null) {
      handledScopeRef.current = scope;
      if (!initialViewportHandledRef.current) {
        initialViewportHandledRef.current = true;
        if (!tryRestoreSavedViewport()) {
          userInteractedRef.current = false;
          fitView();
        }
      }
      return;
    }
    if (handledScopeRef.current === scope) return;
    handledScopeRef.current = scope;
    userInteractedRef.current = false;
    fitView();
  }, [fitView, tryRestoreSavedViewport, scope]);

  // Flush a pending viewport save when the page hides/closes (so a fast
  // reload or tab-close cannot lose the last settled view) and on unmount.
  useEffect(() => {
    const flush = () => flushViewportSave();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [flushViewportSave]);

  // Search / deep-link focus requests.
  useEffect(() => {
    if (focusRoomRequest) focusRoom(focusRoomRequest.roomId);
  }, [focusRoomRequest, focusRoom]);

  useEffect(() => {
    if (focusAreaRequest) focusArea(focusAreaRequest.areaId);
  }, [focusAreaRequest, focusArea]);

  // Keep the selected room above the mobile bottom sheet.
  useEffect(() => {
    if (!selectedRoomId) return;
    if (focusRoomRequest?.roomId === selectedRoomId) return;
    ensureRoomVisible(selectedRoomId);
  }, [ensureRoomVisible, focusRoomRequest, selectedRoomId, bottomInset, rightInset]);

  // Native, non-passive wheel zoom anchored at the cursor.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0016);
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, factor);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    window.__sotnMapDebug = debugRef.current;
    return () => {
      if (window.__sotnMapDebug === debugRef.current) {
        delete window.__sotnMapDebug;
      }
    };
  }, []);

  // Save-point polyhedron sprite (the in-game sprite, soft-alpha cut).
  useEffect(() => {
    const img = new Image();
    img.onload = () => scheduleRender();
    img.src = new URL(`${import.meta.env.BASE_URL}map/save-point.png`, document.baseURI).href;
    saveIconRef.current = img;
  }, [scheduleRender]);

  // Warp-room gradient (used as the cell background instead of a flat fill).
  useEffect(() => {
    const img = new Image();
    img.onload = () => scheduleRender();
    img.src = new URL(`${import.meta.env.BASE_URL}map/warp-gradient.png`, document.baseURI).href;
    warpIconRef.current = img;
  }, [scheduleRender]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    pointersRef.current.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType !== 'mouse') updateTouchFocus(event.clientX, event.clientY);
    cancelAnimation();
    stopInertia();

    const gesture = gestureRef.current;
    const now = performance.now();

    if (pointersRef.current.size === 1) {
      gesture.mode = 'pan';
      gesture.startX = point.x;
      gesture.startY = point.y;
      gesture.origX = viewRef.current.x;
      gesture.origY = viewRef.current.y;
      gesture.moved = false;
      gesture.startTime = now;
      gesture.lastX = point.x;
      gesture.lastY = point.y;
      gesture.lastT = now;
      gesture.vx = 0;
      gesture.vy = 0;
    } else if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const view = viewRef.current;
      gesture.mode = 'pinch';
      gesture.pinchDist = Math.max(1, dist);
      gesture.pinchScale = view.scale;
      gesture.pinchWorldX = (midX - view.x) / view.scale;
      gesture.pinchWorldY = (midY - view.y) / view.scale;
      gesture.moved = true;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    if (!pointersRef.current.has(event.pointerId)) {
      if (event.pointerType === 'mouse') updateHover(event.clientX, event.clientY);
      return;
    }
    pointersRef.current.set(event.pointerId, point);
    if (event.pointerType !== 'mouse') updateTouchFocus(event.clientX, event.clientY);
    const gesture = gestureRef.current;

    if (pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const nextScale = clamp(
        gesture.pinchScale * (dist / Math.max(1, gesture.pinchDist)),
        minZoomForViewport(),
        MAX_SCALE
      );
      viewRef.current = clampView({
        x: midX - gesture.pinchWorldX * nextScale,
        y: midY - gesture.pinchWorldY * nextScale,
        scale: nextScale,
      });
      gesture.moved = true;
      userInteractedRef.current = true;
      queueViewportSave();
      scheduleRender();
      return;
    }

    if (gesture.mode !== 'pan') return;
    const dx = point.x - gesture.startX;
    const dy = point.y - gesture.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) gesture.moved = true;
    if (!gesture.moved) return;

    const now = performance.now();
    const dt = Math.max(1, now - gesture.lastT);
    gesture.vx = ((point.x - gesture.lastX) / dt) * 16;
    gesture.vy = ((point.y - gesture.lastY) / dt) * 16;
    gesture.lastX = point.x;
    gesture.lastY = point.y;
    gesture.lastT = now;
    userInteractedRef.current = true;
    viewRef.current = clampView({
      ...viewRef.current,
      x: gesture.origX + dx,
      y: gesture.origY + dy,
    });
    queueViewportSave();
    scheduleRender();
  };

  const endPointer = (event: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pointersRef.current.delete(event.pointerId);
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* pointer may already be released */
    }
    if (event.pointerType !== 'mouse') updateTouchFocus(event.clientX, event.clientY);
    const gesture = gestureRef.current;

    if (pointersRef.current.size === 1) {
      const [point] = [...pointersRef.current.values()];
      gesture.mode = 'pan';
      gesture.startX = point.x;
      gesture.startY = point.y;
      gesture.origX = viewRef.current.x;
      gesture.origY = viewRef.current.y;
      gesture.moved = true;
      gesture.lastX = point.x;
      gesture.lastY = point.y;
      gesture.lastT = performance.now();
      return;
    }

    if (pointersRef.current.size > 1) return;

    const duration = performance.now() - gesture.startTime;
    if (!cancelled && !gesture.moved && duration < 500) {
      handleTap(event.clientX, event.clientY);
    } else if (!cancelled && gesture.moved) {
      const speed = Math.hypot(gesture.vx, gesture.vy);
      if (speed > 0.6) {
        inertiaRef.current.vx = clamp(gesture.vx, -60, 60);
        inertiaRef.current.vy = clamp(gesture.vy, -60, 60);
        const step = () => {
          const inertia = inertiaRef.current;
          if (Math.abs(inertia.vx) < 0.05 && Math.abs(inertia.vy) < 0.05) {
            inertia.raf = null;
            flushViewportSave();
            return;
          }
          viewRef.current = clampView({
            ...viewRef.current,
            x: viewRef.current.x + inertia.vx,
            y: viewRef.current.y + inertia.vy,
          });
          queueViewportSave();
          inertia.vx *= 0.92;
          inertia.vy *= 0.92;
          drawRef.current();
          inertia.raf = window.requestAnimationFrame(step);
        };
        inertiaRef.current.raf = window.requestAnimationFrame(step);
      }
    }
    // Gestures without inertia have settled now; inertia flushes at its end.
    if (inertiaRef.current.raf === null) flushViewportSave();
    gesture.mode = 'none';
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    endPointer(event, false);
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    endPointer(event, true);
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    if (w <= 0 || h <= 0) return;

    const startedAt = performance.now();
    const view = viewRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);

    const vx0 = -view.x / view.scale;
    const vy0 = -view.y / view.scale;
    const vx1 = (w - view.x) / view.scale;
    const vy1 = (h - view.y) / view.scale;

    const stacked = isStackedLayout(scope, w);
    const castles =
      scope === 'both'
        ? [
            { side: 'normal' as const, ...castleOffset('normal', scope, stacked) },
            { side: 'inverted' as const, ...castleOffset('inverted', scope, stacked) },
          ]
        : [{ side: scope, ox: 0, oy: 0 }];

    // Castle plates: plain black fill only, no border stroke — the map
    // sits directly on the black background with no visible plate edge.
    // (No background gridlines either: they showed through the
    // semi-transparent room fills and coincidentally sat under doors/
    // walls on every 8th cell boundary, reading as faint stray lines.)
    for (const castle of castles) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(castle.ox, castle.oy, CASTLE_PX, CASTLE_PX);
    }

    const markerScale = 1 / view.scale;
    const zf = clamp(view.scale, 1, 3);
    const mpx = (pixels: number) => pixels * zf * markerScale;
    const wallWidth = 1.4 * markerScale;
    // Device-pixel snapping helpers (world units in, world units out).
    const snapX = (wx: number) =>
      (Math.round((view.x + wx * view.scale) * dpr) / dpr - view.x) / view.scale;
    const snapY = (wy: number) =>
      (Math.round((view.y + wy * view.scale) * dpr) / dpr - view.y) / view.scale;
    let drawn = 0;
    const painted: PaintedRoom[] = [];

    // Region flood for fills: an area's region is its own rooms plus the
    // whole corridor chain touching them (mirrors the perimeter outline).
    // Hover wash and located-area gold wash use the same regions, so
    // corridor tiles highlight/wash together with their area instead of
    // only the border following them.
    const regionConnectionIds = (baseRooms: RoomData[]): Set<string> => {
      const seen = new Set(baseRooms.map((r) => r.id));
      const queue = [...baseRooms];
      const out = new Set<string>();
      while (queue.length > 0) {
        const room = queue.shift()!;
        const byCoord = data.roomsByCoord[room.castle];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const n = byCoord.get(`${room.x + dx},${room.y + dy}`);
          if (!n || seen.has(n.id) || n.areaId !== 'connection') continue;
          seen.add(n.id);
          out.add(n.id);
          queue.push(n);
        }
      }
      return out;
    };
    const regionIdsFor = (baseRooms: RoomData[]): Set<string> => {
      const ids = new Set(baseRooms.map((r) => r.id));
      for (const id of regionConnectionIds(baseRooms)) ids.add(id);
      return ids;
    };
    const hoverDraw = hoverRef.current;
    const hoverWashIds = (() => {
      if (!hoverDraw) return new Set<string>();
      if (hoverDraw.areaId === 'connection') {
        const room = data.roomById.get(hoverDraw.roomId);
        return room ? regionIdsFor([room]) : new Set<string>();
      }
      return regionIdsFor(data.roomsByArea.get(hoverDraw.areaId) ?? []);
    })();
    const highlightedWashIds = new Set<string>();
    for (const areaId of highlightedAreaIds) {
      for (const id of regionIdsFor(data.roomsByArea.get(areaId) ?? [])) {
        highlightedWashIds.add(id);
      }
    }

    // Pass 1: room fills. Walls and markers are painted in a second pass so a
    // neighbouring room's fill can never cover a shared wall.
    for (const room of visibleRooms) {
      const { px, py } = roomOrigin(room, scope, stacked);
      if (px + CELL < vx0 || px > vx1 || py + CELL < vy0 || py > vy1) continue;
      drawn += 1;

      const area = data.areaById.get(room.areaId);
      const isSaturn = data.saturnRoomIds.has(room.id);
      const isVisited = Boolean(visitedRooms[room.id]);
      const isSelectedArea = selectedAreaId ? room.areaId === selectedAreaId : false;
      const inSelectedRegion = isSelectedArea || adjacentConnections.has(room.id);
      const dimmed = Boolean(selectedAreaId) && !inSelectedRegion;
      let fill = area?.color ?? '#64748b';
      let alpha = 0.5;
      // Only true between-area connection rooms are grey — always,
      // including corridor tiles inside the selected area's region:
      // they join the perimeter/dimming treatment (exempt from dimming
      // via inSelectedRegion) but keep their grey fill rather than
      // taking the selected area's colour. Hall/loading rooms inside a
      // named area wear that area's colour like every other room.
      if (room.areaId === 'connection') {
        fill = '#8f9495';
        alpha = layers.connections ? 0.85 : 0.3;
      }
      // Keep Entrance rooms a single recognizable blue. Applying visited and
      // unvisited opacity to this large contiguous area makes it look like two
      // different area colors, which is confusing on the first-run map.
      const uniformEntranceFill = room.areaId === 'entrance';
      const inSelectedCorridor = room.areaId === 'connection' && inSelectedRegion;
      if (layers.completionOverlay && !uniformEntranceFill && !inSelectedCorridor) {
        alpha = isVisited ? Math.max(alpha, 0.86) : 0.13;
      }
      if (layers.saturnHighlights && isSaturn && !dimmed && !uniformEntranceFill) {
        alpha = Math.max(alpha, 0.8);
      }
      if (dimmed) {
        fill = '#394052';
        alpha = 0.18;
      }

      // Room fills are snapped to device pixels so neighbouring rooms share an
      // exact edge — otherwise sub-pixel seams read as a grid of faint lines.
      const fx = snapX(px);
      const fy = snapY(py);
      const fw = snapX(px + CELL) - fx;
      const fh = snapY(py + CELL) - fy;

      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.globalAlpha = 1;

      // Warp rooms wear the warp-station gradient as their cell background.
      if (room.roomType === 'warp' && !dimmed) {
        const warpImg = warpIconRef.current;
        if (warpImg && warpImg.complete && warpImg.naturalWidth > 0) {
          ctx.globalAlpha = Math.max(alpha, 0.8);
          ctx.drawImage(warpImg, fx, fy, fw, fh);
          ctx.globalAlpha = 1;
        } else {
          ctx.globalAlpha = Math.max(alpha, 0.8);
          ctx.fillStyle = '#8b5cf6';
          ctx.fillRect(fx, fy, fw, fh);
          ctx.globalAlpha = 1;
        }
      }

      if (hoverWashIds.has(room.id)) {
        // Hover wash also on dimmed (non-selected) areas so hovering other
        // areas while one is selected still reads clearly. Region-based:
        // an area's wash covers its corridor chain, and hovering a corridor
        // washes only that segment — not every connection room on the map.
        ctx.fillStyle = dimmed ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.045)';
        ctx.fillRect(fx, fy, fw, fh);
      }

      if (highlightedWashIds.has(room.id)) {
        // Pulsing gold wash so a located area reads even with the
        // completion overlay dimming unvisited rooms.
        const a = 0.2 + 0.1 * Math.sin(performance.now() / 280);
        ctx.fillStyle = `rgba(242, 207, 102, ${a.toFixed(3)})`;
        ctx.fillRect(fx, fy, fw, fh);
      }

      painted.push({ room, px, py, area, dimmed, isSelectedArea, isSaturn, isVisited });
    }

    // Pass 2: walls and doors above every fill.
    for (const entry of painted) {
      const { room, px, py, area, dimmed, isVisited } = entry;

      // Walls / doors.
      const wallColor = dimmed
        ? 'rgba(120,130,150,0.22)'
        : isVisited && layers.completionOverlay
        ? '#f8fafc'
        : '#cbd5e1';
      ctx.strokeStyle = wallColor;
      ctx.lineWidth = wallWidth;
      // Snap wall endpoints to the device-pixel grid (same as fills) so a
      // 1.4px line never straddles two pixels and smears into a faint
      // double line at fractional pan/zoom offsets.
      const sx0 = snapX(px);
      const sx1 = snapX(px + CELL);
      const sy0 = snapY(py);
      const sy1 = snapY(py + CELL);
      ctx.beginPath();
      if (room.walls.top === 'wall' || room.walls.top === 'breakable' || room.walls.top === 'secret') {
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx1, sy0);
      }
      if (room.walls.bottom === 'wall' || room.walls.bottom === 'breakable' || room.walls.bottom === 'secret') {
        ctx.moveTo(sx0, sy1);
        ctx.lineTo(sx1, sy1);
      }
      if (room.walls.left === 'wall' || room.walls.left === 'breakable' || room.walls.left === 'secret') {
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx0, sy1);
      }
      if (room.walls.right === 'wall' || room.walls.right === 'breakable' || room.walls.right === 'secret') {
        ctx.moveTo(sx1, sy0);
        ctx.lineTo(sx1, sy1);
      }
      ctx.stroke();

      // Doors: same-area passages use a lighter tint (toward white) of the
      // room colour; inter-area doors use the dark red of the in-game doors.
      if (!dimmed) {
        const byCoord = data.roomsByCoord[room.castle];
        const areaColor = area?.color ?? '#64748b';
        const edges = [
          { key: 'top', dx: 0, dy: -1 },
          { key: 'bottom', dx: 0, dy: 1 },
          { key: 'left', dx: -1, dy: 0 },
          { key: 'right', dx: 1, dy: 0 },
        ] as const;
        // Door bars use a fixed tile-fill size like the floating icons
        // (CELL * 0.75, proportional to the tile at every zoom), drawn as
        // two short dashes (like ╎╎) instead of a solid bar.
        const bar = CELL * 0.75;
        const thick = wallWidth;
        const dashPitch = bar * 0.25;
        const dashLen = bar * 0.3;
        for (const edge of edges) {
          if (room.walls[edge.key] !== 'door') continue;
          const neighbour = byCoord.get(`${room.x + edge.dx},${room.y + edge.dy}`);
          const sameArea = neighbour?.areaId === room.areaId;
          ctx.fillStyle = sameArea ? tintTowardWhite(areaColor, 0.38) : '#7f1d1d';
          const horizontal = edge.dy !== 0;
          const mx = horizontal ? px + CELL / 2 : px + (edge.dx < 0 ? 0 : CELL);
          const my = horizontal ? py + (edge.dy < 0 ? 0 : CELL) : py + CELL / 2;
          for (const off of [-dashPitch, dashPitch]) {
            const cxDash = horizontal ? mx + off : mx;
            const cyDash = horizontal ? my : my + off;
            // Snap dash edges to the device-pixel grid like walls/fills.
            const rx0 = cxDash - (horizontal ? dashLen / 2 : thick / 2);
            const rx1 = rx0 + (horizontal ? dashLen : thick);
            const ry0 = cyDash - (horizontal ? thick / 2 : dashLen / 2);
            const ry1 = ry0 + (horizontal ? thick : dashLen);
            const dsx0 = snapX(rx0);
            const dsy0 = snapY(ry0);
            ctx.fillRect(
              dsx0,
              dsy0,
              Math.max(snapX(rx1) - dsx0, 0),
              Math.max(snapY(ry1) - dsy0, 0)
            );
          }
        }
      }


    }
    // Pass 3: markers above every wall and door. Hammers sit on door
    // edges, so they must always paint over the door bars.
    for (const entry of painted) {
      const { room, px, py, dimmed } = entry;
      const isSelected = selectedRoomId === room.id;
      const isSearchHighlighted = highlightedRoomIds.has(room.id);
      if (dimmed || view.scale < 0.32) continue;

      const cx = px + CELL / 2;
      const cy = py + CELL / 2;

      // Save rooms show the golden polyhedron over the plain area colour.
      if (room.roomType === 'save') {
        const saveImg = saveIconRef.current;
        if (saveImg && saveImg.complete && saveImg.naturalWidth > 0) {
          drawSaveImage(ctx, cx, cy, CELL * 0.9, saveImg, view, dpr);
        } else {
          const fontPx = clamp(CELL * 0.55 * view.scale, 9, 22);
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${fontPx * markerScale}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('S', cx, cy + 0.5);
        }
      }

      // Connection hallways: one dark circle-chevron per doorway pair, rotated
      // toward the later area (see progressionByRoom for how it is derived).
      if (layers.connections && !dimmed) {
        const prog = progressionByRoom.get(room.id);
        if (prog) {
          strokeIcon(
            ctx,
            progressionIcon(),
            cx,
            cy,
            CELL * 0.9,
            '#292839',
            2,
            Math.atan2(prog.dy, prog.dx),
            0.7
          );
        }
      }

      if (layers.secrets && room.breakables?.length) {
        const size = CELL * 0.6;
        const midpoints: Record<string, { x: number; y: number }> = {
          top: { x: cx, y: py },
          bottom: { x: cx, y: py + CELL },
          left: { x: px, y: cy },
          right: { x: px + CELL, y: cy },
        };
        for (const edgeKey of room.breakables) {
          const mid = midpoints[edgeKey];
          if (mid) strokeIcon(ctx, breakableIcon(), mid.x, mid.y, size, 'rgba(255, 255, 255, 0.95)', 2, 0, 0.7);
        }
      }

      if (shopkeeperRoomIds.has(room.id)) {
        strokeIcon(
          ctx,
          shopkeeperIcon(),
          cx,
          cy,
          CELL * 0.9,
          '#f2cf66',
          2,
          0,
          0.7
        );
      }

      if (layers.enhancements) {
        const enhancement = room.pickups.find((p) => p.category === 'Enhancement');
        if (enhancement) {
          ctx.fillStyle = enhancement.name.toLowerCase().includes('life') ? '#ef4444' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(px + CELL - mpx(3.8), py + mpx(3.8), mpx(2.4), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (layers.relics && room.pickups.some((p) => p.category === 'Relic')) {
        ctx.fillStyle = '#facc15';
        const d = mpx(3);
        ctx.beginPath();
        ctx.moveTo(cx, py + d);
        ctx.lineTo(px + CELL - d, cy);
        ctx.lineTo(cx, py + CELL - d);
        ctx.lineTo(px + d, cy);
        ctx.closePath();
        ctx.fill();
      }

      if (
        layers.gearAndItems &&
        room.roomType !== 'save' &&
        room.roomType !== 'warp' &&
        room.pickups.some(
          (p) =>
            p.category === 'Weapon' ||
            p.category === 'Armor' ||
            p.category === 'Item' ||
            p.category === 'Subweapon'
        ) &&
        !room.pickups.some((p) => p.category === 'Relic')
      ) {
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(px + mpx(3.8), py + CELL - mpx(3.8), mpx(2.1), 0, Math.PI * 2);
        ctx.fill();
      }

      if (layers.enemiesAndBosses && room.bosses.length > 0) {
        ctx.fillStyle = '#dc2626';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = mpx(0.8);
        ctx.beginPath();
        ctx.arc(px + CELL - mpx(4), py + CELL - mpx(4), mpx(3.2), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (layers.enemiesAndBosses && room.specificEnemies.length > 0) {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(px + CELL - mpx(4), py + CELL - mpx(4), mpx(1.9), 0, Math.PI * 2);
        ctx.fill();
      }

      if (isSearchHighlighted) {
        // Strong gold ping on the located room — visible on any area colour.
        const now = performance.now();
        ctx.fillStyle = 'rgba(242, 207, 102, 0.30)';
        ctx.beginPath();
        ctx.arc(cx, cy, CELL * 0.42, 0, Math.PI * 2);
        ctx.fill();
        for (let ping = 0; ping < 2; ping += 1) {
          const t = ((now + ping * 700) % 1400) / 1400;
          const radius = CELL * (0.16 + 0.42 * t);
          ctx.strokeStyle = `rgba(242, 207, 102, ${0.9 * (1 - t)})`;
          ctx.lineWidth = mpx(2.2);
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.beginPath();
        ctx.arc(cx, cy, mpx(3.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f2cf66';
        ctx.beginPath();
        ctx.arc(cx, cy, mpx(2.4), 0, Math.PI * 2);
        ctx.fill();
      }

      if (isSelected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4 * markerScale;
        ctx.strokeRect(px - 1.5, py - 1.5, CELL + 3, CELL + 3);
      }
    }


    // Whole-area outlines (one continuous perimeter, never a per-cell grid).
    const outlineArea = (
      areaId: string,
      color: string,
      lineWidthPx: number,
      onlyRoomId?: string
    ) => {
      const onlyRoom = onlyRoomId ? data.roomById.get(onlyRoomId) : undefined;
      const baseRooms = onlyRoom
        ? [onlyRoom]
        : data.roomsByArea.get(areaId) ?? [];
      // Include adjacent connection corridors in the outlined region so
      // perimeters wrap the hallways leading into/out of the area instead
      // of cutting across their entrances. For a lone connection room,
      // flood its whole corridor segment.
      const regionRooms = [...baseRooms];
      {
        const seen = new Set(baseRooms.map((r) => r.id));
        const queue = [...baseRooms];
        while (queue.length > 0) {
          const room = queue.shift()!;
          const byCoord = data.roomsByCoord[room.castle];
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const n = byCoord.get(`${room.x + dx},${room.y + dy}`);
            if (!n || seen.has(n.id)) continue;
            const expand =
              n.areaId === 'connection' &&
              (onlyRoom ? room.areaId === 'connection' : true);
            if (!expand) continue;
            seen.add(n.id);
            regionRooms.push(n);
            queue.push(n);
          }
        }
      }
      const areaRooms = regionRooms;
      const inArea = new Set(areaRooms.map((room) => `${room.x},${room.y}`));
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidthPx * (1 / view.scale);
      ctx.beginPath();
      for (const room of areaRooms) {
        const { px, py } = roomOrigin(room, scope, stacked);
        const byCoord = data.roomsByCoord[room.castle];
        const top = byCoord.get(`${room.x},${room.y - 1}`);
        const bottom = byCoord.get(`${room.x},${room.y + 1}`);
        const left = byCoord.get(`${room.x - 1},${room.y}`);
        const right = byCoord.get(`${room.x + 1},${room.y}`);
        // Never draw the perimeter across a doorway: the segment would
        // paint over the door dashes (e.g. a corridor's far door, where
        // the region boundary coincides with the door edge). Leave a gap
        // so both burgundy door dashes at a connection stay visible.
        const isDoor = (mine: string, theirs: string | undefined) =>
          mine === 'door' || theirs === 'door';
        if ((!top || !inArea.has(`${top.x},${top.y}`)) && !isDoor(room.walls.top, top?.walls.bottom)) {
          ctx.moveTo(px, py);
          ctx.lineTo(px + CELL, py);
        }
        if ((!bottom || !inArea.has(`${bottom.x},${bottom.y}`)) && !isDoor(room.walls.bottom, bottom?.walls.top)) {
          ctx.moveTo(px, py + CELL);
          ctx.lineTo(px + CELL, py + CELL);
        }
        if ((!left || !inArea.has(`${left.x},${left.y}`)) && !isDoor(room.walls.left, left?.walls.right)) {
          ctx.moveTo(px, py);
          ctx.lineTo(px, py + CELL);
        }
        if ((!right || !inArea.has(`${right.x},${right.y}`)) && !isDoor(room.walls.right, right?.walls.left)) {
          ctx.moveTo(px + CELL, py);
          ctx.lineTo(px + CELL, py + CELL);
        }
      }
      ctx.stroke();
    };

    if (selectedAreaId) {
      outlineArea(selectedAreaId, 'rgba(255,255,255,0.92)', 1.4);
    }

    const hover = hoverRef.current;
    if (hover && hover.areaId !== selectedAreaId) {
      if (hover.areaId === 'connection') {
        outlineArea('connection', 'rgba(255,255,255,0.4)', 1.4, hover.roomId);
      } else {
        outlineArea(hover.areaId, 'rgba(255,255,255,0.34)', 1.4);
      }
    }

    // Located areas (enemy with no specific room) pulse their perimeter.
    for (const areaId of highlightedAreaIds) {
      const areaCastle = data.areaById.get(areaId)?.castle;
      if (scope !== 'both' && areaCastle && areaCastle !== scope) continue;
      const a = 0.45 + 0.35 * Math.sin(performance.now() / 280);
      outlineArea(areaId, `rgba(242, 207, 102, ${a.toFixed(3)})`, 1.4);
    }

    ctx.restore();

    // Axes stay on the app's top and left borders. Coordinate ticks and values
    // are transformed with the map, so they move as the user pans or zooms.
    // In standalone mode the top axis sits just below the Dynamic Island
    // (the sampler strip in index.html suppresses the status-bar blur).
    const rulerTop = standaloneTopPad();
    const rulerBottom = h;
    const rulerLeft = 0;
    const rulerRight = w;
    const tickSteps = [1, 2, 4, 8, 16, 32, 64];
    const tickStep = tickSteps.find((step) => CELL * view.scale * step >= 56) ?? 64;
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.82)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Half-pixel snap both axes so the 1px lines land crisp on a single
    // pixel row/column (identical picked colour) instead of blending.
    ctx.moveTo(rulerLeft + 0.5, rulerTop + 0.5);
    ctx.lineTo(rulerRight, rulerTop + 0.5);
    ctx.moveTo(rulerLeft + 0.5, rulerTop);
    ctx.lineTo(rulerLeft + 0.5, rulerBottom);
    ctx.stroke();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.9)';
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // One ruler per distinct plate origin, so a stacked layout gets its own
    // y labels attached to the inverted plate instead of reusing the top one.
    const rulerXOrigins = [...new Set(castles.map((castle) => castle.ox))];
    for (const ox of rulerXOrigins) {
      const visibleStart = Math.max(0, Math.ceil(((vx0 - ox) / CELL) / tickStep) * tickStep);
      for (let g = visibleStart; g <= CASTLE_CELLS; g += tickStep) {
        const sx = view.x + (ox + g * CELL) * view.scale;
        if (sx < rulerLeft + 2 || sx > rulerRight - 2) continue;
        ctx.beginPath();
        ctx.moveTo(sx, rulerTop);
        ctx.lineTo(sx, rulerTop + 6);
        ctx.stroke();
        const labelY = rulerTop + 15;
        const labelX = clamp(sx, 12, w - 12);
        roundRect(ctx, labelX - 12, labelY - 7, 24, 14, 4);
        ctx.fillStyle = 'rgba(7, 9, 15, 0.94)';
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(String(g), labelX, labelY);
      }
    }
    const rulerYOrigins = [...new Set(castles.map((castle) => castle.oy))];
    for (const oy of rulerYOrigins) {
      const visibleYStart = Math.max(
        0,
        Math.ceil(((vy0 - oy) / CELL) / tickStep) * tickStep
      );
      for (let g = visibleYStart; g <= CASTLE_CELLS; g += tickStep) {
        const sy = view.y + (oy + g * CELL) * view.scale;
        if (sy < rulerTop + 2 || sy > rulerBottom - 2) continue;
        ctx.beginPath();
        ctx.moveTo(rulerLeft, sy);
        ctx.lineTo(rulerLeft + 6, sy);
        ctx.stroke();
        if (sy < rulerTop + 19 && g === 0) continue;
        const labelX = 19;
        roundRect(ctx, labelX - 12, clamp(sy, rulerTop + 8, h - 8) - 7, 24, 14, 4);
        ctx.fillStyle = 'rgba(7, 9, 15, 0.94)';
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(String(g), labelX, clamp(sy, rulerTop + 8, h - 8));
      }
    }

    // Hover tooltip.
    if (hover && view.scale >= 0.2) {
      const area = data.areaById.get(hover.areaId);
      const roomCount = data.roomsByArea.get(hover.areaId)?.length ?? 0;
      const connLabel = 'Area connection';
      const label = area ? `${area.name}  ·  ${roomCount} rooms` : connLabel;
      ctx.font = '500 12px Inter, system-ui, sans-serif';
      const textWidth = ctx.measureText(label).width;
      const boxW = textWidth + 18;
      const boxH = 28;
      const boxX = clamp(hover.sx + 14, 8, Math.max(8, w - rightInset - boxW - 8));
      const boxY = clamp(hover.sy - 36, topInsetFor(w) + 6, h - bottomInset - boxH - 8);
      ctx.fillStyle = 'rgba(10, 13, 21, 0.94)';
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
      ctx.lineWidth = 1;
      roundRect(ctx, boxX, boxY, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#edf1f8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, boxX + 9, boxY + boxH / 2 + 0.5);
    }

    // Coordinate readout: the room under the pointer (mouse hover, or the
    // square a finger last rested on), falling back to the selected room.
    // It is never the view centre — that would not match where anyone touched.
    let focusRoom: RoomData | null = null;
    if (hover) {
      focusRoom = data.roomById.get(hover.roomId) ?? null;
    }
    if (!focusRoom && touchFocusRef.current) {
      focusRoom = data.roomById.get(touchFocusRef.current.roomId) ?? null;
    }
    if (!focusRoom && selectedRoomId) {
      focusRoom = data.roomById.get(selectedRoomId) ?? null;
    }
    if (focusRoom && view.scale >= 0.12) {
      const label = `(${focusRoom.x}, ${focusRoom.y})`;
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const textWidth = ctx.measureText(label).width;
      const boxW = textWidth + 20;
      const boxH = 20;
      const isNarrow = w < 768;
      const boxX = isNarrow
        ? Math.max(12, w - boxW - 20)
        : Math.max(12, w - rightInset - boxW - 10);
      const boxY = isNarrow
        ? clamp(h - bottomInset - boxH - 20, 8, h - boxH - 8)
        : 54;
      ctx.fillStyle = 'rgba(7, 9, 15, 0.97)';
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.72)';
      ctx.lineWidth = 1;
      roundRect(ctx, boxX, boxY, boxW, boxH, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, boxX + 10, boxY + boxH / 2 + 0.5);
    }

    const debug = debugRef.current;
    debug.frames += 1;
    debug.lastRenderMs = performance.now() - startedAt;
    debug.roomsDrawn = drawn;
    debug.scale = view.scale;
    debug.x = view.x;
    debug.y = view.y;
    debug.lastFrameAt = performance.now();

    // Animate search highlights while they are visible.
    if (highlightedRoomIds.size > 0 || highlightedAreaIds.size > 0) {
      scheduleRender();
    }
  }, [
    data,
    highlightedAreaIds,
    highlightedRoomIds,
    layers,
    scheduleRender,
    scope,
    selectedRoomId,
    visitedRooms,
    visibleRooms,
    bottomInset,
    rightInset,
    progressionByRoom,
    shopkeeperRoomIds,
  ]);

  drawRef.current = draw;

  // Prop changes (layer toggles, tracker ticks, selection, highlights) must
  // invalidate the canvas — there is no React DOM diff to trigger a repaint.
  useEffect(() => {
    scheduleRender();
  }, [
    highlightedAreaIds,
    highlightedRoomIds,
    layers,
    scheduleRender,
    selectedRoomId,
    visitedRooms,
  ]);

  return (
    <div ref={containerRef} className="map-canvas-wrap">
      <canvas
        ref={canvasRef}
        className={`map-canvas${markMode ? ' is-marking' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          if (hoverRef.current) {
            hoverRef.current = null;
            scheduleRender();
          }
        }}
        onContextMenu={(event) => event.preventDefault()}
        aria-label="Interactive Castle Map. Drag to pan, pinch or scroll to zoom, tap a room to inspect."
        role="application"
      />
    </div>
  );
}
