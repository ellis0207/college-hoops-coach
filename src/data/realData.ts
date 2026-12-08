import type { ConferenceData, Level, RealCoachData, SchoolData } from '../core/types';
import { parsePsv } from './csv';
import d1Conferences from '../../data/real/d1/conferences.csv?raw';
import d1Schools from '../../data/real/d1/schools.csv?raw';
import d1Coaches from '../../data/real/d1/coaches.csv?raw';

/**
 * Real-world data sets, one per level. To strip real data from the game (principle 8),
 * replace these CSV files; no code names a specific school or coach.
 */
export interface RealDataSet {
  conferences: ConferenceData[];
  schools: SchoolData[];
  coaches: RealCoachData[];
}

const num = (s: string) => (s === '' ? 0 : Number(s));

export function parseConferences(text: string): ConferenceData[] {
  return parsePsv(text).map((r) => ({
    id: r.id,
    name: r.name,
    short: r.short,
    level: r.level as Level,
    tier: r.tier as ConferenceData['tier'],
    tourneyFormat: r.tourneyFormat,
    autoBid: r.autoBid === 'yes',
    mediaDeal: r.mediaDeal,
  }));
}

export function parseSchools(text: string): SchoolData[] {
  return parsePsv(text).map((r) => ({
    id: r.id,
    name: r.name,
    short: r.short,
    nickname: r.nickname,
    conferenceId: r.conf,
    city: r.city,
    state: r.state,
    lat: num(r.lat),
    lon: num(r.lon),
    type: r.type as 'public' | 'private',
    religion: r.religion,
    enrollment: num(r.enroll),
    academics: num(r.acad),
    colors: { primary: r.primary, secondary: r.secondary },
    arena: { name: r.arena, capacity: num(r.capacity), altitudeFt: num(r.altFt) },
    prestige: num(r.prestige),
    fanBase: num(r.fan),
    basketballPriority: num(r.bbPri),
    history: { ncaaAppearances: num(r.ncaa), finalFours: num(r.ff), titles: num(r.titles) },
  }));
}

export function parseCoaches(text: string): RealCoachData[] {
  return parsePsv(text).map((r) => ({
    schoolId: r.schoolId,
    name: r.name,
    birthYear: r.birthYear ? Number(r.birthYear) : undefined,
    almaMater: r.almaMater || undefined,
    tier: num(r.tier) || 1,
  }));
}

export function loadRealData(): RealDataSet {
  return {
    conferences: parseConferences(d1Conferences),
    schools: parseSchools(d1Schools),
    coaches: parseCoaches(d1Coaches),
  };
}
