# Writing `src/data.ts`

The subject can be a codebase, a diff or PR, a proposal, or a process that isn't code at all; the
node and edge kinds lean towards software systems, and section 1 says how to add others.

`src/data.ts` is the only repo-specific file. It exports four things, typed by `src/model.ts`:

```ts
export const TITLE: string;     // sidebar heading, e.g. 'payments · data flows'
export const FLOWS: Flow[];     // named end-to-end journeys the user can highlight
export const NODES: GNode[];    // every box, nested through `parent`
export const EDGES: GEdge[];    // data moving between boxes
```

Two worked examples, both of a made-up online shop. Read them to calibrate granularity, naming,
labels and flows:

- `references/example-data.ts`: a whole system, about 50 nodes and 7 flows. Services in several
  languages, Postgres with a CDC outbox, Kafka, a workflow engine, and a shared library opened
  two levels deep.
- `references/example-diff.ts`: a pull request, with only what it touches marked added,
  removed and changed, plus `before`, `after` and `change` flows.

## Contents

1. Schema
2. Choosing the boxes (granularity)
3. Edges
4. Flows
5. Diffs, PRs and proposals
6. Getting the facts right
7. Common follow-up requests

## 1. Schema

```ts
interface GNode {
  id: string;        // unique; dotted by convention ('kw.recalc' lives in 'kw'), but nesting comes only from `parent`
  label: string;     // what the box says; keep it short (it is sized from this)
  kind: NodeKind;    // colour and tag; see below
  parent?: string;   // id of the enclosing node; omit for top level
  sub?: string;      // one-line subtitle: language, subscription type, route, "owner: X"
  desc?: string;     // tooltip and details panel: what it does, traps, anything surprising
  path?: string;     // repo-relative path of the code, shown in the details panel
  change?: Change;   // 'added' | 'removed' | 'changed': only when graphing a diff or proposal
  ungrouped?: boolean; // for a group: start with no frame, its children at its parent's level
  hidden?: boolean;    // start hidden: left out, paths through it reconnected around it
}
interface GEdge { from: string; to: string; kind: EdgeKind; label: string; flows?: string[]; change?: Change }
interface Flow  { id: string; label: string; color: string; desc: string }  // desc: 'A → B → C'
```

`NodeKind`: `client`, `app`, `component`, `lib`, `db`, `table`, `bus`, `topic`, `cdc`,
`orchestrator`, `workflow`, `activity`, `external`, `tool`.
`EdgeKind`: `http`, `grpc`, `message` (any broker or queue: Kafka, Pulsar, SQS, RabbitMQ…), `cdc`,
`sql`, `workflow` (an orchestrator such as Temporal, Airflow or Step Functions starting,
scheduling or signalling work), `call` (in-process), `devtime` (codegen, fixtures; hidden by
default). Name the concrete product in the node (`Kafka`, `Temporal`), not in the kind.

Reuse the nearest existing kind. If a repo truly needs another (say `kafka`, `grpc`, `cache`), add
it to the union and to `NODE_KINDS`/`EDGE_KINDS` in `model.ts`, and give it a colour in **both**
palettes of `theme.ts` (light and dark). The palettes are `Record<Kind, string>`, so `npm run
typecheck` fails until every kind has a colour in each.

Use a local helper for edges, as the stub does:

```ts
const e = (from: string, to: string, kind: GEdge['kind'], label: string, flows: string[] = []): GEdge =>
  ({ from, to, kind, label, flows });
```

Declare `e` and any flow-list constants before the first array that uses them: a `const` read
before its declaration throws at load time, and the page renders blank.

## 2. Choosing the boxes

The graph starts collapsed, so the top level is the first impression.

- **Top level, about 12–25 nodes:** clients, each deployable app, each datastore, each message
  bus, the orchestrator, external services as one group, and the shared libraries that data
  actually flows through (calculation engines, repositories, clients of other services).
- **Groups must mean something on their own.** A box called "shared libs" or "infrastructure"
  that only exists to hold other boxes adds a click and says nothing; readers ask for such
  wrappers to be removed. If the category is still worth having, keep the group but mark it
  `ungrouped: true`: it starts without a frame, so the layout is as if it weren't there, and the
  reader can regroup it from the menu to see its members as one box.
- **Hubs that every path crosses** (a message bus, a gateway, a shared repository library) are
  still worth modelling: readers hide them when they get in the way, and the paths through them
  are reconnected. Mark one `hidden: true` only if most readers will want it out of the way. Group by runtime ownership instead (an app holds its
  handlers, a database its tables, a bus its topics).
- **One level down:** run modes of a binary (API, worker), consumers and handlers, workflows and
  activities, tables, topics, connectors.
- **Deeper (2–3 levels):** only for the heart of the system or when asked, e.g. an engine's
  ordered steps and the stages that compute one output row.
- **3–12 children per group.** Fewer: fold into the parent's `sub`. More: split by role.
- Put the useful detail in `sub` and `desc`, not in more boxes. `desc` is the place for traps
  ("acks only after the workflow starts", "config lives outside this repo").

