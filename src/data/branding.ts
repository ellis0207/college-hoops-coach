import type { Level, SchoolData } from '../core/types';
import { hashString } from '../core/rng';

/**
 * School branding beyond colors (mechanics 1.02, 1.03): uniforms, court design, arena atmosphere,
 * and optional logo files. Uniforms and courts are derived from school colors unless a data file
 * overrides them later; logos come only from files in data/real/logos/ (none ship by default).
 */

const logoFiles = import.meta.glob('../../data/real/logos/*.{svg,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const LOGOS: Record<string, string> = Object.fromEntries(
  Object.entries(logoFiles).map(([path, url]) => [path.replace(/^.*\//, '').replace(/\.(svg|png)$/, ''), url]),
);

export function logoFor(schoolId: string): string | null {
  return LOGOS[schoolId] ?? null;
}

export interface Uniform {
  name: 'Home' | 'Away' | 'Alternate';
  jersey: string;
  trim: string;
  numbers: string;
}

const BLACK = '#111418';
const WHITE = '#FFFFFF';

export function uniformsFor(s: SchoolData): Uniform[] {
  const { primary, secondary } = s.colors;
  const h = hashString(s.id);
  const altJersey = h % 3 === 0 ? BLACK : h % 3 === 1 ? secondary : shade(primary, -0.35);
  return [
    { name: 'Home', jersey: WHITE, trim: primary, numbers: primary },
    { name: 'Away', jersey: primary, trim: secondary, numbers: secondary.toUpperCase() === primary.toUpperCase() ? WHITE : secondary },
    { name: 'Alternate', jersey: altJersey, trim: primary === altJersey ? secondary : primary, numbers: WHITE },
  ];
}

export interface CourtDesign {
  wood: 'blonde' | 'natural' | 'honey' | 'dark';
  woodColor: string;
  paint: string;
  /** Out-of-bounds border: school color or plain wood. */
  border: string;
  centerText: string;
  baselineText: string;
}

const WOODS: { wood: CourtDesign['wood']; color: string }[] = [
  { wood: 'blonde', color: '#E8C79A' },
  { wood: 'natural', color: '#D9A066' },
  { wood: 'honey', color: '#C98A4B' },
  { wood: 'dark', color: '#8E5A34' },
];

export function courtFor(s: SchoolData): CourtDesign {
  const h = hashString(`court:${s.id}`);
  const w = WOODS[h % WOODS.length];
  const paintPrimary = (h >> 4) % 4 !== 0;
  return {
    wood: w.wood,
    woodColor: w.color,
    paint: paintPrimary ? s.colors.primary : s.colors.secondary,
    border: (h >> 8) % 3 === 0 ? w.color : s.colors.primary,
    centerText: s.short.length <= 10 ? s.short.toUpperCase() : s.nickname.toUpperCase(),
    baselineText: s.nickname.toUpperCase(),
  };
}

/** Typical atmosphere in words (hidden numbers stay hidden). */
export function describeAtmosphere(s: SchoolData, level: Level): string {
  const cap = s.arena.capacity;
  const fans = s.fanBase;
  const big = level === 'D1' ? cap >= 15000 : cap >= 4000;
  const small = level === 'D1' ? cap < 5000 : cap < 1500;
  if (fans >= 5 && big) return 'One of the loudest buildings in the sport. Opponents talk about it for years.';
  if (fans >= 4 && small) return 'A cramped, rowdy gym where the students are right on top of the floor.';
  if (fans >= 4) return 'A loud, full house on big nights, and a tough place to play.';
  if (fans === 3) return big ? 'A big arena that fills up for rivals but has empty sections in December.' : 'A friendly crowd that gets going when the team gives it something.';
  if (small) return 'A quiet gym. Parents, classmates and a few regulars.';
  return 'Plenty of open seats most nights. Home court is worth less here than it should be.';
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.max(0, Math.min(255, v + v * amt))));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
