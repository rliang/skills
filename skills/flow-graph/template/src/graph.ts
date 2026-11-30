import type { ElkNode } from 'elkjs/lib/elk-api';
import { NODES, EDGES } from './data';
import type { EdgeKind, GEdge, GNode } from './model';

export const byId = new Map<string, GNode>(NODES.map((n) => [n.id, n]));
export const childrenOf = new Map<string, string[]>();
for (const n of NODES) {
  if (!n.parent) continue;
  const list = childrenOf.get(n.parent) ?? [];
  list.push(n.id);
  childrenOf.set(n.parent, list);
}
export const ROOTS = NODES.filter((n) => !n.parent).map((n) => n.id);
export const PARENTS = NODES.filter((n) => childrenOf.has(n.id)).map((n) => n.id);

export function validate(): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const n of NODES) {
    if (seen.has(n.id)) errors.push(`duplicate node ${n.id}`);
    seen.add(n.id);
    if (n.parent && !byId.has(n.parent)) errors.push(`node ${n.id}: unknown parent ${n.parent}`);
  }
  for (const e of EDGES) {
    if (!byId.has(e.from)) errors.push(`edge ${e.from}->${e.to}: unknown source`);
    if (!byId.has(e.to)) errors.push(`edge ${e.from}->${e.to}: unknown target`);
  }
  return errors;
}

/** nearest first */
export function ancestors(id: string): string[] {
  const out: string[] = [];
  let p = byId.get(id)?.parent;
  while (p) {
    out.push(p);
    p = byId.get(p)?.parent;
  }
  return out;
}

export function descendants(id: string): string[] {
  const out: string[] = [];
  const stack = [...(childrenOf.get(id) ?? [])];
  while (stack.length) {
    const c = stack.pop()!;
    out.push(c);
    stack.push(...(childrenOf.get(c) ?? []));
  }
  return out;
}

/**
 * A group is in one of three states: collapsed (one box), expanded (a frame around its children),
 * or ungrouped (`flat`: no box at all, its children laid out at its own parent's level). Ungrouped
 * wins over expanded. Both expanded and ungrouped groups show their children.
 */
const NONE: ReadonlySet<string> = new Set();
const isOpen = (id: string, expanded: Set<string>, flat: ReadonlySet<string>) => expanded.has(id) || flat.has(id);

export function isVisible(id: string, expanded: Set<string>, flat: ReadonlySet<string> = NONE): boolean {
  return !flat.has(id) && ancestors(id).every((a) => isOpen(a, expanded, flat));
}

/**
 * The visible node that stands for `id`: its outermost collapsed ancestor, or itself. `null` when
 * that is an ungrouped group, which has no box to attach an edge to.
 */
export function representative(id: string, expanded: Set<string>, flat: ReadonlySet<string> = NONE): string | null {
  const chain = ancestors(id).reverse();
  for (const a of chain) if (!isOpen(a, expanded, flat)) return a;
  return flat.has(id) ? null : id;
}

/** Whether `id` is left out of the graph: hidden itself, or inside a hidden group. */
export const isHidden = (id: string, hidden: ReadonlySet<string>) => hidden.has(id) || ancestors(id).some((a) => hidden.has(a));

/** One shortcut edge standing for `path`, a run of edges whose inner nodes are hidden. */
function bypass(path: GEdge[]): GEdge {
  const first = path[0];
  const last = path[path.length - 1];
  const changes = new Set(path.map((p) => p.change));
  return {
    from: first.from,
    to: last.to,
    // drawn in the colour of the transport it leaves on; the details panel lists every hop
    kind: first.kind,
    label: `via ${path
      .slice(0, -1)
      .map((p) => byId.get(p.to)!.label)
      .join(' → ')}`,
    // a shortcut belongs to a flow only if every hop along it does
    flows: path.slice(1).reduce((acc, p) => acc.filter((f) => p.flows?.includes(f)), first.flows ?? []),
    change: changes.size === 1 ? first.change : [...changes].some(Boolean) ? 'changed' : undefined,
    via: path,
  };
}

