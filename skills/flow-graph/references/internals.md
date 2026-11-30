# How the graph app works

Read this before changing the app code (anything in a project other than `src/data.ts`).

## Files

| File | Role |
| --- | --- |
| `src/model.ts` | Types and the node/edge kind tables (labels, default visibility). |
| `src/graph.ts` | Hierarchy helpers, edge aggregation, ELK layout with variant search. |
| `src/elkPool.ts` | Pool of ELK web workers: same-origin Blob workers that `importScripts()` ELK's worker from jsDelivr. |
| `src/App.tsx` | React Flow canvas, sidebar, details panel, highlight/hide, URL state. |
| `src/theme.ts` | Styles, light/dark palettes (IBM Carbon), `useScheme()` (follows the OS live). |
| `src/styles.css` | Tokens per scheme × style, zoom-adaptive text. On top of `xy-theme.css`. |
| `build.mjs` | esbuild bundle → one ~80 KB HTML file: app code and data inline; React, xyflow (esm.sh, via an import map), xy-theme.css and ELK (jsDelivr) from CDNs, at the versions in `package-lock.json`. |
| `scripts/check.ts` | Validates the data and lays out several states in Node. |

Dependency versions are pinned in `package-lock.json` (@xyflow/react 13, elkjs 0.12, React 19,
esbuild, TypeScript 7). Look the APIs up with context7 before upgrading; v13 differs from what
older examples show.

## Behaviour

- **Expansion:** `expanded` is a set of node ids. `representative(id)` is the outermost collapsed
  ancestor, or the node itself. `aggregateEdges` maps every raw edge to its representatives,
  drops self-loops and merges parallel ones; each aggregated edge keeps its `raw` edges for the
  details panel and for highlighting.
