import { buildLesson } from '../../worker/generate';
import { lessonById } from '../../tutorial/lessons';
import { useGame } from '../store';

/** Build a lesson's world and open it. */
export async function loadLesson(id: string, onProgress: (text: string | null, pct?: number) => void): Promise<void> {
  try {
    onProgress('Finding you a job', 0);
    const world = await buildLesson(id, (step, pct) => onProgress(step, pct));
    useGame.getState().setWorld(world, `Lesson: ${lessonById(id)!.title}`, null);
  } catch (e) {
    onProgress(`The lesson could not be built: ${e instanceof Error ? e.message : String(e)}`);
  }
}