/**
 * The edges to draw with `hidden` nodes left out (a hidden group takes its contents with it). An
 * edge into a hidden node is followed along real edges through hidden nodes until it reaches a
 * visible one, and becomes a shortcut from its source to there (see `bypass`); a path that comes
 * back to where it started is dropped. With nothing hidden this is just the edges of `kinds`.
 */
export function effectiveEdges(hidden: ReadonlySet<string>, kinds: Set<EdgeKind>): GEdge[] {
  const live = EDGES.filter((e) => kinds.has(e.kind));
  if (!hidden.size) return live;
  const gone = (id: string) => isHidden(id, hidden);
  const from = new Map<string, GEdge[]>();
  for (const e of live) if (gone(e.from)) from.set(e.from, [...(from.get(e.from) ?? []), e]);
  const out: GEdge[] = [];
  for (const e of live) {
    if (gone(e.from)) continue;
    if (!gone(e.to)) {
      out.push(e);
      continue;
    }
    const seen = new Set([e.to]);
    const queue: GEdge[][] = [[e]];
    while (queue.length) {
      const path = queue.shift()!;
      for (const next of from.get(path[path.length - 1].to) ?? []) {
        const p = [...path, next];
        if (!gone(next.to)) {
          if (next.to !== e.from) out.push(bypass(p));
        } else if (!seen.has(next.to)) {
          seen.add(next.to);
          queue.push(p);
        }
      }
    }
  }
  return out;
}

/** The node whose box contains `id` on screen: its nearest ancestor that isn't ungrouped. */
export function visualParent(id: string, flat: ReadonlySet<string> = NONE): string | undefined {
  return ancestors(id).find((a) => !flat.has(a));
}

/** How many boxes contain `id` on screen. */
export const visualDepth = (id: string, flat: ReadonlySet<string> = NONE) => ancestors(id).filter((a) => !flat.has(a)).length;

export interface AggEdge {
  id: string;
  source: string;
  target: string;
  raw: GEdge[];
}

export function aggregateEdges(
  expanded: Set<string>,
  kinds: Set<EdgeKind>,
  flat: ReadonlySet<string> = NONE,
  edges: GEdge[] = EDGES,
): AggEdge[] {
  const map = new Map<string, AggEdge>();
  for (const e of edges) {
    if (!kinds.has(e.kind)) continue;
    const s = representative(e.from, expanded, flat);
    const t = representative(e.to, expanded, flat);
    // an edge drawn to an ungrouped group itself has nowhere to go
    if (s === null || t === null || s === t) continue;
    const key = `${s}>${t}`;
    let agg = map.get(key);
    if (!agg) {
      agg = { id: key, source: s, target: t, raw: [] };
      map.set(key, agg);
    }
    agg.raw.push(e);
  }
  return [...map.values()];
}

export function visibleNodeIds(
  expanded: Set<string>,
  flat: ReadonlySet<string> = NONE,
  hidden: ReadonlySet<string> = NONE,
): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    if (hidden.has(id)) return;
    if (!flat.has(id)) out.push(id);
    if (isOpen(id, expanded, flat)) for (const c of childrenOf.get(id) ?? []) walk(c);
  };
  ROOTS.forEach(walk);
  return out; // parents always precede children
}

export const LEAF_H = 62;
export function leafWidth(n: GNode): number {
  const longest = Math.max(n.label.length * 7.6, (n.sub?.length ?? 0) * 6.2);
  return Math.round(Math.min(300, Math.max(150, longest + 44)));
}

export interface Placed {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  group: boolean;
}

export interface XY {
  x: number;
  y: number;
}

export interface LayoutResult {
  nodes: Map<string, Placed>;
  /** orthogonal routes in absolute (root) coordinates */
  routes: Map<string, XY[]>;
  crossings: number;
  length: number;
  width: number;
  height: number;
  direction: Direction;
  variant: string;
}

export type Direction = 'RIGHT' | 'DOWN';

/** Layout variants tried on every (re)layout; the one with fewest edge crossings wins. */
export interface Variant {
  cycles: 'GREEDY' | 'DEPTH_FIRST';
  placement: 'NETWORK_SIMPLEX' | 'BRANDES_KOEPF';
  seed: number;
  direction?: Direction;
}

