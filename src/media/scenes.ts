import type { PendingScene, World } from '../core/types';
import { Rng } from '../core/rng';
import type { SceneOption } from '../career/scenes';
import { answerGrade, answerNotice, gradeScene, noticeScene } from '../league/ncaa';
import { answerSeries, seriesScene } from './bonds';
import { answerStorm, answerStory, stormScene, storyScene } from './stories';

/** Meetings that come from the wider world. The career code hands over any kind that starts with "x-". */
export function buildWorldScene(world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  switch (p.kind) {
    case 'x-ncaa-notice': return noticeScene(world, p);
    case 'x-grade-fix': return gradeScene(world, p);
    case 'x-series': return seriesScene(world, p);
    case 'x-storm': return stormScene(world, p);
    default: return storyScene(world, p);
  }
}
export function answerWorldScene(world: World, p: PendingScene, id: string, rng: Rng): string {
  switch (p.kind) {
    case 'x-ncaa-notice': return answerNotice(world, p, id, rng);
    case 'x-grade-fix': return answerGrade(world, p, id);
    case 'x-series': return answerSeries(world, p, id);
    case 'x-storm': return answerStorm(world, p, id, rng);
    default: return answerStory(world, p, id);
  }
}
/** What happens when you never take the meeting. */
export const quietAnswer: Record<string, string> = { 'x-ncaa-notice': 'fight', 'x-grade-fix': 'no', 'x-series': 'no', 'x-storm': 'quiet' };
