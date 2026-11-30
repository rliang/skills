// Example: a fictional online shop. Several services in different languages, Postgres with an
// outbox read by CDC, Kafka, a workflow engine for the checkout saga, and a shared pricing library
// opened two levels deep. Read it for granularity, naming, edge labels and flows; the system itself
// is made up.
// Verified against shop@<sha> (<date>)   ← a real graph records its source here
import type { Flow, GEdge, GNode } from './model';

/** Shown at the top of the sidebar. */
export const TITLE = 'shop · data flows';

export const FLOWS: Flow[] = [
  { id: 'checkout', label: 'Checkout', color: '#2563eb', desc: 'POST /checkout → price cart → order + outbox (one TX) → CDC → order-events → saga' },
  { id: 'payment', label: 'Payment', color: '#7c3aed', desc: 'Saga → payments-service → PSP → webhook → payment-events → order status' },
  { id: 'stock', label: 'Stock reservation', color: '#ea580c', desc: 'order-events → inventory reserve → stock-events → saga; released on cancel' },
  { id: 'notify', label: 'Notifications', color: '#0891b2', desc: 'order / payment events → notification-worker → email provider' },
  { id: 'search', label: 'Search indexing', color: '#65a30d', desc: 'catalog changes → CDC → catalog-events → indexer → search cluster' },
  { id: 'nightly', label: 'Nightly reconciliation', color: '#0d9488', desc: 'Schedule → ReconcilePayments → PSP report vs orders DB → fixes' },
  { id: 'reads', label: 'Read path', color: '#475569', desc: 'Storefront reads: catalog, cart, order history' },
];

