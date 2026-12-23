import { useEffect, useMemo, useState } from 'react';
import type { Gameplan, PracticePlan, SchedGame, World } from '../../core/types';
import { DEFENSES, OFFENSES, defenseById, offenseById, tempoWords } from '../../sim/systems';
import { PRACTICE_BLOCKS, PRACTICE_DAY_LIMIT, PRACTICE_TEMPLATES, ensureStrategy, familiarityWords, fitWords, practiceMinutes, scoutingReport, systemFit } from '../../coach/strategy';
import { teamGames } from '../../season/standings';
import { hourText, shortDate } from '../../season/calendar';
import { RowFace } from '../bits';
import { useGame } from '../store';
import { LiveButton } from './Live';

/* Strategy hub (Part 6): systems, depth chart, gameplans, practice. For the team you follow. */

type Tab = 'systems' | 'depth' | 'gameplan' | 'practice';

export function StrategyPage({ tab: initial }: { tab?: Tab }) {
  const { world, mutate, go } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const teamId = w.seasonState?.followTeamId ?? null;
  const [tab, setTab] = useState<Tab>(initial ?? 'systems');
  useEffect(() => { if (teamId && !w.teams[teamId].strategy) mutate((x) => { ensureStrategy(x, teamId); }); }, [teamId, w, mutate]);
  if (!teamId) {
    return (
      <div className="page">
        <h1 className="page-title">Strategy</h1>
        <p className="lede">Follow a team from the office first. Its systems, depth chart, gameplans and practices are yours to set.</p>
        <button className="primary" onClick={() => go({ page: 'office' })}>Go to the office</button>
      </div>
    );
  }
  if (!w.teams[teamId].strategy) return null;
  return (
    <div className="page">
      <h1 className="page-title">{w.schools[teamId].short} strategy</h1>
      <div className="level-tabs" role="tablist">
        {([['systems', 'Systems'], ['depth', 'Depth chart'], ['gameplan', 'Gameplan'], ['practice', 'Practice']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'level-tab on' : 'level-tab'} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'systems' && <Systems teamId={teamId} />}
      {tab === 'depth' && <Depth teamId={teamId} />}
      {tab === 'gameplan' && <GameplanTab teamId={teamId} />}
      {tab === 'practice' && <Practice teamId={teamId} />}
    </div>
  );
}

function Systems({ teamId }: { teamId: string }) {
  const { world, mutate } = useGame();
  const w = world!;
  const st = w.teams[teamId].strategy!;
  const fits = useMemo(() => ({
    o: Object.fromEntries(OFFENSES.map((o) => [o.id, systemFit(w, teamId, 'offense', o.id)])),
    d: Object.fromEntries(DEFENSES.map((d) => [d.id, systemFit(w, teamId, 'defense', d.id)])),
  }), [w, teamId]);
  const row = (kind: 'o' | 'd', id: string, name: string, blurb: string, current: boolean) => (
    <tr key={id} className={current ? 'current' : ''}>
      <td><button className="link-plain" onClick={() => mutate(() => { if (kind === 'o') st.offense = id; else st.defense = id; })}><strong>{name}</strong></button>{current && <span className="tag">current</span>}<div className="muted small">{blurb}</div></td>
      <td>{familiarityWords(st.familiarity[id] ?? 0.2)}</td>
      <td>{fitWords(fits[kind][id])}</td>
    </tr>
  );
  return (
    <>
      <p className="prose">Your staff's read on each system: how well the team knows it and how well it suits this roster. Switching costs you sloppy play until the team learns it in practice.</p>
      <label className="ctl-field wide">Tempo: {tempoWords(st.tempo)}
        <input type="range" min={1} max={20} value={st.tempo} onChange={(e) => mutate(() => { st.tempo = Number(e.target.value); })} />
      </label>
      <section className="two-col">
        <div>
          <h2>Offense</h2>
          <table className="table compact"><thead><tr><th>System</th><th>They know it</th><th>Fit</th></tr></thead>
            <tbody>{OFFENSES.map((o) => row('o', o.id, o.name, o.blurb, st.offense === o.id))}</tbody></table>
        </div>
        <div>
          <h2>Defense</h2>
          <table className="table compact"><thead><tr><th>System</th><th>They know it</th><th>Fit</th></tr></thead>
            <tbody>{DEFENSES.map((d) => row('d', d.id, d.name, d.blurb, st.defense === d.id))}</tbody></table>
        </div>
      </section>
    </>
  );
}

function Depth({ teamId }: { teamId: string }) {
  const { world, mutate, go } = useGame();
  const w = world!;
  const st = w.teams[teamId].strategy!;
  const ps = st.depth.map((id) => w.players[id]).filter(Boolean);
  const move = (i: number, d: number) => mutate(() => {
    const j = i + d;
    if (j < 0 || j >= st.depth.length) return;
    [st.depth[i], st.depth[j]] = [st.depth[j], st.depth[i]];
  });
  const role = (i: number) => (i < 5 ? 'Starter' : i === 5 ? 'Sixth man' : i < st.rotation ? 'Rotation' : 'End of bench');
  const opt = (k: number) => (
    <select value={st.options[k] ?? ''} onChange={(e) => mutate(() => { st.options[k] = e.target.value; st.options = st.options.filter(Boolean); })}>
      <option value="">None</option>
      {ps.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
    </select>
  );
  return (
    <>
      <p className="prose">The first five start. Players inside the rotation get regular minutes; the staff still subs for fatigue and fouls.</p>
      <div className="row">
        <label className="ctl-field">Rotation size
          <select value={st.rotation} onChange={(e) => mutate(() => { st.rotation = Number(e.target.value); })}>
            {[7, 8, 9, 10, 11].map((n) => <option key={n} value={n}>{n} players</option>)}
          </select>
        </label>
        <label className="ctl-field">First option{opt(0)}</label>
        <label className="ctl-field">Second option{opt(1)}</label>
        <label className="ctl-field">Third option{opt(2)}</label>
        <label className="ctl-field">Last shot
          <select value={st.lastShot ?? ''} onChange={(e) => mutate(() => { st.lastShot = e.target.value || undefined; })}>
            <option value="">Whoever is open</option>
            {ps.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
          </select>
        </label>
      </div>
      <table className="table compact">
        <thead><tr><th></th><th>Role</th><th>Player</th><th>Pos</th><th>Yr</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {ps.map((p, i) => (
            <tr key={p.id} className={i === 4 || i === st.rotation - 1 ? 'depth-break' : ''}>
              <td className="num muted">{i + 1}</td>
              <td>{role(i)}</td>
              <td><button className="link with-face" onClick={() => go({ page: 'player', id: p.id })}><RowFace p={p} />{p.firstName} {p.lastName}</button></td>
              <td>{p.position}</td>
              <td>{p.classYear}</td>
              <td className="small">{p.injury ? <span className="error">Out: {p.injury.description}</span> : ''}</td>
              <td>
                <button className="ghost tiny" aria-label={`Move ${p.lastName} up`} onClick={() => move(i, -1)} disabled={i === 0}>Up</button>
                <button className="ghost tiny" aria-label={`Move ${p.lastName} down`} onClick={() => move(i, 1)} disabled={i === ps.length - 1}>Down</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function upcoming(w: World, teamId: string): SchedGame[] {
  return teamGames(w.seasonState!, teamId).filter((g) => !g.result && g.homeId && g.awayId).slice(0, 6);
}

function GameplanTab({ teamId }: { teamId: string }) {
  const { world, mutate } = useGame();
  const w = world!;
  const st = w.teams[teamId].strategy!;
  const games = upcoming(w, teamId);
  const [gid, setGid] = useState<number | null>(games[0]?.id ?? null);
  const [presetName, setPresetName] = useState('');
  const g = games.find((x) => x.id === gid) ?? games[0];
  const report = useMemo(() => (g ? scoutingReport(w, w.seasonState!, teamId, g.homeId === teamId ? g.awayId : g.homeId, g.id) : null), [w, g, teamId]);
  if (!g) return <p className="muted">No games left on the schedule.</p>;
  const oppId = g.homeId === teamId ? g.awayId : g.homeId;
  const opp = w.teams[oppId];
  const oppPlayers = opp.playerIds.map((id) => w.players[id]).filter(Boolean);
  const mine = st.depth.map((id) => w.players[id]).filter(Boolean);
  const plan: Gameplan = st.plans[g.id] ?? {};
  const edit = (f: (p: Gameplan) => void) => mutate(() => { const p = (st.plans[g.id] ??= {}); f(p); });
  const film = st.film[g.id] ?? 0;
  const top = [...oppPlayers].sort((a, b) => (w.seasonState!.playerStats[b.id]?.[3] ?? 0) - (w.seasonState!.playerStats[a.id]?.[3] ?? 0) || b.stars - a.stars).slice(0, 6);
  const coachSide = g.homeId === teamId ? 'home' : 'away';
  return (
    <>
      <div className="row">
        <label className="ctl-field">Game
          <select value={g.id} onChange={(e) => setGid(Number(e.target.value))}>
            {games.map((x) => <option key={x.id} value={x.id}>{shortDate(x.day)}: {x.homeId === teamId ? 'vs.' : 'at'} {w.schools[x.homeId === teamId ? x.awayId : x.homeId].short}</option>)}
          </select>
        </label>
        <span className="muted">{shortDate(g.day)}, {hourText(g.hour)}{g.tv ? `, ${g.tv}` : ''}</span>
        <LiveButton gameId={g.id} coach={coachSide} label="Coach this game live" />
      </div>
      <section className="two-col">
        <div>
          <h2>Scouting report</h2>
          {report && <ul className="advice">{report.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
          {report && <><h3>Watch for</h3><ul className="advice">{report.keyPlayers.map((k) => <li key={k.id}>{w.players[k.id] ? `${w.players[k.id].firstName} ${w.players[k.id].lastName}` : 'A key player'}: {k.note}.</li>)}</ul></>}
          <label className="ctl-field wide">Film study: {film === 0 ? 'none yet' : `${film} hour${film > 1 ? 's' : ''}`}
            <input type="range" min={0} max={8} value={film} onChange={(e) => mutate(() => { st.film[g.id] = Number(e.target.value); })} />
          </label>
          <p className="muted small">More film sharpens the report. A good scout needs less of it.</p>
        </div>
        <div>
          <h2>Plan for {w.schools[oppId].short}</h2>
          <label className="ctl-field">Offense
            <select value={plan.offense ?? ''} onChange={(e) => edit((p) => { p.offense = e.target.value || undefined; })}>
              <option value="">Our usual ({offenseById(st.offense).name})</option>
              {OFFENSES.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label className="ctl-field">Defense
            <select value={plan.defense ?? ''} onChange={(e) => edit((p) => { p.defense = e.target.value || undefined; })}>
              <option value="">Our usual ({defenseById(st.defense).name})</option>
              {DEFENSES.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="ctl-field">Tempo: {plan.tempo ? tempoWords(plan.tempo) : 'our usual'}
            <input type="range" min={0} max={20} value={plan.tempo ?? 0} onChange={(e) => edit((p) => { p.tempo = Number(e.target.value) || undefined; })} />
          </label>
          <label className="ctl-field">Feature
            <select value={plan.focus ?? ''} onChange={(e) => edit((p) => { p.focus = e.target.value || undefined; })}>
              <option value="">Our usual options</option>
              {mine.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
            </select>
          </label>
          <label className="ctl-field">Take away
            <select value={plan.deny ?? ''} onChange={(e) => edit((p) => { p.deny = e.target.value || undefined; })}>
              <option value="">Nobody</option>
              {oppPlayers.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
            </select>
          </label>
          <label className="ctl-field">Leave open
            <select value={plan.leaveOpen ?? ''} onChange={(e) => edit((p) => { p.leaveOpen = e.target.value || undefined; })}>
              <option value="">Nobody</option>
              {oppPlayers.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
            </select>
          </label>
          <h3>Matchups</h3>
          <table className="table compact">
            <tbody>
              {top.map((op) => (
                <tr key={op.id}>
                  <td>{op.firstName} {op.lastName} <span className="muted small">{op.position}</span></td>
                  <td>
                    <select aria-label={`Defender on ${op.lastName}`} value={plan.matchups?.[op.id] ?? ''} onChange={(e) => edit((p) => { p.matchups = { ...(p.matchups ?? {}) }; if (e.target.value) p.matchups[op.id] = e.target.value; else delete p.matchups[op.id]; })}>
                      <option value="">By position</option>
                      {mine.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Presets
            kind="gameplan"
            name={presetName}
            setName={setPresetName}
            onSave={() => mutate(() => { st.presets.push({ name: presetName || `Plan ${st.presets.length + 1}`, kind: 'gameplan', gameplan: { offense: plan.offense, defense: plan.defense, tempo: plan.tempo } }); })}
            onLoad={(i) => edit((p) => { Object.assign(p, st.presets[i].gameplan); })}
            teamId={teamId}
          />
        </div>
      </section>
    </>
  );
}

function Presets({ kind, name, setName, onSave, onLoad, teamId }: { kind: 'gameplan' | 'practice'; name: string; setName: (s: string) => void; onSave: () => void; onLoad: (i: number) => void; teamId: string }) {
  const { world, mutate } = useGame();
  const st = world!.teams[teamId].strategy!;
  const list = st.presets.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === kind);
  return (
    <div className="presets">
      <h3>Saved {kind === 'gameplan' ? 'plans' : 'practice plans'}</h3>
      <div className="row">
        <input aria-label="Preset name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="ghost" onClick={() => { onSave(); setName(''); }}>Save current</button>
      </div>
      {list.length > 0 && (
        <ul className="plain">
          {list.map(({ p, i }) => (
            <li key={i}>{p.name} <button className="link small" onClick={() => onLoad(i)}>Use</button> <button className="link small" onClick={() => mutate(() => { st.presets.splice(i, 1); })}>Delete</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Practice({ teamId }: { teamId: string }) {
  const { world, mutate } = useGame();
  const w = world!;
  const st = w.teams[teamId].strategy!;
  const plan = st.practice;
  const [presetName, setPresetName] = useState('');
  const total = practiceMinutes(plan);
  const setMinutes = (kind: string, m: number) => mutate(() => {
    const b = plan.blocks.find((x) => x.kind === kind);
    if (b) b.minutes = m; else plan.blocks.push({ kind: kind as PracticePlan['blocks'][number]['kind'], minutes: m });
    plan.blocks = plan.blocks.filter((x) => x.minutes > 0);
    plan.template = 'Custom';
  });
  return (
    <>
      <p className="prose">A normal practice day. Game days are a short walkthrough, and Mondays are the NCAA-required day off. The staff reports standouts and injuries every Sunday.</p>
      <div className="row">
        <label className="ctl-field">Template
          <select value={PRACTICE_TEMPLATES[plan.template] ? plan.template : ''} onChange={(e) => mutate(() => { const t = PRACTICE_TEMPLATES[e.target.value]; if (t) st.practice = { ...t, delegate: plan.delegate, blocks: t.blocks.map((b) => ({ ...b })) }; })}>
            <option value="">Custom</option>
            {Object.keys(PRACTICE_TEMPLATES).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
        <label className="ctl-field">Intensity
          <select value={plan.intensity} onChange={(e) => mutate(() => { plan.intensity = Number(e.target.value) as 1 | 2 | 3; })}>
            <option value={1}>Light</option><option value={2}>Normal</option><option value={3}>Hard</option>
          </select>
        </label>
        <label className="ctl-check"><input type="checkbox" checked={plan.delegate} onChange={(e) => mutate(() => { plan.delegate = e.target.checked; })} /> Let the staff plan and run practice</label>
      </div>
      <table className="table compact">
        <thead><tr><th>Block</th><th>Minutes</th><th>What it does</th></tr></thead>
        <tbody>
          {PRACTICE_BLOCKS.map((b) => {
            const m = plan.blocks.find((x) => x.kind === b.kind)?.minutes ?? 0;
            return (
              <tr key={b.kind}>
                <td><strong>{b.name}</strong></td>
                <td><input type="number" min={0} max={120} step={5} value={m} disabled={plan.delegate} aria-label={`${b.name} minutes`} onChange={(e) => setMinutes(b.kind, Math.max(0, Math.min(120, Number(e.target.value) || 0)))} className="num-input" /></td>
                <td className="muted small">{b.blurb}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={total > PRACTICE_DAY_LIMIT ? 'error' : 'muted'}>{Math.floor(total / 60)} hours {total % 60} minutes a day{total > PRACTICE_DAY_LIMIT ? `. That is over the NCAA's four-hour limit; only the first four hours count.` : '.'}</p>
      {st.practiceNotes && st.practiceNotes.length > 0 && (
        <>
          <h2>From this week's practices</h2>
          <ul className="advice">{st.practiceNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </>
      )}
      <Presets kind="practice" name={presetName} setName={setPresetName} teamId={teamId}
        onSave={() => mutate(() => { st.presets.push({ name: presetName || `Practice ${st.presets.length + 1}`, kind: 'practice', practice: { ...plan, blocks: plan.blocks.map((b) => ({ ...b })) } }); })}
        onLoad={(i) => mutate(() => { const p = st.presets[i].practice; if (p) st.practice = { ...p, blocks: p.blocks.map((b) => ({ ...b })) }; })} />
    </>
  );
}
