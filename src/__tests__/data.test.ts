import { describe, expect, it } from 'vitest';
import { loadRealData } from '../data/realData';

describe('real data', () => {
  const d = loadRealData();
  const levelOf = new Map(d.conferences.map((c) => [c.id, c.level]));
  const count = (lv: string) => d.schools.filter((s) => levelOf.get(s.conferenceId) === lv).length;
  it('has every 2026-27 program in a known conference at every level', () => {
    expect(count('D1')).toBe(365);
    expect(count('D2')).toBe(295);
    expect(count('D3')).toBe(404);
    expect(count('NAIA')).toBe(225);
    expect(count('JUCO')).toBe(241);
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
  it('has one real head coach per D-I school', () => {
    expect(d.coaches.length).toBe(count('D1'));
    const ids = new Set(d.schools.map((s) => s.id));
    for (const c of d.coaches) expect(ids.has(c.schoolId), c.schoolId).toBe(true);
  });
});
