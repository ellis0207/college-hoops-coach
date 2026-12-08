import type { World } from '../core/types';

export function generateWorldInWorker(
  seed: string,
  randomness: number,
  onProgress: (step: string, pct: number) => void,
): Promise<World> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worldWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress(msg.step, msg.pct);
      else if (msg.type === 'done') { worker.terminate(); resolve(msg.world as World); }
      else if (msg.type === 'error') { worker.terminate(); reject(new Error(msg.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage({ seed, randomness });
  });
}
