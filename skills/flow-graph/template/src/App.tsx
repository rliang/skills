import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  Panel,
  getBezierPath,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useOnViewportChange,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { createWorkerPool } from './elkPool';
import { EDGES, FLOWS, NODES, TITLE } from './data';
import { CHANGES, EDGE_KINDS, NODE_KINDS, type EdgeKind, type GEdge, type GNode } from './model';
import { PALETTES, STYLES, ThemeContext, useScheme, useTheme, type Palette, type StyleName } from './theme';
import {
  PARENTS,
  aggregateEdges,
  ancestors,
  byId,
  childrenOf,
  descendants,
  effectiveEdges,
  isHidden,
  isVisible,
  layout,
  representative,
  visualDepth,
  visualParent,
  setLayoutEngine,
  validate,
  visibleNodeIds,
  type AggEdge,
  type Direction,
  type XY,
} from './graph';

setLayoutEngine(createWorkerPool());

/** SVG path through ELK's orthogonal route, with rounded corners. */
function roundedPath(pts: XY[], radius = 10): string {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const r = Math.min(radius, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const towards = (p: XY, q: XY, len: number) => {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: p.x + ((q.x - p.x) / l) * len, y: p.y + ((q.y - p.y) / l) * len };
    };
    const p1 = towards(b, a, r);
    const p2 = towards(b, c, r);
    d += ` L ${p1.x} ${p1.y} Q ${b.x} ${b.y} ${p2.x} ${p2.y}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

/** Label goes on the midpoint of the route's longest segment. */
function labelPoint(pts: XY[]): [number, number] {
  let best = 1;
  let bestLen = -1;
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (len > bestLen) [best, bestLen] = [i, len];
  }
  return [(pts[best - 1].x + pts[best].x) / 2, (pts[best - 1].y + pts[best].y) / 2];
}

type RoutedEdgeType = Edge<{ raw: GEdge[]; points?: XY[]; color: string }, 'routed'>;

/** Unit vector pointing into the target node, for each side a handle can sit on. */
const INTO: Record<Position, XY> = {
  [Position.Left]: { x: 1, y: 0 },
  [Position.Right]: { x: -1, y: 0 },
  [Position.Top]: { x: 0, y: 1 },
  [Position.Bottom]: { x: 0, y: -1 },
};

/**
 * Filled triangle with its tip at `tip`, pointing along `dir`. Drawn as part of the edge rather than
 * as an SVG <marker>: a marker is referenced by url(#id), which breaks in viewers that embed the page
 * with a <base> URL (embedded browsers, note apps), leaving edges without arrowheads.
 */
function arrowPath(tip: XY, dir: XY, length = 10, width = 8): string {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const d = { x: dir.x / len, y: dir.y / len };
  const n = { x: -d.y, y: d.x };
  const base = { x: tip.x - d.x * length, y: tip.y - d.y * length };
  const l = { x: base.x + (n.x * width) / 2, y: base.y + (n.y * width) / 2 };
  const r = { x: base.x - (n.x * width) / 2, y: base.y - (n.y * width) / 2 };
  return `M ${tip.x} ${tip.y} L ${l.x} ${l.y} L ${r.x} ${r.y} Z`;
}

function RoutedEdge(props: EdgeProps<RoutedEdgeType>) {
  const { id, data, style, label } = props;
  let path: string;
  let lx: number;
  let ly: number;
  let arrow: string;
  const pts = data?.points;
  if (pts && pts.length >= 2) {
    path = roundedPath(pts);
    [lx, ly] = labelPoint(pts);
    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    arrow = arrowPath(tip, { x: tip.x - prev.x, y: tip.y - prev.y });
  } else {
    [path, lx, ly] = getBezierPath(props);
    arrow = arrowPath({ x: props.targetX, y: props.targetY }, INTO[props.targetPosition]);
  }
  return (
    <>
      <BaseEdge id={id} path={path} style={style} />
      <path className="edge-arrow" d={arrow} style={{ fill: data?.color, opacity: style?.opacity }} />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="edge-label"
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, ['--ec' as string]: data?.color }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const edgeTypes = { routed: RoutedEdge };

type CardData = { g: GNode; childCount: number; expanded: boolean };
type CardNode = Node<CardData, 'card' | 'group'>;

const Actions = createContext<{ toggle: (id: string) => void; ungroup: (id: string) => void; hide: (id: string) => void }>({
  toggle: () => {},
  ungroup: () => {},
  hide: () => {},
});

/** The hide button of a card or a group frame: takes the node out, reconnecting what goes through it. */
function HideButton({ id }: { id: string }) {
  const { hide } = useContext(Actions);
  return (
    <button
      className="exp hide"
      title="Hide: leave it out of the graph and connect what goes in to what comes out"
      onClick={(e) => {
        e.stopPropagation();
        hide(id);
      }}
    >
      hide
    </button>
  );
}

/**
 * Largest label font (flow px) that still fits the box: one line, or two when the box is narrow.
 * The CSS grows labels as you zoom out (12px on screen) but never past this.
 */
function fitFont(label: string, width: number, height: number, padX: number, maxPx: number): number {
  const per = 0.58 * label.length;
  const oneLine = Math.min(maxPx, (width - padX) / per, (height - 12) / 1.25);
  const twoLines = Math.min(maxPx, (2 * (width - padX)) / per, (height - 12) / 2.3);
  return Math.max(oneLine, twoLines);
}

const CardNodeView = memo(function CardNodeView({ id, data, width = 160, height = 62 }: NodeProps<CardNode>) {
  const { toggle } = useContext(Actions);
  const { palette } = useTheme();
  const k = NODE_KINDS[data.g.kind];
  return (
    <div
      className="card"
      data-change={data.g.change}
      style={{ ['--kc' as string]: palette.node[data.g.kind], ['--fit' as string]: `${fitFont(data.g.label, width, height, 24, 40)}px` }}
      title={data.g.desc}
    >
      {data.g.change && <span className="change-mark">{CHANGES[data.g.change].mark} {CHANGES[data.g.change].label}</span>}
      <Handle type="target" position={Position.Left} />
      <div className="card-top">
        <span className="kind">{k.label}</span>
        <span className="card-actions">
          <HideButton id={id} />
          {data.childCount > 0 && (
            <button
              className="exp"
              title="Expand (or double-click)"
              onClick={(e) => {
                e.stopPropagation();
                toggle(id);
              }}
            >
              + {data.childCount}
            </button>
          )}
        </span>
      </div>
      <div className="card-label">{data.g.label}</div>
      {data.g.sub && <div className="card-sub">{data.g.sub}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const GroupNodeView = memo(function GroupNodeView({ id, data, width = 300 }: NodeProps<CardNode>) {
  const { toggle, ungroup } = useContext(Actions);
  const { palette } = useTheme();
  const k = NODE_KINDS[data.g.kind];
  return (
    <div
      className="grp"
      data-change={data.g.change}
      style={{ ['--kc' as string]: palette.node[data.g.kind], ['--fit' as string]: `${Math.min(32, (width - 60) / (0.6 * data.g.label.length))}px` }}
    >
      <Handle type="target" position={Position.Left} />
      <div className="grp-head">
        <button
          className="exp"
          title="Collapse"
          onClick={(e) => {
            e.stopPropagation();
            toggle(id);
          }}
        >
          −
        </button>
        <span className="grp-label">{data.g.label}</span>
        <button
          className="exp ungroup"
          title="Ungroup: drop this frame and lay its parts out on their own"
          onClick={(e) => {
            e.stopPropagation();
            ungroup(id);
          }}
        >
          ungroup
        </button>
        <HideButton id={id} />
        {data.g.change && <span className="change-mark inline">{CHANGES[data.g.change].mark} {CHANGES[data.g.change].label}</span>}
        <span className="kind">{k.label}</span>
        {data.g.sub && <span className="grp-sub">{data.g.sub}</span>}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const nodeTypes = { card: CardNodeView, group: GroupNodeView };

type Selection = { type: 'node'; id: string } | { type: 'edge'; id: string } | null;
type Dir = 'both' | 'down' | 'up';

function edgeColor(raw: GEdge[], palette: Palette): string {
  const kinds = new Set(raw.map((r) => r.kind));
  return kinds.size === 1 ? palette.edge[raw[0].kind] : palette.mixed;
}

function edgeLabel(raw: GEdge[]): string {
  if (raw.length === 1) return raw[0].label;
  const kinds = [...new Set(raw.map((r) => EDGE_KINDS[r.kind].label))];
  return `${raw.length} flows · ${kinds.join(', ')}`;
}

/** Raw edges reached from `seeds` in `dir`, up to `depth` hops (0 = unbounded). */
function reach(seeds: Set<string>, dir: Dir, depth: number, live: GEdge[]): Set<GEdge> {
  const hit = new Set<GEdge>();
  const walk = (forward: boolean) => {
    let frontier = new Set(seeds);
    const seen = new Set(seeds);
    for (let d = 0; depth === 0 || d < depth; d++) {
      const next = new Set<string>();
      for (const e of live) {
        const [a, b] = forward ? [e.from, e.to] : [e.to, e.from];
        if (!frontier.has(a)) continue;
        hit.add(e);
        if (!seen.has(b)) {
          seen.add(b);
          next.add(b);
        }
      }
      if (!next.size) break;
      frontier = next;
    }
  };
  if (dir !== 'up') walk(true);
  if (dir !== 'down') walk(false);
  return hit;
}

function readHash(): URLSearchParams {
  return new URLSearchParams(location.hash.replace(/^#/, ''));
}
function listParam(p: URLSearchParams, key: string): string[] {
  return (p.get(key) ?? '').split(',').filter((x) => x && byId.has(x));
}
const initialHash = readHash();
/** Room around a fitted graph; more on top, where the menu button and title float over the canvas. */
const FIT_PADDING = { top: '64px', right: '32px', bottom: '32px', left: '32px' } as const;
const DEFAULT_FLAT = NODES.filter((n) => n.ungrouped && childrenOf.has(n.id)).map((n) => n.id);
const DEFAULT_HIDDEN = NODES.filter((n) => n.hidden).map((n) => n.id);
const sameSet = (a: Set<string>, b: string[]) => a.size === b.length && b.every((id) => a.has(id));
const HAS_CHANGES = NODES.some((n) => n.change) || EDGES.some((e) => e.change);

function Flow() {
  const rf = useReactFlow();
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const ids = listParam(initialHash, 'expand');
    return new Set(ids.flatMap((id) => [id, ...ancestors(id)]));
  });
  // ungrouped groups: the hash wins when it names them (even as `flat=`), else the data's defaults
  const [flat, setFlat] = useState<Set<string>>(() =>
    initialHash.has('flat') ? new Set(listParam(initialHash, 'flat')) : new Set(DEFAULT_FLAT),
  );
  const ungroup = useCallback((id: string) => {
    fitTarget.current = null;
    setFlat((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  // hidden nodes: left out, with the paths through them reconnected; same hash rule as `flat`
  const [hidden, setHidden] = useState<Set<string>>(() =>
    initialHash.has('hide') ? new Set(listParam(initialHash, 'hide')) : new Set(DEFAULT_HIDDEN),
  );
  const toggleHidden = useCallback((id: string) => {
    fitTarget.current = null;
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // a node that disappears can't stay selected
    setSelection((sel) => (sel?.type === 'node' && sel.id === id ? null : sel));
  }, []);
  const [kinds, setKinds] = useState<Set<EdgeKind>>(
    () => new Set((Object.keys(EDGE_KINDS) as EdgeKind[]).filter((k) => EDGE_KINDS[k].defaultOn)),
  );
  const [activeFlows, setActiveFlows] = useState<Set<string>>(
    () => new Set((initialHash.get('flows') ?? '').split(',').filter((f) => FLOWS.some((x) => x.id === f))),
  );
  const [selection, setSelection] = useState<Selection>(() => {
    const id = initialHash.get('select');
    return id && byId.has(id) ? { type: 'node', id } : null;
  });
  const [dir, setDir] = useState<Dir>(() => (['both', 'down', 'up'].includes(initialHash.get('dir') ?? '') ? (initialHash.get('dir') as Dir) : 'both'));
  const [depth, setDepth] = useState(() => Number(initialHash.get('hops') ?? 1) || 0);
  const [showLabels, setShowLabels] = useState(false);
  const [direction, setDirection] = useState<Direction | 'auto'>(() => {
    const d = initialHash.get('layout');
    return d === 'right' ? 'RIGHT' : d === 'down' ? 'DOWN' : 'auto';
  });
  const canvasRef = useRef<HTMLElement>(null);
  const [hideMode, setHideMode] = useState(() => initialHash.get('others') !== 'dim');
  const scheme = useScheme();
  const palette = PALETTES[scheme];
  const [style, setStyle] = useState<StyleName>(() => {
    const s = initialHash.get('style');
    return s && s in STYLES ? (s as StyleName) : 'bold';
  });

  // zoom-adaptive text: expose the zoom as --z, and switch to label-only cards when zoomed out
  const applyZoom = useCallback((zoom: number) => {
    const el = canvasRef.current;
    if (!el) return;
    el.style.setProperty('--z', String(zoom));
    el.dataset.compact = zoom < 0.75 ? '1' : '0';
  }, []);
  useOnViewportChange({ onChange: (vp) => applyZoom(vp.zoom), onEnd: (vp) => applyZoom(vp.zoom) });
  const [search, setSearch] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<CardNode>([]);
  const fitTarget = useRef<string[] | null>(null);
  const layoutRun = useRef(0);
  const [layoutVersion, setLayoutVersion] = useState(0);
  // the edges and routes of the layout currently on screen (agg changes before the new layout lands)
  const [view, setView] = useState<{ agg: AggEdge[]; routes: Map<string, XY[]> }>({ agg: [], routes: new Map() });
  const [busy, setBusy] = useState(false);
  // sidebar behind the hamburger button: remembered per browser, open by default on wide screens
  const [menuOpen, setMenuOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('flow-graph:menu');
      if (v !== null) return v === '1';
    } catch {}
    return window.innerWidth >= 1100;
  });
  const toggleMenu = () =>
    setMenuOpen((o) => {
      try {
        localStorage.setItem('flow-graph:menu', o ? '0' : '1');
      } catch {}
      return !o;
    });
  // Opening or closing the menu resizes the canvas: refit the graph, as the Controls' fit button does.
  // Two frames, so React Flow has measured the new canvas size first. Not on the first render, where
  // the layout effect does the initial fit.
  const menuMounted = useRef(false);
  useEffect(() => {
    if (!menuMounted.current) {
      menuMounted.current = true;
      return;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => void rf.fitView({ duration: 300, padding: FIT_PADDING }));
    });
    return () => cancelAnimationFrame(frame);
  }, [menuOpen, rf]);
  const [animating, setAnimating] = useState(false);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const errors = useMemo(validate, []);

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        for (const d of descendants(id)) next.delete(d);
        fitTarget.current = null;
      } else {
        next.add(id);
        fitTarget.current = null;
      }
      return next;
    });
  }, []);

  // the edges as drawn: hidden nodes routed around (see effectiveEdges); everything that reads edges uses these
  const liveEdges = useMemo(() => effectiveEdges(hidden, kinds), [hidden, kinds]);
  const pendingAgg = useMemo(() => aggregateEdges(expanded, kinds, flat, liveEdges), [expanded, kinds, flat, liveEdges]);
  const agg = view.agg;

  // mirror the view into the URL hash so it can be shared / reloaded
  useEffect(() => {
    const p = new URLSearchParams();
    if (expanded.size) p.set('expand', [...expanded].join(','));
    if (activeFlows.size) p.set('flows', [...activeFlows].join(','));
    if (selection?.type === 'node') p.set('select', selection.id);
    if (dir !== 'both') p.set('dir', dir);
    if (depth !== 1) p.set('hops', String(depth));
    if (direction !== 'auto') p.set('layout', direction.toLowerCase());
    if (!hideMode) p.set('others', 'dim');
    if (!sameSet(flat, DEFAULT_FLAT)) p.set('flat', [...flat].join(','));
    if (!sameSet(hidden, DEFAULT_HIDDEN)) p.set('hide', [...hidden].join(','));
    if (style !== 'bold') p.set('style', style);
    const h = p.toString().replace(/%2C/g, ',');
    history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search);
  }, [expanded, activeFlows, selection, dir, depth, direction, hideMode, style, flat, hidden]);

  // highlight computation
  const highlight = useMemo(() => {
    const criteria: Set<GEdge>[] = [];
    if (activeFlows.size) criteria.push(new Set(liveEdges.filter((e) => e.flows?.some((f) => activeFlows.has(f)))));
    let focusSeeds: Set<string> | null = null;
    if (selection?.type === 'node') {
      focusSeeds = new Set([selection.id, ...descendants(selection.id)]);
      criteria.push(reach(focusSeeds, dir, depth, liveEdges));
    }
    if (selection?.type === 'edge') {
      const a = pendingAgg.find((e) => e.id === selection.id);
      if (a) criteria.push(new Set(a.raw));
    }
    if (!criteria.length) return null;
    const rawHit = criteria.reduce((acc, s) => new Set([...acc].filter((e) => s.has(e))));
    const edgeIds = new Set<string>();
    const nodeIds = new Set<string>();
    for (const a of pendingAgg) {
      if (a.raw.some((r) => rawHit.has(r))) {
        edgeIds.add(a.id);
        nodeIds.add(a.source);
        nodeIds.add(a.target);
      }
    }
    if (focusSeeds)
      for (const s of focusSeeds) {
        const r = representative(s, expanded, flat);
        if (r) nodeIds.add(r);
      }
    for (const id of [...nodeIds]) for (const a of ancestors(id)) nodeIds.add(a);
    return { edgeIds, nodeIds, rawHit };
  }, [activeFlows, selection, dir, depth, liveEdges, pendingAgg, expanded, flat]);

  // in hide mode the layout only gets the highlighted subgraph, so it re-optimises for it
  const keep = useMemo(() => (hideMode && highlight ? highlight.nodeIds : undefined), [hideMode, highlight]);
  const layoutAgg = useMemo(
    () => (keep && highlight ? pendingAgg.filter((a) => highlight.edgeIds.has(a.id)) : pendingAgg),
    [keep, highlight, pendingAgg],
  );

  // layout whenever structure changes
  useEffect(() => {
    const run = ++layoutRun.current;
    setBusy(true);
    let applied = 0;
    const el = canvasRef.current;
    const aspect = el && el.clientHeight > 0 ? el.clientWidth / el.clientHeight : 1.5;
    layout(expanded, layoutAgg, (result) => {
      if (run !== layoutRun.current) return;
      if (!result.changed) {
        setBusy(false);
        return;
      }
      const placed = result.nodes;
      const firstOfRun = applied++ === 0;
      setBusy(!result.done);
      setLayoutError(null);
      setView({ agg: layoutAgg, routes: result.routes });
      if (run > 1 || !firstOfRun) {
        // nodes glide to their new place while edges fade out, then the new routes fade in
        setAnimating(true);
        setTimeout(() => setAnimating(false), 420);
      }
      const ns: CardNode[] = visibleNodeIds(expanded, flat, hidden).filter((id) => placed.has(id)).map((id) => {
        const g = byId.get(id)!;
        const p = placed.get(id)!;
        const isGroup = expanded.has(id) && p.group;
        return {
          id,
          type: isGroup ? 'group' : 'card',
          parentId: visualParent(id, flat),
          position: { x: p.x, y: p.y },
          width: p.width,
          height: p.height,
          style: { width: p.width, height: p.height },
          zIndex: isGroup ? visualDepth(id, flat) : 100 + visualDepth(id, flat),
          data: { g, childCount: childrenOf.get(id)?.length ?? 0, expanded: isGroup },
        };
      });
      setNodes(ns);
      setLayoutVersion((v) => v + 1);
      const target = fitTarget.current?.find((t) => placed.has(t));
      if (result.done) fitTarget.current = null;
      const duration = run === 1 ? 0 : 350;
      // bounds straight from the ELK result, so fitting doesn't wait on DOM measurement
      const abs = (id: string) => {
        let x = 0;
        let y = 0;
        for (let cur: string | undefined = id; cur; cur = visualParent(cur, flat)) {
          x += placed.get(cur)!.x;
          y += placed.get(cur)!.y;
        }
        return { x, y, width: placed.get(id)!.width, height: placed.get(id)!.height };
      };
      let bounds;
      if (target) bounds = abs(target);
      else {
        // top-level boxes plus every routed edge point (routes can loop outside the boxes)
        const pts = [...result.routes.values()].flat();
        const roots = [...placed.values()].filter((p) => !visualParent(p.id, flat));
        const x0 = Math.min(...roots.map((p) => p.x), ...pts.map((p) => p.x));
        const y0 = Math.min(...roots.map((p) => p.y), ...pts.map((p) => p.y));
        const x1 = Math.max(...roots.map((p) => p.x + p.width), ...pts.map((p) => p.x));
        const y1 = Math.max(...roots.map((p) => p.y + p.height), ...pts.map((p) => p.y));
        bounds = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      }
      // a refined layout of the same structure keeps the viewport the user already has
      // fit on the first layout of a run; a refined whole-graph layout refits too, a targeted one keeps the view
      if (firstOfRun || !target)
        requestAnimationFrame(() => {
          void rf.fitBounds(bounds, { duration, padding: target ? '12%' : FIT_PADDING }).then(() => applyZoom(rf.getZoom()));
        });
    }, { direction, aspect, keep, flat, hidden }).then(() => {
      if (run === layoutRun.current) setBusy(false);
    }, (err: unknown) => {
      if (run !== layoutRun.current) return;
      setBusy(false);
      setLayoutError(String(err));
    });
  }, [layoutAgg, keep, expanded, flat, hidden, direction, rf, setNodes, applyZoom]);


  // apply dimming to nodes without touching positions
  useEffect(() => {
    setNodes((ns) => {
      let changed = false;
      const next = ns.map((n) => {
        const cls = [
          highlight && !highlight.nodeIds.has(n.id) ? 'dim' : '',
          selection?.type === 'node' && selection.id === n.id ? 'focus' : '',
        ]
          .filter(Boolean)
          .join(' ');
        if (n.className === cls) return n;
        changed = true;
        return { ...n, className: cls };
      });
      return changed ? next : ns;
    });
  }, [highlight, selection, layoutVersion, setNodes]);

  const edges: RoutedEdgeType[] = useMemo(
    () =>
      agg.map((a) => {
        const on = !highlight || highlight.edgeIds.has(a.id);
        const changes = new Set(a.raw.map((r) => r.change));
        const change = changes.size === 1 ? a.raw[0].change : [...changes].some(Boolean) ? 'changed' : undefined;
        const color = edgeColor(a.raw, palette);
        const selected = selection?.type === 'edge' && selection.id === a.id;
        return {
          id: a.id,
          source: a.source,
          target: a.target,
          type: 'routed' as const,
          zIndex: 1000,
          animated: !!highlight && on,
          label: on && (showLabels || !!highlight) ? edgeLabel(a.raw) : undefined,
          style: {
            stroke: color,
            strokeWidth: (selected ? 2.5 : 1.3) + Math.min(3, Math.log2(a.raw.length)) + (change === 'added' ? 1 : 0),
            // removed: long dashes; changed: short dashes; added: thicker
            strokeDasharray: change === 'removed' ? '7 5' : change === 'changed' ? '3 3' : undefined,
            opacity: on ? (change === 'removed' ? 0.75 : 1) : 0.07,
          },
          data: { raw: a.raw, points: view.routes.get(a.id), color },
        };
      }),
    [agg, view, highlight, showLabels, selection, palette],
  );

  const expandAll = () => {
    fitTarget.current = null;
    setExpanded(new Set(PARENTS));
  };
  const collapseAll = () => {
    fitTarget.current = null;
    setExpanded(new Set());
  };

  const revealAndFocus = (id: string) => {
    const anc = ancestors(id);
    // asking for a hidden node shows it again
    if (isHidden(id, hidden))
      setHidden((prev) => new Set([...prev].filter((h) => h !== id && !anc.includes(h))));
    setExpanded((prev) => {
      const next = new Set(prev);
      anc.forEach((a) => next.add(a));
      return next;
    });
    fitTarget.current = [id];
    setSelection({ type: 'node', id });
    // if nothing changed structurally, layout won't rerun: fit directly
    if (anc.every((a) => expanded.has(a)))
      rf.fitView({ nodes: [{ id }], duration: 400, padding: 0.4, maxZoom: 1.2 });
  };

  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return [...byId.values()]
      .filter((n) => n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q) || n.path?.toLowerCase().includes(q))
      .slice(0, 12);
  }, [search]);

  return (
    <ThemeContext.Provider value={{ scheme, palette }}>
    <Actions.Provider value={{ toggle, ungroup, hide: toggleHidden }}>
      <div
        className="layout"
        data-style={style}
        data-scheme={scheme}
        data-menu={menuOpen ? 'open' : 'closed'}
        // for checks and tests: 'busy' while laying out, 'done', or 'error'
        data-layout={layoutError ? 'error' : busy ? 'busy' : 'done'}
      >
        <div className="menu-bar">
          <button
            className="menu-btn"
            aria-label={menuOpen ? 'Hide menu' : 'Show menu'}
            aria-expanded={menuOpen}
            title={menuOpen ? 'Hide menu' : 'Show menu'}
            onClick={toggleMenu}
          >
            {menuOpen ? '×' : '☰'}
          </button>
          {!menuOpen && <span className="menu-title">{TITLE}</span>}
        </div>
        <aside className="sidebar">
          <h1>{TITLE}</h1>
          <p className="hint">
            Click a node to highlight its neighbourhood · double-click or <b>+N</b> to expand · <b>−</b> to collapse ·
            click an edge to see what it carries · click the background to clear.
          </p>
          {errors.length > 0 && (
            <div className="errors">
              {errors.map((e) => (
                <div key={e}>{e}</div>
              ))}
            </div>
          )}

          <section>
            <div className="row">
              <button onClick={expandAll}>Expand all</button>
              <button onClick={collapseAll}>Collapse all</button>
              <label className="chk">
                <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> all labels
              </label>
            </div>
            <input
              className="search"
              placeholder="Find a component…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {searchHits.length > 0 && (
              <ul className="hits">
                {searchHits.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => {
                        revealAndFocus(n.id);
                        setSearch('');
                      }}
                    >
                      <span className="dot" style={{ background: palette.node[n.kind] }} />
                      {n.label}
                      <span className="muted"> {n.parent ? `in ${byId.get(n.parent)!.label}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <label className="others">
              Elements outside the highlight
              <select value={hideMode ? 'hide' : 'dim'} onChange={(e) => setHideMode(e.target.value === 'hide')}>
                <option value="dim">Dim</option>
                <option value="hide">Hide (re-layout the rest)</option>
              </select>
            </label>
            <label className="others">
              Style (follows the system light/dark setting)
              <select value={style} onChange={(e) => setStyle(e.target.value as StyleName)}>
                {(Object.keys(STYLES) as StyleName[]).map((k) => (
                  <option key={k} value={k}>
                    {STYLES[k]}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section>
            <h2>
              Highlight flows
              {activeFlows.size > 0 && (
                <button className="link" onClick={() => setActiveFlows(new Set())}>
                  clear
                </button>
              )}
            </h2>
            {FLOWS.map((f) => {
              const on = activeFlows.has(f.id);
              return (
                <button
                  key={f.id}
                  className={`flow ${on ? 'on' : ''}`}
                  style={{ ['--fc' as string]: f.color }}
                  title={f.desc}
                  onClick={() =>
                    setActiveFlows((prev) => {
                      const next = new Set(prev);
                      if (next.has(f.id)) next.delete(f.id);
                      else next.add(f.id);
                      return next;
                    })
                  }
                >
                  <span className="dot" style={{ background: f.color }} />
                  <span>
                    <b>{f.label}</b>
                    <span className="flow-desc">{f.desc}</span>
                  </span>
                </button>
              );
            })}
          </section>

          <section>
            <h2>Neighbourhood of the selected node</h2>
            <div className="row">
              {(['both', 'down', 'up'] as Dir[]).map((d) => (
                <button key={d} className={dir === d ? 'on' : ''} onClick={() => setDir(d)}>
                  {d === 'both' ? '⇄ both' : d === 'down' ? '→ downstream' : '← upstream'}
                </button>
              ))}
            </div>
            <div className="row">
              hops
              {[1, 2, 3, 0].map((n) => (
                <button key={n} className={depth === n ? 'on' : ''} onClick={() => setDepth(n)}>
                  {n === 0 ? '∞' : n}
                </button>
              ))}
            </div>
          </section>

          {hidden.size > 0 && (
            <section>
              <h2>
                Hidden
                <button className="link" onClick={() => setHidden(new Set())}>
                  show all
                </button>
              </h2>
              {[...hidden].map((id) => (
                <div key={id} className="row ungrouped-row">
                  <span className="dot" style={{ background: palette.node[byId.get(id)!.kind] }} />
                  <span className="grow">{byId.get(id)!.label}</span>
                  <button onClick={() => toggleHidden(id)}>show</button>
                </div>
              ))}
            </section>
          )}

          {flat.size > 0 && (
            <section>
              <h2>
                Ungrouped
                <button className="link" onClick={() => [...flat].forEach(ungroup)}>
                  regroup all
                </button>
              </h2>
              {[...flat].map((id) => (
                <div key={id} className="row ungrouped-row">
                  <span className="dot" style={{ background: palette.node[byId.get(id)!.kind] }} />
                  <span className="grow">{byId.get(id)!.label}</span>
                  <button onClick={() => ungroup(id)}>regroup</button>
                </div>
              ))}
            </section>
          )}

          <section>
            <h2>Layout direction</h2>
            <div className="row">
              {(['auto', 'RIGHT', 'DOWN'] as const).map((d) => (
                <button key={d} className={direction === d ? 'on' : ''} onClick={() => setDirection(d)}>
                  {d === 'auto' ? 'auto (fit screen)' : d === 'RIGHT' ? '→ left to right' : '↓ top down'}
                </button>
              ))}
            </div>
          </section>

          {HAS_CHANGES && (
            <section>
              <h2>Change</h2>
              <div className="change-legend">
                <span><span className="change-mark inline" data-c="added">+ added</span> thick edge</span>
                <span><span className="change-mark inline" data-c="changed">~ changed</span> short dashes</span>
                <span><span className="change-mark inline" data-c="removed">− removed</span> long dashes</span>
              </div>
            </section>
          )}

          <section>
            <h2>Edge kinds</h2>
            {(Object.keys(EDGE_KINDS) as EdgeKind[]).map((k) => (
              <label key={k} className="chk kindrow">
                <input
                  type="checkbox"
                  checked={kinds.has(k)}
                  onChange={() =>
                    setKinds((prev) => {
                      const next = new Set(prev);
                      if (next.has(k)) next.delete(k);
                      else next.add(k);
                      return next;
                    })
                  }
                />
                <span className="swatch" style={{ background: palette.edge[k] }} />
                {EDGE_KINDS[k].label}
              </label>
            ))}
          </section>
        </aside>

        <main ref={canvasRef} className={`canvas ${animating ? 'relayout' : ''}`}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={false}
            onNodesChange={onNodesChange}
            onNodeClick={(_, n) => setSelection({ type: 'node', id: n.id })}
            onNodeDoubleClick={(_, n) => {
              if (childrenOf.has(n.id)) toggle(n.id);
            }}
            onEdgeClick={(_, e) => setSelection({ type: 'edge', id: e.id })}
            onPaneClick={() => setSelection(null)}
            nodesConnectable={false}
            zoomOnDoubleClick={false}
            minZoom={0.05}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
            forceColorMode={scheme}
          >
            {style === 'xyflow' || style === 'bold' ? (
              // xy-theme's own dots colours and background (light-dark() tokens)
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            ) : (
              <Background
                variant={style === 'blueprint' ? BackgroundVariant.Lines : BackgroundVariant.Dots}
                gap={style === 'blueprint' ? 32 : 22}
                size={style === 'blueprint' ? 1 : 1.4}
                color={scheme === 'dark' ? (style === 'blueprint' ? '#262626' : '#393939') : style === 'blueprint' ? '#e8e8e8' : '#d0d0d0'}
              />
            )}
            {(busy || layoutError) && (
              <Panel position="top-right" className="layout-status">
                {layoutError ? <span className="err">layout failed: {layoutError}</span> : <span className="spinner" title="laying out" />}
              </Panel>
            )}
            <Controls showInteractive={false} />
          </ReactFlow>
        </main>

        <Details
          selection={selection}
          agg={agg}
          expanded={expanded}
          flat={flat}
          onReveal={revealAndFocus}
          onToggle={toggle}
          onUngroup={ungroup}
          onHide={toggleHidden}
          edges={liveEdges}
          onFlow={(id) => setActiveFlows(new Set([id]))}
          onClose={() => setSelection(null)}
        />
      </div>
    </Actions.Provider>
    </ThemeContext.Provider>
  );
}

function EdgeLine({ e, onReveal }: { e: GEdge; onReveal: (id: string) => void }) {
  const { palette } = useTheme();
  const k = { ...EDGE_KINDS[e.kind], color: palette.edge[e.kind] };
  return (
    <li className="eline">
      <span className="swatch" style={{ background: k.color }} title={k.label} />
      <button className="link" onClick={() => onReveal(e.from)}>
        {byId.get(e.from)!.label}
      </button>
      {' → '}
      <button className="link" onClick={() => onReveal(e.to)}>
        {byId.get(e.to)!.label}
      </button>
      <div className="muted">{e.label}</div>
      {e.via && (
        <ol className="via">
          {e.via.map((hop, i) => (
            <li key={i}>
              {byId.get(hop.from)!.label} → {byId.get(hop.to)!.label}: {hop.label}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

function Details({
  selection,
  agg,
  expanded,
  onReveal,
  onToggle,
  onUngroup,
  onHide,
  edges,
  flat,
  onFlow,
  onClose,
}: {
  selection: Selection;
  agg: AggEdge[];
  expanded: Set<string>;
  onReveal: (id: string) => void;
  onToggle: (id: string) => void;
  onUngroup: (id: string) => void;
  onHide: (id: string) => void;
  edges: GEdge[];
  flat: Set<string>;
  onFlow: (id: string) => void;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  if (!selection) return null;
  if (selection.type === 'edge') {
    const a = agg.find((e) => e.id === selection.id);
    if (!a) return null;
    return (
      <aside className="details">
        <button className="close" onClick={onClose}>
          ×
        </button>
        <h2>
          {byId.get(a.source)!.label} → {byId.get(a.target)!.label}
        </h2>
        <p className="muted">{a.raw.length} underlying flow(s)</p>
        <ul className="elist">
          {a.raw.map((e, i) => (
            <EdgeLine key={i} e={e} onReveal={onReveal} />
          ))}
        </ul>
      </aside>
    );
  }
  const g = byId.get(selection.id);
  if (!g) return null;
  const scope = new Set([g.id, ...descendants(g.id)]);
  const outgoing = edges.filter((e) => scope.has(e.from) && !scope.has(e.to));
  const incoming = edges.filter((e) => scope.has(e.to) && !scope.has(e.from));
  const internal = edges.filter((e) => scope.has(e.from) && scope.has(e.to));
  const flows = FLOWS.filter((f) => edges.some((e) => (scope.has(e.from) || scope.has(e.to)) && e.flows?.includes(f.id)));
  const kids = childrenOf.get(g.id) ?? [];
  return (
    <aside className="details">
      <button className="close" onClick={onClose}>
        ×
      </button>
      <div className="kind" style={{ ['--kc' as string]: palette.node[g.kind] }}>
        {NODE_KINDS[g.kind].label}
      </div>
      <h2>{g.label}</h2>
      <button className="link hide-node" onClick={() => onHide(g.id)} title="Leave it out of the graph and connect what goes in to what comes out">
        hide from graph
      </button>
      {g.sub && <div className="muted">{g.sub}</div>}
      {g.path && <code className="path">{g.path}</code>}
      {g.desc && <p>{g.desc}</p>}
      {g.parent && (
        <p className="muted">
          part of{' '}
          <button className="link" onClick={() => onReveal(g.parent!)}>
            {byId.get(g.parent)!.label}
          </button>
        </p>
      )}
      {kids.length > 0 && (
        <>
          <h3>
            {kids.length} subcomponents{' '}
            {!flat.has(g.id) && (
              <button className="link" onClick={() => onToggle(g.id)}>
                {expanded.has(g.id) ? 'collapse' : 'expand'}
              </button>
            )}{' '}
            <button className="link" onClick={() => onUngroup(g.id)}>
              {flat.has(g.id) ? 'regroup' : 'ungroup'}
            </button>
          </h3>
          <ul className="kids">
            {kids.map((c) => (
              <li key={c}>
                <button className="link" onClick={() => onReveal(c)}>
                  {byId.get(c)!.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {flows.length > 0 && (
        <>
          <h3>Part of flows</h3>
          <div className="chips">
            {flows.map((f) => (
              <button key={f.id} className="chip" style={{ borderColor: f.color }} onClick={() => onFlow(f.id)}>
                <span className="dot" style={{ background: f.color }} />
                {f.label}
              </button>
            ))}
          </div>
        </>
      )}
      {incoming.length > 0 && (
        <>
          <h3>Inbound ({incoming.length})</h3>
          <ul className="elist">
            {incoming.map((e, i) => (
              <EdgeLine key={i} e={e} onReveal={onReveal} />
            ))}
          </ul>
        </>
      )}
      {outgoing.length > 0 && (
        <>
          <h3>Outbound ({outgoing.length})</h3>
          <ul className="elist">
            {outgoing.map((e, i) => (
              <EdgeLine key={i} e={e} onReveal={onReveal} />
            ))}
          </ul>
        </>
      )}
      {internal.length > 0 && (
        <>
          <h3>Internal ({internal.length})</h3>
          <ul className="elist">
            {internal.map((e, i) => (
              <EdgeLine key={i} e={e} onReveal={onReveal} />
            ))}
          </ul>
        </>
      )}
      {flat.has(g.id) ? (
        <p className="muted">(ungrouped: its parts are laid out on their own)</p>
      ) : (
        !isVisible(g.id, expanded, flat) && <p className="muted">(hidden inside a collapsed parent)</p>
      )}
    </aside>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
