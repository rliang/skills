import ELK from 'elkjs/lib/elk-api.js';
import type { ElkNode } from 'elkjs/lib/elk-api';
import type { LayoutEngine } from './graph';

/** The ELK worker on the CDN, set by build.mjs from the locked elkjs version. */
declare const __ELK_WORKER_URL__: string;

/**
 * Round-robins layout calls over a few ELK web workers so variants run in parallel off the UI thread.
 * Each worker is a same-origin Blob that importScripts() the CDN worker: browsers refuse
 * `new Worker(<cross-origin URL>)`, but a Blob worker may load scripts from anywhere.
 */
export function createWorkerPool(size = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1))): LayoutEngine {
  const src = `importScripts(${JSON.stringify(__ELK_WORKER_URL__)});`;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const elks = Array.from({ length: size }, () => new ELK({ workerFactory: () => new Worker(url) }));
  let next = 0;
  return {
    layout: (graph: ElkNode) => elks[next++ % elks.length].layout(graph),
  };
}