export const NODES: GNode[] = [
  // ── clients
  { id: 'web', label: 'Web & mobile apps', kind: 'client' },
  { id: 'admin', label: 'Back office', kind: 'client', desc: 'Staff UI for catalog edits and refunds.' },

  // ── storefront-api
  { id: 'sf', label: 'storefront-api', kind: 'app', sub: 'TypeScript · Fastify', path: 'services/storefront', desc: 'Public API: catalog, cart, checkout. Stateless; cart lives in Redis.' },
  { id: 'sf.catalog', label: 'catalog routes', kind: 'component', parent: 'sf', sub: 'GET /products · /search', path: 'services/storefront/src/routes/catalog.ts' },
  { id: 'sf.cart', label: 'cart routes', kind: 'component', parent: 'sf', sub: 'GET/PUT /cart', path: 'services/storefront/src/routes/cart.ts' },
  { id: 'sf.checkout', label: 'POST /checkout', kind: 'component', parent: 'sf', path: 'services/storefront/src/routes/checkout.ts', desc: 'Prices the cart, then forwards to orders-service. Idempotency key from the client.' },

  // ── pricing library
  { id: 'pricing', label: 'pricing', kind: 'lib', sub: 'shared TS library', path: 'libs/pricing', desc: 'Pure functions: no I/O. Used by storefront and orders so a price never changes between cart and order.' },
  { id: 'pr.rules', label: 'price rules', kind: 'component', parent: 'pricing', sub: 'list price · tiers', path: 'libs/pricing/src/rules.ts' },
  { id: 'pr.discounts', label: 'discounts', kind: 'component', parent: 'pricing', path: 'libs/pricing/src/discounts' },
  { id: 'pr.d.coupons', label: 'coupons', kind: 'component', parent: 'pr.discounts', path: 'libs/pricing/src/discounts/coupons.ts' },
  { id: 'pr.d.bundles', label: 'bundle deals', kind: 'component', parent: 'pr.discounts', path: 'libs/pricing/src/discounts/bundles.ts' },
  { id: 'pr.tax', label: 'tax', kind: 'component', parent: 'pricing', sub: 'by shipping region', path: 'libs/pricing/src/tax.ts' },
  { id: 'pr.total', label: 'priceCart()', kind: 'component', parent: 'pricing', sub: 'rules → discounts → tax', path: 'libs/pricing/src/index.ts' },

  // ── orders-service
  { id: 'ord', label: 'orders-service', kind: 'app', sub: 'Go · API + worker modes', path: 'services/orders', desc: 'Owns orders. Every state change writes an outbox row in the same transaction.' },
  { id: 'ord.api', label: 'API', kind: 'component', parent: 'ord', sub: 'POST /orders · GET /orders/{id}', path: 'services/orders/api' },
  { id: 'ord.repo', label: 'repository', kind: 'component', parent: 'ord', sub: 'order + outbox in one TX', path: 'services/orders/store/orders.go' },
  { id: 'ord.worker', label: 'events worker', kind: 'component', parent: 'ord', sub: 'consumes payment-events', path: 'services/orders/worker', desc: 'Moves orders to PAID or PAYMENT_FAILED. Ignores events older than the stored version.' },

  // ── payments-service
  { id: 'pay', label: 'payments-service', kind: 'app', sub: 'Kotlin', path: 'services/payments' },
  { id: 'pay.api', label: 'internal API', kind: 'component', parent: 'pay', sub: 'gRPC Authorize · Refund', path: 'services/payments/src/main/kotlin/api' },
  { id: 'pay.psp', label: 'PSP adapter', kind: 'component', parent: 'pay', path: 'services/payments/src/main/kotlin/psp' },
  { id: 'pay.hook', label: 'webhook handler', kind: 'component', parent: 'pay', sub: 'POST /webhooks/psp · signature check', path: 'services/payments/src/main/kotlin/webhooks' },

  // ── inventory-service
  { id: 'inv', label: 'inventory-service', kind: 'app', sub: 'Rust', path: 'services/inventory' },
  { id: 'inv.consumer', label: 'order-events consumer', kind: 'component', parent: 'inv', sub: 'reserve on created · release on cancelled', path: 'services/inventory/src/consumer.rs' },
  { id: 'inv.reserve', label: 'reservations', kind: 'component', parent: 'inv', sub: 'SELECT … FOR UPDATE', path: 'services/inventory/src/reserve.rs' },

  // ── workers
  { id: 'notif', label: 'notification-worker', kind: 'app', sub: 'Python', path: 'services/notifications' },
  { id: 'notif.consumer', label: 'event consumers', kind: 'component', parent: 'notif', sub: 'order-events · payment-events', path: 'services/notifications/consumers.py' },
  { id: 'notif.tpl', label: 'templates', kind: 'component', parent: 'notif', sub: 'per locale', path: 'services/notifications/templates' },
  { id: 'indexer', label: 'search-indexer', kind: 'app', sub: 'TypeScript', path: 'services/indexer', desc: 'Rebuilds a product document on every catalog change.' },

  // ── data stores
  { id: 'odb', label: 'orders Postgres', kind: 'db', sub: 'owner: orders-service' },
  { id: 'odb.orders', label: 'orders · order_items', kind: 'table', parent: 'odb', sub: 'status + version' },
  { id: 'odb.outbox', label: 'outbox', kind: 'table', parent: 'odb', sub: 'aggregate_type = topic' },
  { id: 'cdb', label: 'catalog Postgres', kind: 'db', sub: 'owner: back office' },
  { id: 'cdb.products', label: 'products · prices', kind: 'table', parent: 'cdb' },
  { id: 'idb', label: 'inventory Postgres', kind: 'db' },
  { id: 'idb.stock', label: 'stock · reservations', kind: 'table', parent: 'idb' },
  { id: 'redis', label: 'Redis', kind: 'db', sub: 'carts, TTL 7 days' },
  { id: 'es', label: 'search cluster', kind: 'db', sub: 'OpenSearch' },

  // ── CDC and bus
  { id: 'dbz', label: 'Debezium', kind: 'cdc', sub: 'outbox router' },
  { id: 'dbz.orders', label: 'orders connector', kind: 'cdc', parent: 'dbz', sub: 'public.outbox' },
  { id: 'dbz.catalog', label: 'catalog connector', kind: 'cdc', parent: 'dbz', sub: 'public.products' },
  { id: 'kafka', label: 'Kafka', kind: 'bus' },
  { id: 't.order', label: 'order-events', kind: 'topic', parent: 'kafka', sub: 'key: order_id' },
  { id: 't.payment', label: 'payment-events', kind: 'topic', parent: 'kafka', sub: 'key: order_id' },
  { id: 't.stock', label: 'stock-events', kind: 'topic', parent: 'kafka' },
  { id: 't.catalog', label: 'catalog-events', kind: 'topic', parent: 'kafka' },

  // ── workflow engine
  { id: 'wf', label: 'Temporal', kind: 'orchestrator', sub: 'one namespace' },
  { id: 'wf.saga', label: 'CheckoutSaga', kind: 'workflow', parent: 'wf', sub: 'reserve → pay → confirm · compensates', path: 'services/orders/workflows/checkout.go', desc: 'Started per order. Waits for stock-events, then calls payments; on failure releases stock and cancels.' },
  { id: 'wf.reconcile', label: 'ReconcilePayments', kind: 'workflow', parent: 'wf', sub: 'daily 02:00', path: 'services/payments/workflows/reconcile' },
  { id: 'wf.sched', label: 'schedules', kind: 'orchestrator', parent: 'wf' },

  // ── external
  { id: 'ext', label: 'External services', kind: 'external' },
  { id: 'ext.psp', label: 'payment provider', kind: 'external', parent: 'ext', sub: 'authorize · capture · reports' },
  { id: 'ext.email', label: 'email provider', kind: 'external', parent: 'ext' },
];

const e = (from: string, to: string, kind: GEdge['kind'], label: string, flows: string[] = []): GEdge => ({ from, to, kind, label, flows });

