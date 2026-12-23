import type { CSSProperties } from 'react';
import type { World } from '../core/types';
import type { Route } from './store';
import { contrast, mix, readableOn } from './bits';

/** Whose page this is, if it belongs to one school. */
function pageTeam(w: World, r: Route): string | null {
  if (r.page === 'team') return r.id;
  if (r.page === 'player') return w.players[r.id]?.teamId ?? null;
  if (r.page === 'coach') return w.coaches[r.id]?.teamId ?? null;
  return null;
}

/** School colors in the menus (15.09): yours on the rail, and whichever school you are looking at on the page. */
export function teamTheme(w: World, route: Route): CSSProperties | undefined {
  const mine = w.seasonState?.followTeamId;
  const vars: Record<string, string> = {};
  const school = mine ? w.schools[mine] : undefined;
  if (school) {
    // White text has to read on the rail, so light colors get darkened.
    let rail = school.colors.primary;
    for (let i = 0; i < 6 && contrast(rail, '#FFFFFF') < 6; i++) rail = mix(rail, '#10131C', 0.3);
    const accent = contrast(rail, school.colors.secondary) >= 2.6 ? school.colors.secondary : '#FFFFFF';
    vars['--rail'] = rail;
    vars['--rail-accent'] = accent;
    vars['--rail-on-accent'] = readableOn(accent);
  }
  const at = pageTeam(w, route) ?? mine;
  const s = at ? w.schools[at] : undefined;
  if (s) { vars['--page-team'] = s.colors.primary; vars['--page-team-2'] = s.colors.secondary; }
  return Object.keys(vars).length ? (vars as CSSProperties) : undefined;
}
