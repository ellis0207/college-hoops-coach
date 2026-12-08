/// <reference lib="webworker" />
import type { World } from '../core/types';
import { advance, type AdvanceOptions } from '../season/season';

/** Runs long skips (days to a whole season) off the main thread. */
self.onmessage = (e: MessageEvent<{ world: World; until: number; opts: Omit<AdvanceOptions, 'onProgress'> }>) => {
  try {
    const { world, until, opts } = e.data;
    let last = 0;
    const result = advance(world, until, {
      ...opts,
      onProgress: (label, pct) => {
        const now = performance.now();
        if (now - last > 120) { last = now; self.postMessage({ type: 'progress', label, pct }); }
      },
    });
    self.postMessage({ type: 'done', world, result });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