- **Ungrouping:** a group is collapsed (one box), expanded (a frame) or ungrouped (`flat` in
  `App.tsx` and `graph.ts`: no box; its children are laid out at its parent's level). Any group can
  be ungrouped, from its frame's header or the details panel, and regrouped from the sidebar.
  Ungrouped counts as open for visibility. On screen, a node's parent is its nearest ancestor that
  isn't ungrouped (`visualParent`), and `buildGraph` splices an ungrouped group's children into
  its parent's ELK node. An edge drawn to the ungrouped group itself, rather than to one of its
  children, has no box to attach to and is left out. The data's `ungrouped: true` sets the
  starting state; the URL hash `flat=` overrides it.
- **Hiding:** a hidden node or group (`hidden` in `App.tsx`, `isHidden` in `graph.ts`; a group
  takes its contents with it) is left out of the layout. `effectiveEdges` rebuilds the edge list
  first: an edge into a hidden node is followed along real edges through hidden nodes to each
  visible node it reaches, and becomes one shortcut edge (`via` holds the real hops; label
  "via A → B"; kind of its first hop; in a flow only if every hop is). Everything that reads edges
  (aggregation, highlight, details panel) uses that list. Hide with the **hide** button (in a
  group's header, and on a card while it is hovered) or from the details panel; show again
  from the sidebar's Hidden section, or by finding the node with search. The data's `hidden: true`
  sets the starting state; the URL hash `hide=` overrides it.
- **Layout (`graph.ts`):** ELK `layered` with `hierarchyHandling: INCLUDE_CHILDREN`, orthogonal
  routing and `json.edgeCoords: ROOT`. Each relayout runs 10 variants (8 random seeds with
  depth-first cycle breaking, 2 greedy) on the worker pool. It keeps the one with the fewest
  crossings and, among ties, the shortest edges (score = crossings × 2000 + length). Crossings
  are counted from the routed segments. With direction `auto`, the first seed runs both `RIGHT`
  and `DOWN` and keeps whichever fits the canvas aspect better. After 350 ms the best so far is
  shown, and it is replaced only if a later variant beats it.
- **Edges** are a custom `routed` edge that draws ELK's own route with rounded corners. React
  Flow's default curves ignore ELK's ordering, which is where most of the crossings were.
  Because routes are precomputed, nodes are not draggable.
- **Highlight:** the criteria are active flows, the selected node's neighbourhood (direction and
  hops) and a clicked edge, combined as an intersection over raw edges. In **hide** mode (the
  default) the layout gets only the highlighted nodes and edges and re-optimises for them; in
  **dim** mode the rest fade.
- **Status:** a spinner shows in the top right while a layout is running, and an error if it
  fails; no statistics. `data-layout` on `.layout` is `busy`, `done` or `error`, for checks.
  `npm run check` prints the crossing counts.
- **Menu:** the sidebar is behind a hamburger button (`.menu-btn`), open by default when the window
  is at least 1100px wide; the choice is remembered in `localStorage` (`flow-graph:menu`). Under
  760px the sidebar and details panel float over the graph instead of pushing it.
- **Viewport:** every expand or collapse fits the whole new layout, using bounds computed from
  the ELK result, which don't wait on DOM measurement. Search results zoom to the node found.
- **Zoom-adaptive text:** the zoom is written to `--z` on the canvas. Below 0.75 the canvas gets
  `data-compact="1"`: cards show only their label, centred on up to two lines, sized
  `clamp(13px, 12px / zoom, --fit)`, where `--fit` is the largest font that fits that box.
- **Change marks:** `change` on a node sets `data-change` on its card or group (coloured outline,
  corner tag, strike-through for removed). On an edge it sets the dash pattern and width; an
  aggregated edge takes its raw edges' common mark, or `changed` when they differ. The legend
  shows only when the data has marks.
- **Styles:** `bold` (default: xyflow look with 2.5px borders in the kind colour), `blueprint`,
  `turbo`, `minimal`, `xyflow`. They are switched through `data-style` and `data-scheme` on the
  root element.
- **URL hash** keeps the view: `expand`, `flows`, `select`, `dir`, `hops`, `layout`
  (`right`/`down`), `others=dim`, `style`, `flat` (ungrouped groups), `hide` (hidden nodes).

## Pitfalls already hit

- **ELK with `INCLUDE_CHILDREN`** rejects `crossingMinimization.strategy:
  MEDIAN_LAYER_SWEEP` ("hierarchy aware processor … only allowed if the root node specifies
  the same"). Vary the seed and cycle breaking instead. Node placement strategy doesn't change
  the crossing count. `greedySwitchHierarchical.type: TWO_SIDED` helps.
- **React Flow `fitView`** right after `setNodes` fits stale or unmeasured bounds. Use
  `fitBounds` with coordinates from the layout instead, padding in px or %.
- **xyflow v13** uses `forceColorMode` (not `colorMode`), and `onNodesChange` receives a
  changeset with `.applyTo(nodes)`.
- **Toggling a class on an element React renders** (`className` of the canvas) is wiped on the
  next render. Use a data attribute or a CSS variable set through the DOM.
- **`chrome --headless --screenshot --virtual-time-budget`** stalls web workers, so the page
  never lays out and the screenshot is blank. Use a browser that runs in real time (see SKILL.md
  step 6).
- **Some embedded browsers block `file://` URLs** or Blob workers on them. Serve `dist/` over
  HTTP instead (`python3 -m http.server`).
- **Some viewers block external scripts** (several Obsidian HTML plugins rendered nothing). The
  page needs esm.sh and cdn.jsdelivr.net; if a viewer refuses them, the graph can't run there.
- **`new Worker('https://cdn…')` fails cross-origin;** that's why the worker is a Blob that
  `importScripts()` the CDN file. ELK's worker also needs a `register` message (sent by
  `elk-api`) before it knows any algorithm: a hand-rolled test that skips it gets "Layout
  algorithm 'layered' not found".
- **SVG `<marker>` arrowheads vanish in some embedded viewers:** `marker-end: url(#id)` resolves
  against the page's base URL, which embedders change. Arrowheads are drawn as a path inside
  each edge (`arrowPath` in `App.tsx`) instead.
- **A `<script>` inlined into HTML** must escape `</script`; `build.mjs` does it for the JS and
  `</style` for the CSS.
- **Expand all** on a large graph (150+ nodes) takes seconds and still has hundreds of crossings.
  That is the size of the graph, not a bug; hide mode with a flow is the readable view.