export function variants(): Variant[] {
  const out: Variant[] = [];
  // Benchmarked on this graph: depth-first cycle breaking gives far fewer crossings than greedy, the
  // random seed still moves the count by ±20 %, and node placement doesn't change crossings at all.
  for (const seed of [1, 2, 3, 5, 7, 11, 23, 42]) out.push({ cycles: 'DEPTH_FIRST', placement: 'BRANDES_KOEPF', seed });
  for (const seed of [1, 7]) out.push({ cycles: 'GREEDY', placement: 'BRANDES_KOEPF', seed });
  return out;
}

export interface LayoutEngine {
  layout(graph: ElkNode): Promise<ElkNode>;
}

let current: LayoutEngine | null = null;
const engine = (): LayoutEngine => {
  if (!current) throw new Error('setLayoutEngine() was not called');
  return current;
};
/** The browser passes a web-worker pool; the node check script passes the in-thread bundled ELK. */
export function setLayoutEngine(e: LayoutEngine) {
  current = e;
}

function buildGraph(
  expanded: Set<string>,
  edges: AggEdge[],
  v: Variant,
  thoroughness = 10,
  keep?: Set<string>,
  flat: ReadonlySet<string> = NONE,
  hidden: ReadonlySet<string> = NONE,
): ElkNode {
  const kept = (id: string) => (!keep || keep.has(id)) && !hidden.has(id);
  // an ungrouped group contributes its children to its parent's level instead of a node
  const build = (id: string): ElkNode[] => {
    const n = byId.get(id)!;
    const kids = (childrenOf.get(id) ?? []).filter(kept);
    if (flat.has(id)) return kids.flatMap(build);
    const children = expanded.has(id) ? kids.flatMap(build) : [];
    if (children.length) {
      return [{ id, layoutOptions: { 'elk.padding': '[top=50,left=24,bottom=24,right=24]' }, children }];
    }
    return [{ id, width: leafWidth(n), height: LEAF_H }];
  };
  return {
    id: '__root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': v.direction ?? 'RIGHT',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.json.edgeCoords': 'ROOT',
      'elk.json.shapeCoords': 'PARENT',
      'elk.randomSeed': String(v.seed),
      'elk.layered.thoroughness': String(thoroughness),
      'elk.layered.cycleBreaking.strategy': v.cycles,
      'elk.layered.crossingMinimization.greedySwitchHierarchical.type': 'TWO_SIDED',
      'elk.layered.nodePlacement.strategy': v.placement,
      'elk.layered.nodePlacement.favorStraightEdges': 'true',
      'elk.layered.spacing.nodeNodeBetweenLayers': '70',
      'elk.layered.spacing.edgeNodeBetweenLayers': '24',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
      'elk.spacing.edgeEdge': '10',
      'elk.spacing.edgeNode': '16',
      'elk.spacing.nodeNode': '26',
      'elk.spacing.componentComponent': '60',
    },
    children: ROOTS.filter(kept).flatMap(build),
    edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };
}

type Seg = [XY, XY, string];

/** Proper crossings between segments of different edges (shared endpoints and overlaps don't count). */
function countCrossings(routes: Map<string, XY[]>): number {
  const segs: Seg[] = [];
  for (const [id, pts] of routes) for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i], id]);
  const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  let n = 0;
  for (let i = 0; i < segs.length; i++) {
    const [p1, p2, e1] = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const [q1, q2, e2] = segs[j];
      if (e1 === e2) continue;
      const d1 = cross(q1, q2, p1);
      const d2 = cross(q1, q2, p2);
      const d3 = cross(p1, p2, q1);
      const d4 = cross(p1, p2, q2);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) n++;
    }
  }
  return n;
}

