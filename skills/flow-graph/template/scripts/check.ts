// Validates src/data.ts and lays the graph out headlessly (in-thread ELK) for a few expansion
// states. Exits non-zero on data errors or when a layout drops a node or an edge route.
//   npm run check
import ELK from 'elkjs/lib/elk.bundled.js';
import { type Progress, setLayoutEngine, validate, layout, aggregateEdges, effectiveEdges, PARENTS, ROOTS, childrenOf, visibleNodeIds } from '../src/graph';
import { EDGES, FLOWS, NODES } from '../src/data';
import { EDGE_KINDS, type EdgeKind } from '../src/model';

setLayoutEngine(new ELK());
const kinds = new Set((Object.keys(EDGE_KINDS) as EdgeKind[]).filter((k) => EDGE_KINDS[k].defaultOn));
const errors = validate();

// flows named on edges must exist, and every flow should light something up
const flowIds = new Set(FLOWS.map((f) => f.id));
for (const e of EDGES) for (const f of e.flows ?? []) if (!flowIds.has(f)) errors.push(`edge ${e.from}->${e.to}: unknown flow ${f}`);
for (const f of FLOWS) if (!EDGES.some((e) => e.flows?.includes(f.id))) errors.push(`flow ${f.id} has no edges`);
// nodes nothing points at or from are usually a mistake (or belong inside a group)
const touched = new Set(EDGES.flatMap((e) => [e.from, e.to]));
const lonely = NODES.filter((n) => !childrenOf.has(n.id) && !touched.has(n.id)).map((n) => n.id);

console.log(`${NODES.length} nodes, ${EDGES.length} edges, ${FLOWS.length} flows, ${ROOTS.length} top-level, ${PARENTS.length} groups`);
if (lonely.length) console.log(`warning: nodes with no edges: ${lonely.join(', ')}`);
console.log('errors', errors);
if (errors.length) process.exit(1);

// the top-level node with the most edges, to check routing around a hidden node
const degree = (id: string) => EDGES.filter((e) => e.from === id || e.to === id || e.from.startsWith(`${id}.`) || e.to.startsWith(`${id}.`)).length;
const busiest = [...ROOTS].sort((a, b) => degree(b) - degree(a))[0];
// [name, expanded, ungrouped, hidden]
const states: [string, Set<string>, Set<string>, Set<string>?][] = [
  ['default view', new Set(), new Set(NODES.filter((n) => n.ungrouped && childrenOf.has(n.id)).map((n) => n.id))],
  ['collapsed, all grouped', new Set(), new Set()],
  ['all expanded', new Set(PARENTS), new Set()],
  ['all ungrouped', new Set(), new Set(PARENTS)],
  [`hide ${busiest}`, new Set(), new Set(), new Set([busiest])],
  ...ROOTS.filter((r) => childrenOf.has(r)).map((r): [string, Set<string>, Set<string>] => [`expand ${r}`, new Set([r]), new Set()]),
];
let failed = false;
for (const [name, exp, flat, hidden = new Set<string>()] of states) {
  const agg = aggregateEdges(exp, kinds, flat, effectiveEdges(hidden, kinds));
  const t = Date.now();
  let r!: Progress;
  await layout(exp, agg, (p) => (r = p), { direction: 'auto', aspect: 1.4, interimMs: 1e9, flat, hidden });
  const vis = visibleNodeIds(exp, flat, hidden);
  const missing = vis.filter((v) => !r.nodes.has(v)).length + agg.filter((e) => !r.routes.has(e.id)).length;
  if (missing) failed = true;
  console.log(
    `${name.padEnd(28)} visible=${vis.length} edges=${agg.length} missing=${missing} crossings=${r.crossings} ` +
      `aspect=${(r.width / r.height).toFixed(1)} ${Date.now() - t}ms`,
  );
}
if (failed) process.exit(1);
