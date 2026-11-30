# flow-graph

An agent skill that draws **an interactive flow graph** of anything with parts and things moving between them: a codebase or monorepo, a service, a data pipeline, a business process, a pull request or diff, or a proposed design. The result is one HTML file of about 80 KB, built with [React Flow](https://reactflow.dev) and laid out by [ELK](https://eclipse.dev/elk/). The agent maps the subject from its source (the code, the diff, your design doc), not from what the docs claim, and describes it in one data file; the app around it is already written.

What the reader can do with the page:

- **Expand, collapse, ungroup.** Double-click a box to open it into its parts, nested as deep as the data goes. Edges attach to the innermost visible box and merge when it closes. Any group can also be ungrouped: its frame goes away and its parts are laid out on their own.
- **Highlight.** Pick named flows (the write path, a sync job, a saga…), or click a box for its upstream or downstream neighbourhood. Everything else is hidden and the rest re-laid out, or just dimmed.
- **Hide.** Take a box out of the picture, such as a message bus that every path crosses. The paths through it are reconnected around it as "via …" edges.
- **Read changes.** For a diff or a proposal, boxes and edges are marked added, removed or changed, with flows for the routes before and after.
- **A layout that stays readable.** Every change re-runs the layered layout with ten variants and keeps the one with the fewest edge crossings, then fits the result to the screen. Light and dark follow the system; text grows as you zoom out.

## Install

As an [Agent Skill](https://agentskills.io):

```bash
npx skills add rliang/skills --skill flow-graph
```

As a Claude Code plugin:

```bash
claude plugin marketplace add rliang/skills
claude plugin install flow-graph@rliang-skills
```

Or copy this directory into your agent's skills directory (e.g. `~/.claude/skills/flow-graph`).

**Requirements:** Node.js 20 or newer, and npm. Each graph is a small project created from `template/`; its `npm ci` installs about 65 MB of build tools (esbuild, TypeScript, and the libraries' types; ELK also runs the layout checks). The page loads React, xyflow and ELK from esm.sh and jsDelivr when it is opened, so the reader needs access to those CDNs; nothing else. The agent checks the page in whatever browser tool it has (a built-in browser panel, a browser MCP server, Playwright); without one it builds and checks the layout headlessly and asks you to open the file.

## Use

```
/flow-graph map the data flows of this monorepo
/flow-graph what does PR #482 change, and what does it touch?
/flow-graph ./docs/design/outbox-migration.md
/flow-graph go deeper into the calculation engine
```

The agent puts the project next to the subject (for a repo, a sibling folder outside its git tree), writes `src/data.ts`, runs `npm run check` (validates the data and lays out several views headlessly), builds, checks the page, and replies with the path to the `.html` file. To change a graph later, edit `src/data.ts` and run `npm run build`, or ask the agent to. `scripts/new-project.sh --update <dir>` brings an older graph's app code up to date without touching its data.

To show it on another device or to someone else, ask the agent to share it: it serves the folder and puts a tunnel (cloudflared, ngrok or Tailscale) in front of it, after asking you, since the graph may describe internal systems.

`references/example-data.ts` (a made-up online shop) and `references/example-diff.ts` (a made-up pull request) show the level of detail that works.
