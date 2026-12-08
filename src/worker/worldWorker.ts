/// <reference lib="webworker" />
import { generateWorld } from '../gen/world';
import { ensureSeason } from '../season/season';

/** Builds a world off the main thread so the screen stays responsive. */
self.onmessage = (e: MessageEvent<{ seed: string; randomness: number }>) => {
  try {
    const world = generateWorld({
      seed: e.data.seed,
      randomness: e.data.randomness,
      onProgress: (step, pct) => self.postMessage({ type: 'progress', step, pct }),
    });
    self.postMessage({ type: 'progress', step: 'Drawing up the schedules', pct: 0.97 });
    ensureSeason(world);
    self.postMessage({ type: 'done', world });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
