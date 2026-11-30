export type NodeKind =
  | 'client'
  | 'app'
  | 'component'
  | 'lib'
  | 'db'
  | 'table'
  | 'bus'
  | 'topic'
  | 'cdc'
  | 'orchestrator'
  | 'workflow'
  | 'activity'
  | 'external'
  | 'tool';

/** Transport of an edge. `message`: a broker or queue (Kafka, Pulsar, SQS, RabbitMQ…); `workflow`: an orchestrator
 * (Temporal, Airflow, Step Functions…) starting or scheduling work; `cdc`: change-data capture. */
export type EdgeKind = 'http' | 'grpc' | 'message' | 'cdc' | 'sql' | 'workflow' | 'call' | 'devtime';

/** What a diff or proposal does to a node or edge; leave unset for the unchanged context. */
export type Change = 'added' | 'removed' | 'changed';

export const CHANGES: Record<Change, { label: string; mark: string }> = {
  added: { label: 'added', mark: '+' },
  removed: { label: 'removed', mark: '−' },
  changed: { label: 'changed', mark: '~' },
};

export interface GNode {
  id: string;
  label: string;
  kind: NodeKind;
  parent?: string;
  /** short subtitle shown on the card (language, sub type, …) */
  sub?: string;
  desc?: string;
  path?: string;
  change?: Change;
  /** for a group: start ungrouped (no box; its children sit at its parent's level) */
  ungrouped?: boolean;
  /** start hidden: left out of the graph, with the paths through it reconnected around it */
  hidden?: boolean;
}

export interface GEdge {
  from: string;
  to: string;
  label: string;
  kind: EdgeKind;
  flows?: string[];
  change?: Change;
  /** set on a shortcut made around hidden nodes: the real edges it stands for, in order */
  via?: GEdge[];
}

export interface Flow {
  id: string;
  label: string;
  color: string;
  desc: string;
}

export const NODE_KINDS: Record<NodeKind, { label: string; color: string }> = {
  client: { label: 'client', color: '#475569' },
  app: { label: 'app', color: '#1d4ed8' },
  component: { label: 'component', color: '#0e7490' },
  lib: { label: 'library', color: '#64748b' },
  db: { label: 'database', color: '#047857' },
  table: { label: 'table', color: '#059669' },
  bus: { label: 'bus', color: '#b45309' },
  topic: { label: 'topic', color: '#d97706' },
  cdc: { label: 'CDC', color: '#7e22ce' },
  orchestrator: { label: 'orchestrator', color: '#be185d' },
  workflow: { label: 'workflow', color: '#db2777' },
  activity: { label: 'activity', color: '#9d174d' },
  external: { label: 'external', color: '#6b7280' },
  tool: { label: 'tooling', color: '#a16207' },
};

export const EDGE_KINDS: Record<EdgeKind, { label: string; color: string; defaultOn: boolean }> = {
  http: { label: 'HTTP', color: '#2563eb', defaultOn: true },
  grpc: { label: 'gRPC', color: '#0891b2', defaultOn: true },
  message: { label: 'messaging', color: '#d97706', defaultOn: true },
  cdc: { label: 'CDC', color: '#9333ea', defaultOn: true },
  sql: { label: 'SQL', color: '#059669', defaultOn: true },
  workflow: { label: 'workflow', color: '#db2777', defaultOn: true },
  call: { label: 'in-process call', color: '#64748b', defaultOn: true },
  devtime: { label: 'dev-time (codegen, fixtures)', color: '#a8a29e', defaultOn: false },
};
