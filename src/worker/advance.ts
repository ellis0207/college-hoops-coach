import type { World } from '../core/types';
import { advance, skipTarget, type AdvanceOptions, type AdvanceResult, type SkipKind } from '../season/season';
import { hourIndex } from '../season/calendar';

export interface SkipOutcome { world: World; result: AdvanceResult }

/** Short skips run right here; longer ones go to a worker so the screen keeps moving. */
export function runSkip(world: World, kind: SkipKind, onProgress: (label: string, pct: number) => void, ignore?: AdvanceOptions['ignore']): Promise<SkipOutcome> {
  const target = skipTarget(world, kind);
  const until = target.until;
  // Asking for the next event means every event counts.
  const opts = { ...target.opts, ...(ignore ? { ignore: kind === 'next-event' ? { ...ignore, calendar: false } : ignore } : {}) };
  if (kind === 'hour') return Promise.resolve({ world, result: advance(world, until, opts) });
  return runUntil(world, until, opts, onProgress);
}

/** Move the clock to an absolute hour (used to reach a game's tip). */
export function runUntil(world: World, until: number, opts: AdvanceOptions, onProgress: (label: string, pct: number) => void): Promise<SkipOutcome> {
  if (until - hourIndex(world.date) <= 2) return Promise.resolve({ world, result: advance(world, until, opts) });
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
