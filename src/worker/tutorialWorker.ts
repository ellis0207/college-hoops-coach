/// <reference lib="webworker" />
import { generateWorld } from '../gen/world';
import { stageLesson } from '../tutorial/lessons';

/** Builds a lesson: a fresh world, a job, and the clock moved to the right day. */
self.onmessage = (e: MessageEvent<{ id: string }>) => {
  try {
    const world = generateWorld({ seed: 'tutorial', onProgress: (step, pct) => self.postMessage({ type: 'progress', step, pct: pct * 0.3 }) });
    let last = 0;
    stageLesson(world, e.data.id, (label, pct) => {
      const now = performance.now();
      if (now - last > 120) { last = now; self.postMessage({ type: 'progress', step: `Playing ahead: ${label}`, pct: 0.3 + pct * 0.7 }); }
    });
    self.postMessage({ type: 'done', world });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