## 3. Edges

- **Attach edges to the innermost node that does the work.** When a group is collapsed, the app
  re-routes its children's edges to it and merges parallel ones ("3 flows · HTTP, SQL"), so
  detail costs nothing when collapsed. An edge on a group instead of a child can't be split
  again when the user expands it.
- **Direction is the direction data or control moves:** caller → callee, producer → topic →
  consumer, writer → table, table → CDC connector. Reads go reader → table (the arrow shows who
  acts), and say "read" in the label.
- **The label names the concrete thing:** route (`POST /orders/{id}/cancel`), topic, table
  operation (`INSERT outbox row (same TX)`), function (`priceCart()`), workflow name. Don't use "uses" or "calls".
- **The kind is the transport,** not the purpose. In-process function calls between modules are
  `call`.
- Cycles are fine (a day loop that feeds yesterday's result back). The layout breaks them.
- Ordered pipelines read best as a chain of `call` edges labelled `then` from step to step, plus
  the side-inputs into each step.

## 4. Flows

Flows are what make the graph useful: highlighting one dims or hides everything else and lays
out just that path.

- Pick 6–12 journeys a newcomer would ask about: the main write path, the async back-path,
  fan-out and recompute, each integration sync, scheduled jobs, deletes or sagas, the read path.
- Tag **every** edge on the journey, hop by hop, including hops inside expanded groups. A flow
  that skips a hop shows a gap.
- Code shared by several journeys (an engine, a repository) belongs to all of them. Keep a
  constant such as `const CALC_FLOWS = ['write', 'recalc', ...]` and spread it, as the example
  does.
- `desc` is one line of arrows: `POST /x → outbox → CDC → topic → worker → DB`.
- Pick distinct, saturated colours that read on both light and dark backgrounds.

## 5. Diffs, PRs and proposals

Graph the change in its setting: what it touches, plus one hop of unchanged context around it so
the reader can see where it sits. Not the whole system.

- **Mark each touched node and edge** with `change`:
  - `added`: new in the change. Green tag, thick edge.
  - `removed`: deleted by it. Keep it in the graph so the reader sees what goes away. Red tag,
    struck-through label, long-dashed edge.
  - `changed`: still there but behaves differently. Amber tag, short-dashed edge. Say how in
    `desc` ("now acks after the workflow starts, not before").
  - Context is left unmarked.
  A merged edge whose parts are marked differently shows as `changed`. When any mark exists, the
  sidebar shows a legend.
- **A rerouted path is a removed edge plus an added one**, not one `changed` edge, so both routes
  stay visible.
- **Flows tell the story.** Give the reader an entry point: usually one flow per behaviour the
  change affects, tagged on the route it takes *after* the change, and, where it helps, a
  `before` flow on the old route (its removed edges). Add a flow `change` that tags every marked
  edge, so the whole change can be isolated at once.
- **`desc` carries the why:** the reason for the change and the risk, on the node where it lands.
  Cite `file:line` or the PR hunk in `path` or `desc`.
- **Proposals:** the same marks, read against today's system. If parts are undecided, say so in
  `desc` ("option A; B would route through …"); don't draw two alternatives as if both shipped.
  When the alternatives are the point, make one project per option, or one flow per option.
- **Source in the header comment:** the base and head commits, the PR number, or the design doc.

## 6. Getting the facts right

The graph is only worth having if it matches the code.

- **Read the code, not the docs.** In-repo docs (READMEs, agent instructions, wikis) drift: they
  commonly still describe services that were deleted or code that moved. Use them as a map of
  what to check.
- **Map with subagents, one plane or app per agent,** each with concrete questions and a request
  for `file:line` evidence and a bounded answer. Good questions: entry points and run modes;
  every consumer (topic → handler) and producer; every workflow and activity, with its task
  queue and what each activity calls (HTTP to which service, SQL to which database, publish to
  which topic); outbox and CDC configuration; scheduled jobs; external services called; what
  each shared library exposes and who imports it (`grep -rn 'crate_name::'`).
- **Spot-check anything surprising yourself** with a direct read of the cited line before you
  draw it, especially removals, moves and "X talks to Y" claims.
- **Mark inferred parts.** When routing or config lives outside the repo (CDC routing, topic
  names per environment), say so in the node's `desc` and in the report.
- Record the commit the graph was read from in the header comment of `data.ts`.

## 7. Common follow-up requests

- **"Go deeper into X":** add children with `parent: 'X'`, move X's edges onto the children that
  do the work, add the internal edges, and tag them with the flows that pass through. A new flow
  for X's internal pipeline is usually worth adding. If an edge still points at X itself, decide
  which child it belongs to.
- **"Remove the group X":** delete the node and its children's `parent: 'X'` (they become top
  level). Check that no edge used X as an endpoint.
- **"This is wrong":** fix it in the code-backed way above, and correct any neighbouring edges
  the same misunderstanding produced.
