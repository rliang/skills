import type { Flow, GEdge, GNode } from './model';

// Replace everything below with the repo's graph. See the skill's references/data-authoring.md
// for the schema and granularity rules, and references/example-data.ts for a full example.
// Record here the commit the graph was read from:
// Verified against <repo>@<short sha> (<date>).

/** Shown at the top of the sidebar. */
export const TITLE = 'example · flows';

export const FLOWS: Flow[] = [
  { id: 'write', label: 'Write path', color: '#2563eb', desc: 'A request is stored and published' },
];

export const NODES: GNode[] = [
  { id: 'ui', label: 'Web client', kind: 'client' },
  { id: 'api', label: 'api', kind: 'app', sub: 'Go · HTTP', path: 'apps/api', desc: 'Example service.' },
  { id: 'api.http', label: 'HTTP handlers', kind: 'component', parent: 'api', path: 'apps/api/http' },
  { id: 'api.repo', label: 'repository', kind: 'component', parent: 'api', path: 'apps/api/repo' },
  { id: 'db', label: 'Postgres', kind: 'db' },
  { id: 'db.orders', label: 'orders', kind: 'table', parent: 'db' },
];

const e = (from: string, to: string, kind: GEdge['kind'], label: string, flows: string[] = []): GEdge => ({ from, to, kind, label, flows });

export const EDGES: GEdge[] = [
  e('ui', 'api.http', 'http', 'POST /orders', ['write']),
  e('api.http', 'api.repo', 'call', 'save', ['write']),
  e('api.repo', 'db.orders', 'sql', 'INSERT', ['write']),
];
