import type { World } from '../core/types';
import { dayKey } from '../season/calendar';
import { apRank } from '../season/ratings';
import { recordOf } from '../season/standings';
import { STAT_KEYS } from '../season/stats';
import { playerRates } from '../season/analytics';

/** Data export (14.08): what a stats site would have. Nothing hidden goes in these files. */

type Cell = string | number | null | undefined;
/** One field. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (head: string[], rows: Cell[][]): string => [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const label = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
const S = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i])) as Record<(typeof STAT_KEYS)[number], number>;
const per = (n: number, d: number) => (d ? Math.round((n / d) * 10) / 10 : 0);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

const more = (w: World, teamId: string, id: string): Cell[] => { const r = playerRates(w.seasonState!, teamId, id); return r ? [r.efg, r.ts, r.usage].map((x) => Math.round(x * 1000) / 10) : [null, null, null]; };

export interface ExportKind { id: string; label: string; text: string; build: (w: World) => string }

export const EXPORTS: ExportKind[] = [
  {
    id: 'players', label: 'Player stats', text: 'Every player who has played this season, at every level.',
    build: (w) => toCsv(
      ['Player', 'Team', 'Level', 'Conference', 'Class', 'Position', 'Height (in)', 'Games', 'Starts', 'Minutes', 'Points', 'PPG', 'RPG', 'APG', 'SPG', 'BPG', 'TOPG', 'FGM', 'FGA', 'FG%', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TOV', 'PF', '+/-', 'eFG%', 'TS%', 'Usage%'],
      Object.entries(w.seasonState?.playerStats ?? {}).flatMap(([id, l]): Cell[][] => {
        const p = w.players[id];
        const t = p?.teamId ? w.teams[p.teamId] : undefined;
        if (!p || !t || !l[S.gp]) return [];
        const g = l[S.gp];
        return [[`${p.firstName} ${p.lastName}`, w.schools[t.schoolId].short, t.level, w.conferences[t.conferenceId]?.short, p.classYear, p.position, p.heightIn, g, l[S.gs], Math.round(l[S.sec] / 60), l[S.pts],
          per(l[S.pts], g), per(l[S.oreb] + l[S.dreb], g), per(l[S.ast], g), per(l[S.stl], g), per(l[S.blk], g), per(l[S.tov], g),
          l[S.fgm], l[S.fga], pct(l[S.fgm], l[S.fga]), l[S.tpm], l[S.tpa], pct(l[S.tpm], l[S.tpa]), l[S.ftm], l[S.fta], pct(l[S.ftm], l[S.fta]), l[S.oreb], l[S.dreb], l[S.ast], l[S.stl], l[S.blk], l[S.tov], l[S.pf], l[S.pm] ?? null, ...more(w, t.id, id)]];
      }).sort((a, b) => Number(b[11]) - Number(a[11])),
    ),
  },
  {
    id: 'teams', label: 'Standings', text: 'Records, league records, AP and NET rank for every team.',
    build: (w) => {
      const st = w.seasonState!;
      const pts: Record<string, [number, number]> = {};
      for (const g of st.games) if (g.result) { const add = (id: string, f: number, a: number) => { const x = (pts[id] ??= [0, 0]); x[0] += f; x[1] += a; }; add(g.homeId, g.result.hs, g.result.as); add(g.awayId, g.result.as, g.result.hs); }
      return toCsv(['Team', 'Nickname', 'Level', 'Conference', 'Coach', 'Wins', 'Losses', 'Conf wins', 'Conf losses', 'Points per game', 'Points allowed', 'AP rank', 'NET rank'],
        Object.values(w.teams).map((t) => {
          const r = recordOf(st, t.id);
          const c = w.coaches[t.headCoachId];
          const n = r.w + r.l;
          return [w.schools[t.schoolId].short, w.schools[t.schoolId].nickname, t.level, w.conferences[t.conferenceId]?.short, c ? `${c.firstName} ${c.lastName}` : '', r.w, r.l, r.cw, r.cl, per(pts[t.id]?.[0] ?? 0, n), per(pts[t.id]?.[1] ?? 0, n), apRank(st, t.id), st.netRank[t.id]] as Cell[];
        }).sort((a, b) => String(a[2]).localeCompare(String(b[2])) || String(a[3]).localeCompare(String(b[3])) || Number(b[7]) - Number(a[7])));
    },
  },
  {
    id: 'games', label: 'Schedule and results', text: 'Every game on this season\'s schedule, with scores for the ones that are over.',
    build: (w) => {
      const st = w.seasonState!;
      const nm = (id: string) => (id ? w.schools[id]?.short ?? id : 'To be decided');
      return toCsv(['Date', 'Away', 'Away score', 'Home', 'Home score', 'Overtimes', 'Neutral site', 'Event', 'TV'],
        [...st.games].sort((a, b) => a.day.localeCompare(b.day) || a.hour - b.hour).map((g) => [g.day, nm(g.awayId), g.result?.as, nm(g.homeId), g.result?.hs, g.result ? g.result.ot : null, g.neutral ? 'Yes' : 'No', g.tourneyId ? st.tourneys[g.tourneyId]?.name : g.kind === 'conf' ? 'Conference' : g.kind === 'nonconf' ? 'Non-conference' : g.kind, g.tv]));
    },
  },
  {
    id: 'history', label: 'Season history', text: 'Champions and Final Fours for every finished season.',
    build: (w) => {
      const nm = (id?: string) => (id ? w.schools[id]?.short ?? id : '');
      return toCsv(['Season', 'NCAA champion', 'Runner-up', 'Final Four', 'NIT', 'Final AP No. 1', 'Division II', 'Division III', 'NAIA', 'Junior college'],
        (w.history ?? []).map((h) => [label(h.season), nm(h.champion), nm(h.runnerUp), (h.finalFour ?? []).map(nm).join('; '), nm(h.nit), nm(h.apNo1), nm(h.levelChamps.D2), nm(h.levelChamps.D3), nm(h.levelChamps.NAIA), nm(h.levelChamps.JUCO)]));
    },
  },
  {
    id: 'career', label: 'Your career', text: 'Your seasons, one line each.',
    build: (w) => toCsv(['Season', 'School', 'Wins', 'Losses', 'Conf wins', 'Conf losses', 'Finish', 'AP', 'Postseason', 'League title', 'Conference tournament title', 'National title', 'Players drafted', 'Salary'],
      (w.career?.user?.seasons ?? []).map((s) => [`${label(s.season)}${s.partial ? ' (part)' : ''}`, w.schools[s.teamId]?.short, s.w, s.l, s.cw, s.cl, s.place || null, s.ap, s.post, s.confTitle ? 'Yes' : '', s.confTourney ? 'Yes' : '', s.title ? 'Yes' : '', s.drafted, s.salary])),
  },
];

export const exportName = (w: World, id: string) => `college-hoops-${id}-${dayKey(w.date)}.csv`;
