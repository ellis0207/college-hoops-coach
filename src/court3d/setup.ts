import type { World } from '../core/types';
import { hashString } from '../core/rng';
import { attendance } from '../career/dept';
import { courtFor, logoFor, uniformsFor } from '../data/branding';
import { gameById } from '../season/tourneys';
import type { LiveView } from '../sim/types';
import type { Kit } from './paint';
import type { Person, SceneSetup } from './scene';

/** Everything the 3D arena needs to know about a game, read from the world. Nothing here changes the world. */
export function sceneSetup(world: World, v: LiveView, gameId: number | null, quality: SceneSetup['quality']): SceneSetup {
  const hs = world.schools[v.home.id];
  const as = world.schools[v.away.id];
  const ht = world.teams[v.home.id];
  const g = gameId !== null && world.seasonState ? gameById(world.seasonState, gameId) : undefined;
  const people: Record<string, Person> = {};
  for (const side of [v.home, v.away]) for (const lp of side.players) {
    const p = world.players[lp.id];
    if (p) people[lp.id] = { face: p.face, h: p.heightIn / 12, bulk: Math.min(1, Math.max(0, (p.weightLb / p.heightIn - 2.35) / 0.95)), number: lp.jersey, name: p.lastName };
  }
  const word = (n: string, nick: string) => (n.length <= 12 ? n : nick).toUpperCase();
  const kit = (s: typeof hs, i: number): Kit => { const u = uniformsFor(s)[i]; return { jersey: u.jersey, trim: u.trim, numbers: u.numbers, word: word(s.short, s.nickname) }; };
  const neutral = v.neutral;
  const court = courtFor(hs);
  const event = g?.tourneyId ? world.seasonState?.tourneys[g.tourneyId]?.name : undefined;
  const conf = world.conferences[ht.conferenceId]?.short ?? '';
  // A neutral floor belongs to the event, not to either school.
  const floor = neutral
    ? { wood: 'natural' as const, woodColor: '#D9A066', paint: '#1C2F5E', border: '#1C2F5E', centerText: (event ?? 'Neutral court').toUpperCase().slice(0, 22), baselineText: g?.kind === 'ncaa' ? 'MARCH' : 'COLLEGE BASKETBALL', conference: '', primary: '#1C2F5E', secondary: '#FFFFFF', arena: g?.site ?? 'Neutral site' }
    : { ...court, conference: conf.length <= 10 ? conf.toUpperCase() : '', primary: hs.colors.primary, secondary: hs.colors.secondary, arena: hs.arena.name };
  const capacity = neutral ? 18000 : hs.arena.capacity;
  // Exhibitions have no gate, so the building is as full as the fan base usually makes it.
  const fill = g ? (neutral ? 0.45 + (g.kind === 'ncaa' ? 0.4 : 0.1) : Math.min(1, attendance(world, g) / Math.max(1, capacity))) : Math.min(0.97, 0.3 + hs.fanBase * 0.13);
  return {
    floor, logo: neutral ? null : logoFor(hs.id),
    kits: { home: kit(hs, 0), away: kit(as, 1) },
    colors: { home: neutral ? ['#1C2F5E', '#FFFFFF'] : [hs.colors.primary, hs.colors.secondary], away: [as.colors.primary, as.colors.secondary] },
    people,
    coaches: { home: world.coaches[ht.headCoachId]?.face ?? null, away: world.coaches[world.teams[v.away.id].headCoachId]?.face ?? null },
    bench: { home: v.home.players.map((p) => p.id), away: v.away.players.map((p) => p.id) },
    capacity, fill, neutral, titles: hs.history.titles, finalFours: hs.history.finalFours, seed: `${hashString(hs.id)}`, quality,
  };
}
