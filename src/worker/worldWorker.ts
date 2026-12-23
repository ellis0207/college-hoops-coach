/// <reference lib="webworker" />
import { generateWorld } from '../gen/world';
import { openChallenge } from '../career/feats';
import type { WorldSetup } from './generate';
import { ensureSeason } from '../season/season';

/** Builds a world off the main thread so the screen stays responsive. */
self.onmessage = (e: MessageEvent<{ seed: string; randomness: number; setup?: WorldSetup }>) => {
  try {
    const world = generateWorld({
      seed: e.data.seed,
      randomness: e.data.randomness,
      options: e.data.setup?.options,
      onProgress: (step, pct) => self.postMessage({ type: 'progress', step, pct }),
    });
    self.postMessage({ type: 'progress', step: 'Drawing up the schedules', pct: 0.97 });
    ensureSeason(world);
    if (e.data.setup?.challenge) openChallenge(world, e.data.setup.challenge);
    self.postMessage({ type: 'done', world });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
