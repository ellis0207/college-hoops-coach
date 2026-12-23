import type { World, WorldOptionsState } from '../core/types';

type OnProgress = (step: string, pct: number) => void;
/** Choices made on the main menu that shape the world itself. */
export interface WorldSetup { options?: WorldOptionsState; challenge?: string }

function run(worker: Worker, message: unknown, onProgress: OnProgress): Promise<World> {
  return new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress(msg.step, msg.pct);
      else if (msg.type === 'done') { worker.terminate(); resolve(msg.world as World); }
      else if (msg.type === 'error') { worker.terminate(); reject(new Error(msg.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage(message);
  });
}

export const generateWorldInWorker = (seed: string, randomness: number, onProgress: OnProgress, setup: WorldSetup = {}): Promise<World> =>
  run(new Worker(new URL('./worldWorker.ts', import.meta.url), { type: 'module' }), { seed, randomness, setup }, onProgress);

export const buildLesson = (id: string, onProgress: OnProgress): Promise<World> =>
  run(new Worker(new URL('./tutorialWorker.ts', import.meta.url), { type: 'module' }), { id }, onProgress);
