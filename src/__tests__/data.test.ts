import { describe, expect, it } from 'vitest';
import { loadRealData } from '../data/realData';

describe('real data', () => {
  const d = loadRealData();
  it('has every 2026-27 D-I program in a known conference', () => {
    expect(d.schools.length).toBe(365);
    const confs = new Set(d.conferences.map((c) => c.id));
    for (const s of d.schools) expect(confs.has(s.conferenceId), s.id).toBe(true);
  });
  it('has unique ids and sane values', () => {
    expect(new Set(d.schools.map((s) => s.id)).size).toBe(d.schools.length);
    for (const s of d.schools) {
      expect(s.colors.primary, s.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(s.arena.capacity, s.id).toBeGreaterThan(500);
      expect(s.prestige, s.id).toBeGreaterThanOrEqual(0);
      expect(s.prestige, s.id).toBeLessThanOrEqual(100);
      expect(Math.abs(s.lat), s.id).toBeGreaterThan(15);
    }
  });
  it('has one real head coach per school', () => {
    expect(d.coaches.length).toBe(d.schools.length);
    const ids = new Set(d.schools.map((s) => s.id));
    for (const c of d.coaches) expect(ids.has(c.schoolId), c.schoolId).toBe(true);
  });
});
