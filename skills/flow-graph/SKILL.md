---
name: flow-graph
description: Build an interactive HTML flow graph (one small file, @xyflow/react + ELK loaded from CDNs) of anything with parts and things moving between them, such as a codebase or monorepo, a service, a data pipeline, a business process, a pull request or diff, or a proposed design or migration. Nodes expand into subcomponents, named flows can be highlighted while the rest hides or dims, and every change re-runs a crossing-minimising layout; light/dark, zoom-adaptive text. Use it whenever the user wants a data flow graph, architecture map, system or dependency diagram, "who talks to whom", an explorable or zoomable diagram, or a visual explanation of what a diff, PR, refactor or proposal changes and what it touches, including when they mention React Flow or xyflow, or ask to update, extend or "go deeper into" a graph made this way (a project with src/data.ts and dist/*.html). Prefer it over hand-written Mermaid when the picture is too big or too layered for one static diagram.
---

# Flow graph

The result is one HTML file of about 80 KB, the app and the graph data, that the user opens from
disk or anywhere else. React, xyflow and ELK load from public CDNs (esm.sh and jsDelivr, pinned to
the template's lock file), so whoever opens it needs network access to those, and nothing else:
no server, no install. The app is already written and lives in `template/`. Your job is mostly to
gather the facts about the subject and describe them in `src/data.ts`, then build and verify.

Common subjects:

- **A codebase or system:** apps, stores, queues, workflows and what moves between them.
- **A diff, PR or branch:** the part of the system the change touches, what it adds, removes or
  reroutes, and the paths that behave differently afterwards.
- **A proposal or design:** the target state, or the current and proposed states side by side,
  so reviewers can follow each flow through it.
- **A process or pipeline** that isn't code: steps, actors, systems, hand-offs.

What the user gets, so you can describe it and keep it working:

- **Expand, collapse, ungroup:** double-click a node or press its **+N** badge to open it into a
  frame of subcomponents; edges re-attach to the innermost visible node and merge when collapsed.
  Any group can also be ungrouped: its frame disappears and its parts are laid out on their own,
  then regrouped from the menu. Any node or group can be hidden: it leaves the graph, and the paths
  through it are reconnected around it as "via …" shortcuts, so a hub that clusters every flow can
  be taken out of the picture; hidden nodes are listed in the menu to show again.
- **Highlight:** named flows in the sidebar, or click a node for its upstream/downstream
  neighbourhood (1–3 hops or unlimited), or click an edge. The rest is hidden and the
  highlighted subgraph re-laid out (default), or dimmed.
- **Layout:** every change re-runs the ELK layered layout with 10 variants and keeps the one with
  the fewest edge crossings; direction left-to-right or top-down, chosen to fit the screen.
  Expanding or collapsing zooms to fit the whole new layout.
- **Look:** follows the OS light/dark setting. Five styles, default "xyflow bold" (bold borders
  in each kind's colour). Text grows as you zoom out, within what each box can hold.
- **Navigation:** the controls (flows, search, highlight mode, style, edge kinds) sit in a
  sidebar behind a hamburger button, open by default on wide screens; a details panel
  (description, code path, inbound and outbound edges, flows) opens on click; the view is saved in
  the URL hash.

## Workflow

### 1. Where the project goes

Default to a sibling of the subject's repo, outside its git tree, named after the subject:
`<parent>/<repo>-dataflow-graph/` for a whole system, `<parent>/<repo>-<branch or PR>-graph/` for
a change. Without a repo, use the current directory or ask. The output is `dist/<name>.html`. If
the user named a place, use it. If a project already exists (it has `src/data.ts`), you are
updating it: skip to step 3 and edit its `data.ts`.

### 2. Scaffold

```bash
~/.claude/skills/flow-graph/scripts/new-project.sh <dest> <file-name> "<title>"
```

It copies `template/`, names the package (the HTML file name and page title come from it) and
runs `npm ci` against pinned versions. `--update <dest>` refreshes an older project's app code
and keeps its `data.ts`.

### 3. Gather the facts

Read `references/data-authoring.md` now: schema, how to choose boxes, edges and flows, and how
to get the facts right for each kind of subject. In short:

- **Code:** delegate the reading, one subagent per plane or app, with concrete questions and a
  request for `file:line` evidence. Docs drift; read the cited line yourself before drawing
  anything surprising.
- **A diff or PR:** read the diff (`git diff <base>...<head>`, `gh pr diff`), then map only the
  neighbourhood it touches, enough context to see where the change sits. Mark what is added,
  removed and changed (section 5 of the reference).
- **A proposal:** take the design from the user's text or doc. Where it is silent, ask or mark
  the part as an assumption; don't invent components.

Note what you could not verify (config outside the repo, per-environment names, assumptions).

### 4. Write `src/data.ts`

Replace the stub. Set `TITLE`, write the nodes, edges and flows, and put the source in the header
comment (commit, PR, doc). Look at `references/example-data.ts` for the level of detail that
worked for a large system.

### 5. Check and build

```bash
npm run typecheck && npm run check && npm run build
```

`check` validates ids, parents and flows, warns about nodes with no edges, and lays out the
collapsed view, the fully expanded one and each top-level group expanded, printing the crossing
counts. Fix every error. A view with many crossings usually means a group that mixes unrelated
things, or edges attached to groups instead of the children that do the work.

### 6. Verify in a browser

`check` proves the data lays out; only a browser shows that the page renders. Use whatever
browser tool this environment gives you: the client's built-in browser panel, a browser or
DevTools MCP server, Playwright, or a headless Chrome you drive yourself. Open
`file://<dest>/dist/<name>.html`, or serve `dist/` with `python3 -m http.server` if the browser
won't run it from `file://`. The view is set through the URL hash, so check at least:

- the default view (no hash);
- one flow: `#flows=<flow id>`;
- one expanded group: `#expand=<node id>`;
- dark mode, if the tool can emulate `prefers-color-scheme: dark`.

Wait a few seconds after each load, then read `document.querySelector('.layout').dataset.layout`
(`busy` while laying out, then `done`, or `error`) and count `.react-flow__node` elements. If it
stays `busy` with no nodes, the layout workers didn't run; if nothing renders at all, the CDNs are
blocked (see `references/internals.md`). Take a screenshot if the tool can; look at it at reduced
size, or have a subagent look. Avoid `chrome --headless --screenshot`: it freezes the layout
workers and captures a blank canvas.

If no browser tool is available, say so, give the user the file path to open, and tell them what
to look for.

### 7. Share it, only if asked

The file is self-contained apart from the CDNs, so the simplest way to share it is to send the file.
When the user asks to open it on another device or to give someone a link, serve `dist/` and put a
tunnel in front of it, using whatever this machine has:

1. Serve the folder in the background: `python3 -m http.server <port> --bind 127.0.0.1 --directory dist`.
2. Check which tunnel tool is installed (`command -v cloudflared ngrok tailscale`) and run one in
   the background: `cloudflared tunnel --url http://127.0.0.1:<port>` (prints a
   `*.trycloudflare.com` address, no account needed), `ngrok http <port>`, or
   `tailscale serve <port>` (only the user's tailnet) / `tailscale funnel <port>` (public).
3. Give the user `<address>/<name>.html`.

A quick tunnel makes the graph readable by anyone who has the address, so confirm with the user
before starting one: the graph may describe internal systems. Prefer `tailscale serve` when the
user only needs their own devices. Stop the tunnel and the server when the user is done, or tell
them how to.

### 8. Report

Give the path of the HTML file, what the top level shows, the flows, and how to update it (edit
`src/data.ts`, then `npm run check && npm run build`). For a change, say which flow to open first
to see it. List what contradicts the subject's docs, and what is inferred or assumed rather than
read. Don't edit the subject's docs unless the user asks.

## Changing the app itself

For style, behaviour or layout changes, read `references/internals.md` first: it explains the
layout search, edge aggregation, hide mode and zoom-adaptive text, plus pitfalls already hit with
xyflow 13 and ELK. Edit the project's copy. If a change would help every future graph, offer to
port it back into this skill's `template/`.
