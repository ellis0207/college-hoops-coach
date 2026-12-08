import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { describeAbility, describeCoach, describePersonality, describePotential, describeProgram, describeStrengthsWeaknesses } from '../core/describe';

describe('hidden ratings stay hidden', () => {
  const w = generateWorld({ seed: 'describe', recruitClasses: 1 });
  it('scouting words never contain numbers', () => {
    for (const p of Object.values(w.players).slice(0, 2000)) {
      const sw = describeStrengthsWeaknesses(p);
      const text = [describeAbility(p), describePotential(p), ...describePersonality(p), ...sw.strengths, ...sw.weaknesses].join(' ');
      expect(text).not.toMatch(/\d/);
    }
    for (const t of Object.values(w.teams)) {
      expect(describeProgram(t, w.schools[t.schoolId])).not.toMatch(/\d/);
      expect(describeCoach(w.coaches[t.headCoachId])).not.toMatch(/\d/);
    }
  });
});
