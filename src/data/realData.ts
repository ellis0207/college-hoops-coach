import type { ConferenceData, Level, RealCoachData, SchoolData } from '../core/types';
import { parsePsv } from './csv';
import d1Conferences from '../../data/real/d1/conferences.csv?raw';
import d1Schools from '../../data/real/d1/schools.csv?raw';
import d1Coaches from '../../data/real/d1/coaches.csv?raw';
import d2Conferences from '../../data/real/d2/conferences.csv?raw';
import d2Schools from '../../data/real/d2/schools.csv?raw';
import d3Conferences from '../../data/real/d3/conferences.csv?raw';
import d3Schools from '../../data/real/d3/schools.csv?raw';
import naiaConferences from '../../data/real/naia/conferences.csv?raw';
import naiaSchools from '../../data/real/naia/schools.csv?raw';
import jucoConferences from '../../data/real/juco/conferences.csv?raw';
import jucoSchools from '../../data/real/juco/schools.csv?raw';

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

const LEVEL_FILES: Record<Level, { conferences: string; schools: string; coaches?: string }> = {
  D1: { conferences: d1Conferences, schools: d1Schools, coaches: d1Coaches },
  D2: { conferences: d2Conferences, schools: d2Schools },
  D3: { conferences: d3Conferences, schools: d3Schools },
  NAIA: { conferences: naiaConferences, schools: naiaSchools },
  JUCO: { conferences: jucoConferences, schools: jucoSchools },
};

export const ALL_LEVELS: Level[] = ['D1', 'D2', 'D3', 'NAIA', 'JUCO'];

/** Load real data for the given levels (all five by default). Only D-I has real head coaches. */
export function loadRealData(levels: Level[] = ALL_LEVELS): RealDataSet {
  const out: RealDataSet = { conferences: [], schools: [], coaches: [] };
  for (const lv of levels) {
    const f = LEVEL_FILES[lv];
    out.conferences.push(...parseConferences(f.conferences));
    out.schools.push(...parseSchools(f.schools));
    if (f.coaches) out.coaches.push(...parseCoaches(f.coaches));
  }
  return out;
}
