// Example of a change graph: a fictional PR that stops orders-service from calling the mailer over
// HTTP and publishes an event through an outbox instead. Only what the change touches, plus one hop
// of unchanged context. Marks: added / removed / changed; unmarked = context.
// Source: shop PR #482, base a1b2c3d, head e4f5a6b   ← a real graph records its source here
import type { Flow, GEdge, GNode } from './model';

export const TITLE = 'shop #482 · order emails via events';

export const FLOWS: Flow[] = [
  { id: 'after', label: 'After: order email', color: '#16a34a', desc: 'POST /orders → order + outbox (one TX) → CDC → order-events → mailer → email provider' },
  { id: 'before', label: 'Before: order email', color: '#dc2626', desc: 'POST /orders → order → HTTP POST /send to mailer (lost if the mailer is down)' },
  { id: 'change', label: 'Everything this PR changes', color: '#d97706', desc: 'Every added, removed or changed node and edge' },
];

export const NODES: GNode[] = [
  { id: 'web', label: 'Web & mobile apps', kind: 'client' },
  { id: 'ord', label: 'orders-service', kind: 'app', sub: 'Go', path: 'services/orders' },
  { id: 'ord.api', label: 'API', kind: 'component', parent: 'ord', sub: 'POST /orders', path: 'services/orders/api/create.go' },
  { id: 'ord.repo', label: 'repository', kind: 'component', parent: 'ord', path: 'services/orders/store/orders.go', change: 'changed', desc: 'Now writes an OrderCreated outbox row in the same transaction as the order (store/orders.go:88).' },
  { id: 'ord.mailclient', label: 'mailer client', kind: 'component', parent: 'ord', path: 'services/orders/mailer/client.go', change: 'removed', desc: 'Deleted: the synchronous call failed the whole request when the mailer was down.' },
  { id: 'odb', label: 'orders Postgres', kind: 'db' },
  { id: 'odb.orders', label: 'orders', kind: 'table', parent: 'odb' },
  { id: 'odb.outbox', label: 'outbox', kind: 'table', parent: 'odb', change: 'added', desc: 'New table, migration 0042_outbox.sql.' },
  { id: 'dbz', label: 'Debezium orders connector', kind: 'cdc', change: 'added', path: 'deploy/debezium/orders.properties' },
  { id: 't.order', label: 'order-events', kind: 'topic', change: 'added' },
  { id: 'mailer', label: 'mailer', kind: 'app', sub: 'Python', change: 'changed', desc: 'Gains a Kafka consumer; POST /send stays for other callers until #490.' },
  { id: 'ext.email', label: 'email provider', kind: 'external' },
];

const e = (from: string, to: string, kind: GEdge['kind'], label: string, flows: string[] = [], change?: GEdge['change']): GEdge => ({ from, to, kind, label, flows, change });
const C = 'change';

export const EDGES: GEdge[] = [
  e('web', 'ord.api', 'http', 'POST /orders', ['after', 'before']),
  e('ord.api', 'ord.repo', 'call', 'create order', ['after', 'before']),
  e('ord.repo', 'odb.orders', 'sql', 'INSERT order', ['after', 'before']),
  // removed route
  e('ord.api', 'ord.mailclient', 'call', 'sendOrderEmail()', ['before', C], 'removed'),
  e('ord.mailclient', 'mailer', 'http', 'POST /send', ['before', C], 'removed'),
  // added route
  e('ord.repo', 'odb.outbox', 'sql', 'INSERT OrderCreated (same TX)', ['after', C], 'added'),
  e('odb.outbox', 'dbz', 'cdc', 'WAL', ['after', C], 'added'),
  e('dbz', 't.order', 'cdc', 'OrderCreated', ['after', C], 'added'),
  e('t.order', 'mailer', 'message', 'consumer group mailer', ['after', C], 'added'),
  // unchanged tail
  e('mailer', 'ext.email', 'http', 'send', ['after', 'before']),
];
