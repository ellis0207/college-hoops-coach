import { logoFor } from '../data/branding';
import type { Coach, Player, SchoolData } from '../core/types';
import { Face } from './Face';
import { usePrefs } from './prefs';
import { useGame } from './store';

export function TeamBadge({ school, size = 36 }: { school: SchoolData; size?: number }) {
  const letters = school.short.replace(/[^A-Za-z&]/g, ' ').split(/\s+/).filter(Boolean);
  const mono = letters.length > 1 ? letters.map((w) => w[0]).join('').slice(0, 3) : school.short.slice(0, 3);
  const logo = logoFor(school.id);
  if (logo) return <img className="badge badge-logo" src={logo} width={size} height={size} alt="" />;
  return (
    <span
      className="badge"
      style={{ width: size, height: size, background: school.colors.primary, color: readableOn(school.colors.primary, school.colors.secondary), fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {mono.toUpperCase()}
    </span>
  );
}

export function Stars({ n }: { n: number }) {
  if (n === 0) return <span className="stars stars-none">unrated</span>;
  return <span className="stars" aria-label={`${n} star`}>{'★'.repeat(n)}<span className="stars-off">{'★'.repeat(5 - n)}</span></span>;
}

export function TeamLink({ id }: { id: string }) {
  const { world, go } = useGame();
  const s = world!.schools[id];
  if (!s) return <span>{id}</span>;
  return <button className="link" onClick={() => go({ page: 'team', id })}>{s.short}</button>;
}

const channels = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const luminance = (hex: string) => {
  const c = channels(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
export const mix = (a: string, b: string, k: number) => { const [p, q] = [channels(a), channels(b)]; return `#${p.map((v, i) => Math.round(v + (q[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; };

/** Pick secondary color for text if it contrasts, else white or black. */
export function readableOn(bg: string, preferred?: string): string {
  if (preferred && /^#[0-9a-f]{6}$/i.test(preferred) && contrast(bg, preferred) >= 3.2) return preferred;
  return contrast(bg, '#FFFFFF') >= contrast(bg, '#111418') ? '#FFFFFF' : '#111418';
}

/** A small face beside a name in a table (15.10). Can be turned off in Settings. */
export function RowFace({ p, size = 28 }: { p: Player | Coach | undefined; size?: number }) {
  const on = usePrefs((x) => x.faces);
  const world = useGame((s) => s.world);
  if (!on || !p) return null;
  return <Face of={'role' in p ? p : undefined} face={p.face} size={size} jersey={p.teamId ? world!.schools[p.teamId]?.colors.primary : undefined} />;
}

export const money = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n / 1000)}K`);
