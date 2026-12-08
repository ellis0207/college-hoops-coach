import type { World } from '../core/types';
import { advance, skipTarget, type AdvanceResult, type SkipKind } from '../season/season';

export interface SkipOutcome { world: World; result: AdvanceResult }

/** Short skips run right here; longer ones go to a worker so the screen keeps moving. */
export function runSkip(world: World, kind: SkipKind, onProgress: (label: string, pct: number) => void): Promise<SkipOutcome> {
  const { until, opts } = skipTarget(world, kind);
  if (kind === 'hour') return Promise.resolve({ world, result: advance(world, until, opts) });
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./seasonWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress(msg.label, msg.pct);
      else if (msg.type === 'done') { worker.terminate(); resolve({ world: msg.world as World, result: msg.result }); }
      else if (msg.type === 'error') { worker.terminate(); reject(new Error(msg.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage({ world, until, opts });
  });
}