export async function layoutVariant(
  expanded: Set<string>,
  edges: AggEdge[],
  v: Variant,
  thoroughness = 10,
  keep?: Set<string>,
  flat: ReadonlySet<string> = NONE,
  hidden: ReadonlySet<string> = NONE,
): Promise<LayoutResult> {
  const res = await engine().layout(buildGraph(expanded, edges, v, thoroughness, keep, flat, hidden));
  const nodes = new Map<string, Placed>();
  const routes = new Map<string, XY[]>();
  const walk = (n: ElkNode) => {
    for (const e of n.edges ?? []) {
      const pts: XY[] = [];
      for (const s of e.sections ?? []) {
        if (!pts.length) pts.push(s.startPoint);
        pts.push(...(s.bendPoints ?? []), s.endPoint);
      }
      if (pts.length) routes.set(e.id, pts);
    }
    for (const c of n.children ?? []) {
      nodes.set(c.id, {
        id: c.id,
        x: c.x ?? 0,
        y: c.y ?? 0,
        width: c.width ?? 150,
        height: c.height ?? LEAF_H,
        group: !!c.children?.length,
      });
      walk(c);
    }
  };
  walk(res);
  let length = 0;
  for (const pts of routes.values())
    for (let i = 1; i < pts.length; i++) length += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
  const roots = (res.children ?? []).map((c) => nodes.get(c.id)!);
  return {
    nodes,
    routes,
    crossings: countCrossings(routes),
    length,
    width: Math.max(...roots.map((n) => n.x + n.width)) - Math.min(...roots.map((n) => n.x)),
    height: Math.max(...roots.map((n) => n.y + n.height)) - Math.min(...roots.map((n) => n.y)),
    direction: v.direction ?? 'RIGHT',
    variant: `${(v.direction ?? 'RIGHT').toLowerCase()} · ${v.cycles.toLowerCase()} cycle breaking · seed ${v.seed}`,
  };
}

const score = (r: LayoutResult) => r.crossings * 2000 + r.length;

/** `changed` is false on the final report when the interim layout already shown was the best. */
export type Progress = LayoutResult & { tried: number; total: number; done: boolean; changed: boolean };

export interface LayoutOptions {
  /** 'auto' picks the direction whose drawing best matches `aspect` (canvas width / height) */
  direction: Direction | 'auto';
  aspect: number;
  interimMs?: number;
  /** lay out only these nodes (the edges passed in must stay within them) */
  keep?: Set<string>;
  /** ungrouped groups: no box, children at the parent's level */
  flat?: ReadonlySet<string>;
  /** hidden nodes and groups: left out (the edges passed in must already route around them) */
  hidden?: ReadonlySet<string>;
}

/**
 * Lays the graph out with every variant (in parallel on the worker pool) and reports the
 * fewest-crossings layout. With direction 'auto', the first seed is laid out both ways and the
 * direction that fits the canvas best is used for the rest; crossings don't depend on direction.
 * If the variants aren't all back within `interimMs`, the best so far is reported first; the final
 * best follows only when it beats that.
 */
export async function layout(
  expanded: Set<string>,
  edges: AggEdge[],
  onBest: (p: Progress) => void,
  { direction, aspect, interimMs = 350, keep, flat = NONE, hidden = NONE }: LayoutOptions,
): Promise<void> {
  const all = variants();
  let best: LayoutResult | null = null;
  let shown: LayoutResult | null = null;
  let tried = 0;
  const report = (done: boolean) => {
    if (!best || (best === shown && !done)) return;
    const changed = best !== shown;
    shown = best;
    onBest({ ...best, tried, total: all.length, done, changed });
  };
  const consider = (r: LayoutResult) => {
    tried++;
    if (!best || score(r) < score(best)) best = r;
  };
  const timer = setTimeout(() => report(false), interimMs);
  let dir: Direction;
  let rest = all;
  if (direction === 'auto') {
    const misfit = (r: LayoutResult) => Math.abs(Math.log(r.width / r.height / aspect));
    const [right, down] = await Promise.all(
      (['RIGHT', 'DOWN'] as const).map((d) => layoutVariant(expanded, edges, { ...all[0], direction: d }, undefined, keep, flat, hidden)),
    );
    const pick = misfit(down) < misfit(right) ? down : right;
    dir = pick.direction;
    consider(pick);
    rest = all.slice(1);
  } else dir = direction;
  await Promise.all(rest.map((v) => layoutVariant(expanded, edges, { ...v, direction: dir }, undefined, keep, flat, hidden).then(consider)));
  clearTimeout(timer);
  report(true);
}