export const EDGES: GEdge[] = [
  // reads
  e('web', 'sf.catalog', 'http', 'GET /products, /search', ['reads']),
  e('sf.catalog', 'es', 'http', 'search query', ['reads']),
  e('sf.catalog', 'cdb.products', 'sql', 'read product page', ['reads']),
  e('web', 'sf.cart', 'http', 'GET/PUT /cart', ['reads']),
  e('sf.cart', 'redis', 'call', 'cart:{session}', ['reads']),
  e('sf.cart', 'pr.total', 'call', 'priceCart() for the cart view', ['reads']),
  e('web', 'ord.api', 'http', 'GET /orders/{id}', ['reads']),
  e('ord.api', 'odb.orders', 'sql', 'read', ['reads']),

  // pricing internals (shared by reads and checkout)
  e('pr.total', 'pr.rules', 'call', 'list price, tiers', ['checkout', 'reads']),
  e('pr.rules', 'pr.d.coupons', 'call', 'then', ['checkout', 'reads']),
  e('pr.d.coupons', 'pr.d.bundles', 'call', 'then', ['checkout', 'reads']),
  e('pr.d.bundles', 'pr.tax', 'call', 'then', ['checkout', 'reads']),

  // checkout
  e('web', 'sf.checkout', 'http', 'POST /checkout (Idempotency-Key)', ['checkout']),
  e('sf.checkout', 'redis', 'call', 'load cart', ['checkout']),
  e('sf.checkout', 'pr.total', 'call', 'priceCart()', ['checkout']),
  e('sf.checkout', 'ord.api', 'http', 'POST /orders', ['checkout']),
  e('ord.api', 'pr.total', 'call', 're-price, reject on mismatch', ['checkout']),
  e('ord.api', 'ord.repo', 'call', 'create order', ['checkout']),
  e('ord.repo', 'odb.orders', 'sql', 'INSERT order (same TX)', ['checkout']),
  e('ord.repo', 'odb.outbox', 'sql', 'INSERT OrderCreated (same TX)', ['checkout']),
  e('odb.outbox', 'dbz.orders', 'cdc', 'WAL', ['checkout', 'stock', 'notify']),
  e('dbz.orders', 't.order', 'cdc', 'OrderCreated · OrderCancelled', ['checkout', 'stock', 'notify']),
  e('ord.api', 'wf.saga', 'workflow', 'start CheckoutSaga(order_id)', ['checkout', 'payment', 'stock']),

  // stock
  e('t.order', 'inv.consumer', 'message', 'consumer group inventory', ['stock']),
  e('inv.consumer', 'inv.reserve', 'call', 'reserve / release', ['stock']),
  e('inv.reserve', 'idb.stock', 'sql', 'UPDATE stock, INSERT reservation', ['stock']),
  e('inv.reserve', 't.stock', 'message', 'StockReserved · OutOfStock', ['stock']),
  e('t.stock', 'wf.saga', 'workflow', 'signal: stock result', ['stock']),

  // payment
  e('wf.saga', 'pay.api', 'grpc', 'Authorize(order_id, amount)', ['payment']),
  e('pay.api', 'pay.psp', 'call', 'authorize', ['payment']),
  e('pay.psp', 'ext.psp', 'http', 'POST /payments', ['payment']),
  e('ext.psp', 'pay.hook', 'http', 'webhook: captured / failed', ['payment']),
  e('pay.hook', 't.payment', 'message', 'PaymentCaptured · PaymentFailed', ['payment', 'notify']),
  e('t.payment', 'ord.worker', 'message', 'consumer group orders', ['payment']),
  e('ord.worker', 'ord.repo', 'call', 'set status (version-guarded)', ['payment']),
  e('ord.repo', 'odb.orders', 'sql', 'UPDATE status', ['payment']),
  e('wf.saga', 'ord.api', 'http', 'cancel on failure (compensation)', ['payment', 'stock']),

  // notifications
  e('t.order', 'notif.consumer', 'message', 'OrderCreated', ['notify']),
  e('t.payment', 'notif.consumer', 'message', 'PaymentCaptured · PaymentFailed', ['notify']),
  e('notif.consumer', 'notif.tpl', 'call', 'render', ['notify']),
  e('notif.tpl', 'ext.email', 'http', 'send', ['notify']),

  // search
  e('admin', 'cdb.products', 'sql', 'edit catalog', ['search']),
  e('cdb.products', 'dbz.catalog', 'cdc', 'WAL', ['search']),
  e('dbz.catalog', 't.catalog', 'cdc', 'ProductChanged', ['search']),
  e('t.catalog', 'indexer', 'message', 'consumer group indexer', ['search']),
  e('indexer', 'cdb.products', 'sql', 'read full product', ['search']),
  e('indexer', 'es', 'http', 'PUT /products/_doc/{id}', ['search']),

  // nightly
  e('wf.sched', 'wf.reconcile', 'workflow', 'cron 0 2 * * *', ['nightly']),
  e('wf.reconcile', 'ext.psp', 'http', 'GET settlement report', ['nightly']),
  e('wf.reconcile', 'odb.orders', 'sql', 'compare PAID orders', ['nightly']),
  e('wf.reconcile', 'pay.api', 'grpc', 'Refund orphaned captures', ['nightly']),
  e('admin', 'pay.api', 'grpc', 'Refund'),
];
