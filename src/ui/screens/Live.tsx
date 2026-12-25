import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ContactCall, GlassCall, GuardCall, LiveSide, LiveView, PlayCall, PlayEvent } from '../../sim/types';
import { DEFENSES, OFFENSES, defenseById, offenseById, tempoWords } from '../../sim/systems';
import { benchAdvice, energyWords, formWords, foulWords } from '../../coach/advice';
import { scoutingReport } from '../../coach/strategy';
import { apRank } from '../../season/ratings';
import { CAMERAS } from '../live/cameras';
import type { Shown } from '../live/Court3D';
import { Face } from '../Face';
import { usePrefs } from '../prefs';
import { readableOn } from '../bits';
import { useGame } from '../store';
import { LiveShots } from '../Charts';
import { GameView } from './Game';

// The 3D engine is big, so it loads the first time a game needs it.
const Court3D = lazy(() => import('../live/Court3D'));

/* Live game (Part 5): 3D or 2D court, clock, play-by-play, and the coach's controls. */

export const SPEEDS = [
  { label: 'Pause', mult: 0 },
  { label: 'Real time', mult: 1 },
  { label: '4x', mult: 4 },
  { label: '15x', mult: 15 },
  { label: 'Fast', mult: 200 },
];

const PLAY_CALLS: { id: PlayCall; label: string }[] = [
  { id: 'auto', label: 'Run our offense' },
  { id: 'rim', label: 'Attack the rim' },
  { id: 'post', label: 'Post it up' },
  { id: 'pnr', label: 'Pick and roll' },
  { id: 'three', label: 'Hunt threes' },
  { id: 'clock', label: 'Milk the clock' },
  { id: 'quick', label: 'Quick shot' },
];

const GLASS: [GlassCall, string][] = [['normal', 'Play it straight'], ['crash', 'Crash the offensive glass'], ['back', 'Get back on defense'], ['defensive', 'All five on the defensive glass']];
const CONTACT: [ContactCall, string][] = [['normal', 'Play it straight'], ['careful', 'No fouls, hands back'], ['physical', 'Get physical']];
const GUARD: [GuardCall, string][] = [['normal', 'Take what comes'], ['arc', 'No threes, give up the two'], ['paint', 'Protect the rim, let them shoot']];

export const clockText = (secs: number) => {
  const s = Math.max(0, Math.ceil(secs));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${(Math.max(0, secs)).toFixed(1)}`;
};
const periodText = (p: number) => (p === 1 ? '1st half' : p === 2 ? '2nd half' : `OT${p > 3 ? p - 2 : ''}`);

export function LivePage() {
  const { world, live, stepLive, closeLive, go } = useGame();
  useGame((s) => s.tick);
  const prefs = usePrefs();
  const [speed, setSpeed] = useState(prefs.speed);
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);
  const lastClock = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  /** The view the 3D picture has finished acting out, and how much of the play-by-play it has shown. */
  const [settled, setSettled] = useState<LiveView | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  /** Playing a single possession while paused. */
  const [once, setOnce] = useState(false);
  const stops = useRef({ late: false, timeouts: 0 });

  const v = live?.view ?? null;
  const mult = SPEEDS[speed].mult;
  const threeD = prefs.view === '3d' && !failed && mult <= 15;
  const caughtUp = !threeD || settled === v;
  const done = !!live?.result && caughtUp;
  const stage = v?.stage;
  const paused = mult === 0 || stage === 'halftime' || !!live?.result;
  const onDone = useCallback((x: LiveView) => { setSettled(x); setOnce(false); }, []);
  const onFail = useCallback(() => setFailed(true), []);
  const next = () => { setOnce(true); stepLive('possession'); };

  // The game clock drives the pace: a possession that took 18 game seconds waits 18 seconds at real time.
  // In 3D the picture sets the pace instead, and the next possession starts when this one has been shown.
  useEffect(() => {
    if (!live || paused) return;
    if (threeD) {
      if (!caughtUp) return;
      const t = setTimeout(() => stepLive('possession'), 60);
      return () => clearTimeout(t);
    }
    const prev = lastClock.current;
    const cur = v ? v.clock + v.period * 10000 : 0;
    const used = prev === null ? 15 : Math.max(2, Math.abs(prev - cur) % 10000);
    lastClock.current = cur;
    const ms = Math.max(120, (used * 1000) / SPEEDS[speed].mult);
    const t = setTimeout(() => stepLive('possession'), ms);
    return () => clearTimeout(t);
  }, [live, v, paused, speed, stepLive, threeD, caughtUp]);

  // Stops the player asked for (14.09).
  useEffect(() => {
    if (!v || !caughtUp || v.stage !== 'live') return;
    const outs = v.plays.filter((p) => p.kind === 'media-timeout' || / calls timeout/.test(p.text)).length;
    const tight = v.period >= 2 && v.clock <= 120 && Math.abs(v.home.score - v.away.score) <= 6;
    if ((prefs.pauseTimeouts && outs > stops.current.timeouts) || (prefs.pauseLate && tight && !stops.current.late)) setSpeed(0);
    stops.current = { late: stops.current.late || tight, timeouts: outs };
  }, [v, caughtUp, prefs.pauseLate, prefs.pauseTimeouts]);

  // Keyboard (15.11): Space pauses, N plays one possession, T calls timeout.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || !live || live.result) return;
      if (e.key === ' ') { e.preventDefault(); setSpeed((sp) => (sp === 0 ? usePrefs.getState().speed || 2 : 0)); }
      else if (e.key.toLowerCase() === 'n') { setOnce(true); stepLive('possession'); }
      else if (e.key.toLowerCase() === 't' && live.ctl) { live.ctl.timeout = true; rerender(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [live, stepLive]);

  if (!world || !live) {
    return <div className="page"><h1 className="page-title">No game on</h1><p className="lede">Start one from the office, the scoreboard or a team page.</p></div>;
  }
  const w = world;
  const hs = w.schools[live.homeId];
  const as = w.schools[live.awayId];

  if (done && live.result) {
    return (
      <div className="page">
        <div className="row"><button className="primary" onClick={() => { closeLive(); go({ page: 'office' }); }}>Back to the office</button>{live.gameId !== null && <span className="muted">The result is in the books.</span>}</div>
        <GameView g={live.result} onTeam={(id) => go({ page: 'team', id })} />
      </div>
    );
  }
  if (!v) return null;
  const ctl = live.ctl;
  const mineKey = ctl?.side ?? null;
  const me = mineKey ? v[mineKey] : null;
  const opp = mineKey ? v[mineKey === 'home' ? 'away' : 'home'] : null;

  const n = threeD && shown ? shown.n : v.plays.length;
  const heard = n >= v.plays.length ? v.plays : v.plays.slice(0, n);
  const at = heard[heard.length - 1];
  const bug = <LiveBug v={v} score={threeD ? [at?.away ?? 0, at?.home ?? 0] : [v.away.score, v.home.score]} clock={threeD && shown ? shown.clock : v.clock} period={threeD ? at?.period ?? 1 : v.period} half={stage === 'halftime' && caughtUp} homeName={hs.short} awayName={as.short} homeColor={hs.colors.primary} awayColor={as.colors.primary} homeInk={readableOn(hs.colors.primary, hs.colors.secondary)} awayInk={readableOn(as.colors.primary, as.colors.secondary)} />;

  return (
    <div className="page live">
      {!threeD && bug}
      <div className="live-grid">
        <div className="live-left">
          {threeD ? (
            <div className="telecast">
              <Suspense fallback={<div className="court3d loading">Opening the doors</div>}>
                <Court3D v={v} rate={mult || 4} playing={mult > 0 || once} onShown={setShown} onDone={onDone} onFail={onFail} />
              </Suspense>
              {bug}
              {mult <= 4 && <NameBar plays={heard} />}
            </div>
          ) : <Court v={v} homeColor="#FFFFFF" awayColor={as.colors.primary} homeInk={hs.colors.primary} awayInk={readableOn(as.colors.primary, as.colors.secondary)} />}
          {failed && prefs.view === '3d' && <p className="muted small">This browser could not start 3D, so here is the flat court.</p>}
          <div className="row live-speed" role="group" aria-label="Game speed">
            {SPEEDS.map((s, i) => <button key={s.label} className={i === speed ? 'seg on' : 'seg'} onClick={() => setSpeed(i)}>{s.label}</button>)}
            <button className="ghost" onClick={next} disabled={stage === 'halftime'}>Next possession</button>
            {v.period === 1 && <button className="ghost" onClick={() => stepLive('halftime')}>Sim to halftime</button>}
            <button className="ghost" onClick={() => stepLive('final')}>Sim to the end</button>
          </div>
          <div className="row live-speed" role="group" aria-label="Picture and sound">
            <button className="seg" aria-pressed={prefs.view === '3d'} onClick={() => { setFailed(false); prefs.set({ view: prefs.view === '3d' ? '2d' : '3d' }); }}>{prefs.view === '3d' ? 'Show the flat court' : 'Show the 3D court'}</button>
            {threeD && <label className="inline">Camera <select value={prefs.camera} onChange={(e) => prefs.set({ camera: e.target.value as typeof prefs.camera })}>{CAMERAS.filter((c) => c.id !== 'coach' || ctl).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
            {threeD && <button className={prefs.sound ? 'seg on' : 'seg'} aria-pressed={prefs.sound} onClick={() => prefs.set({ sound: !prefs.sound })}>Sound {prefs.sound ? 'on' : 'off'}</button>}
            {prefs.view === '3d' && mult > 15 && <span className="muted small">Too fast for 3D. Slow down to 15x or less to see it.</span>}
          </div>
          <Feed plays={heard} />
        </div>
        <div className="live-right">
          {ctl?.ejected && <p className="ctl-msg bad">You were ejected. Your assistants are coaching the rest of this one, and you are watching from the locker room.</p>}
          {ctl && !ctl.ejected && me && opp ? <Controls v={v} plays={heard} me={me} opp={opp} rerender={rerender} /> : <WatchPanel v={v} plays={heard} />}
        </div>
      </div>
      {stage === 'halftime' && caughtUp && <Halftime v={v} onContinue={() => { stepLive('possession'); }} rerender={rerender} />}
    </div>
  );
}

/** The graphic under a player who just did something: his face, his name and his night so far. */
function NameBar({ plays }: { plays: PlayEvent[] }) {
  const { world } = useGame();
  const last = plays[plays.length - 1];
  // Subs and rebounds keep the last scorer up a moment longer.
  const e = last && ['made', 'ft-made', 'ft-miss', 'block', 'steal', 'injury', 'foul-out'].includes(last.kind) ? last : null;
  const p = e?.who ? world!.players[e.who] : undefined;
  if (!e || !p) return null;
  const mine = plays.filter((x) => x.who === e.who);
  const pts = mine.reduce((a, x) => a + (x.kind === 'made' ? (x.shot === 'three' ? 3 : 2) : x.kind === 'ft-made' ? 1 : 0), 0);
  const count = (k: PlayEvent['kind']) => mine.filter((x) => x.kind === k).length;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const fact = e.kind === 'block' ? plural(count('block'), 'block') : e.kind === 'steal' ? plural(count('steal'), 'steal') : e.kind === 'injury' ? 'Shaken up' : e.kind === 'foul-out' ? 'Fouled out' : e.shot === 'ft' ? `${count('ft-made')} of ${count('ft-made') + count('ft-miss')} at the line` : `${plural(pts, 'point')}, ${count('made')} of ${count('made') + count('miss')} shooting`;
  const t = p.teamId ? world!.schools[p.teamId] : undefined;
  return (
    <div className="namebar" key={`${e.who}:${plays.length}`} style={{ borderLeftColor: t?.colors.primary }}>
      <Face face={p.face} size={46} jersey={t?.colors.primary} />
      <span><strong>{p.firstName} {p.lastName}</strong><em>{fact}</em></span>
    </div>
  );
}

function LiveBug({ v, score, clock, period, half, homeName, awayName, homeColor, awayColor, homeInk, awayInk }: { v: LiveView; score: [number, number]; clock: number; period: number; half: boolean; homeName: string; awayName: string; homeColor: string; awayColor: string; homeInk: string; awayInk: string }) {
  const { world } = useGame();
  const side = (s: LiveSide, foes: LiveSide, pts: number, name: string, bg: string, ink: string, ball: boolean) => {
    const rank = world!.seasonState ? apRank(world!.seasonState, s.id) : null;
    return (
      <div className="lb-team" style={{ background: bg, color: ink }}>
        <span className="lb-name">{rank ? <small>{rank} </small> : null}{name}{ball ? <span className="lb-ball" aria-label="has the ball"> ●</span> : null}</span>
        <span className="lb-meta"><span className="lb-outs" title={`${s.timeouts} timeouts left`} aria-label={`${s.timeouts} timeouts left`}>{Array.from({ length: Math.max(4, s.timeouts) }, (_, i) => <i key={i} className={i < s.timeouts ? 'on' : ''} />)}</span>{foes.teamFouls >= 7 ? (foes.teamFouls >= 10 ? 'Double bonus' : 'Bonus') : ''}</span>
        <span className="lb-score">{pts}</span>
      </div>
    );
  };
  return (
    <div className="livebug">
      {side(v.away, v.home, score[0], awayName, awayColor, awayInk, v.possession === 'away')}
      <div className="lb-clock">
        <span className="lb-time">{half ? 'Half' : clockText(clock)}</span>
        <span className="lb-period">{half ? 'Halftime' : periodText(period)}</span>
      </div>
      {side(v.home, v.away, score[1], homeName, homeColor, homeInk, v.possession === 'home')}
    </div>
  );
}

/** Top-down court: ten players in their spots for the possession, the ball with the last player involved. */
function Court({ v, homeColor, awayColor, homeInk, awayInk }: { v: LiveView; homeColor: string; awayColor: string; homeInk: string; awayInk: string }) {
  const last = v.plays[v.plays.length - 1];
  // Home attacks the right basket in the first half, left after.
  const homeRight = v.period === 1;
  const offense = v.possession === 'home' ? v.home : v.away;
  const defense = v.possession === 'home' ? v.away : v.home;
  const attackRight = v.possession === 'home' ? homeRight : !homeRight;
  const bx = attackRight ? 888 : 52;
  const dir = attackRight ? 1 : -1;
  const seed = v.plays.length;
  const jit = (k: number) => (((seed * 9301 + k * 49297) % 233280) / 233280 - 0.5) * 30;
  const spots: Record<string, [number, number]> = { PG: [-250, 0], SG: [-200, -170], SF: [-40, 210], PF: [-90, -60], C: [-60, 70] };
  // Spots are feet-times-ten from the basket: negative x is back toward half court.
  const used = new Map<string, number>();
  const offPos = offense.on.map((i, k) => {
    const p = offense.players[i];
    const n = used.get(p.position) ?? 0;
    used.set(p.position, n + 1);
    const [dx, dy] = spots[p.position] ?? [-150, 0];
    return { p, x: bx + dir * (dx - n * 40) + jit(k), y: 250 + dy * (n % 2 ? -1 : 1) + jit(k + 7) };
  });
  const defPos = defense.on.map((i, k) => {
    const target = offPos[k] ?? offPos[0];
    return { p: defense.players[i], x: target.x + (bx - target.x) * 0.28, y: target.y + (250 - target.y) * 0.22 };
  });
  // Ball: with whoever the last play names, or at the rim on a make.
  const named = [...offPos, ...defPos].find((o) => last && last.text.includes(o.p.name));
  const atRim = last && (last.kind === 'made' || last.kind === 'miss' || last.kind === 'block');
  const ball = atRim ? { x: bx - dir * 8, y: 250 } : named ? { x: named.x + 10, y: named.y - 10 } : offPos[0] ? { x: offPos[0].x + 10, y: offPos[0].y - 10 } : { x: 470, y: 250 };
  const offColor = offense === v.home ? homeColor : awayColor;
  const offInk = offense === v.home ? homeInk : awayInk;
  const defColor = defense === v.home ? homeColor : awayColor;
  const defInk = defense === v.home ? homeInk : awayInk;
  const made = last && (last.kind === 'made' || last.kind === 'ft-made');
  return (
    <svg className="court-live" viewBox="0 0 940 500" role="img" aria-label={last ? last.text : 'Court'}>
      <rect x="0" y="0" width="940" height="500" className="cl-floor" />
      <g className="cl-lines">
        <rect x="4" y="4" width="932" height="492" />
        <line x1="470" y1="4" x2="470" y2="496" />
        <circle cx="470" cy="250" r="60" />
        {[0, 1].map((side) => {
          const b = side ? 888 : 52;
          const d = side ? -1 : 1;
          const base = side ? 936 : 4;
          return (
            <g key={side}>
              <rect x={side ? 936 - 190 : 4} y="190" width="190" height="120" className="cl-lane" />
              <circle cx={base + d * 190} cy="250" r="60" />
              <path d={`M ${base} ${250 - 216} L ${b + d * 90} ${250 - 216} A 221 221 0 0 ${side ? 0 : 1} ${b + d * 90} ${250 + 216} L ${base} ${250 + 216}`} />
              <circle cx={b} cy="250" r="9" className="cl-rim" />
              <line x1={b - d * 6} y1="220" x2={b - d * 6} y2="280" className="cl-board" />
            </g>
          );
        })}
      </g>
      {made && <circle cx={bx} cy={250} r="26" className="cl-flash" />}
      {defPos.map((o) => (
        <g key={`d${o.p.id}`} className="cl-player" style={{ transform: `translate(${o.x}px, ${o.y}px)` }}>
          <circle r="17" fill={defColor} stroke={defInk} strokeWidth="3" />
          <text y="6" fill={defInk}>{o.p.jersey}</text>
        </g>
      ))}
      {offPos.map((o) => (
        <g key={`o${o.p.id}`} className="cl-player" style={{ transform: `translate(${o.x}px, ${o.y}px)` }}>
          <circle r="17" fill={offColor} stroke={offInk} strokeWidth="3" />
          <text y="6" fill={offInk}>{o.p.jersey}</text>
        </g>
      ))}
      <circle className="cl-ball" r="8" style={{ transform: `translate(${ball.x}px, ${ball.y}px)` }} />
    </svg>
  );
}

function Feed({ plays }: { plays: PlayEvent[] }) {
  const { world } = useGame();
  const recent = plays.slice(-14).reverse();
  return (
    <ol className="pbp live-feed" aria-live="polite">
      {recent.map((p, i) => {
        const s = p.teamId ? world!.schools[p.teamId] : null;
        const scoring = p.kind === 'made' || p.kind === 'ft-made';
        return (
          <li key={plays.length - i} className={scoring ? 'scoring' : p.kind === 'period-end' ? 'marker' : ''}>
            <span className="pbp-clock">{clockText(p.clock)}</span>
            <span className="pbp-team" style={s ? { background: s.colors.primary } : undefined} aria-hidden="true" />
            <span className="pbp-text">{p.text}</span>
            <span className="pbp-score">{p.away}-{p.home}</span>
          </li>
        );
      })}
    </ol>
  );
}

const sideName = (v: LiveView, id: string) => [...v.home.players, ...v.away.players].find((p) => p.id === id)?.name ?? '';

function Controls({ v, plays, me, opp, rerender }: { v: LiveView; plays: PlayEvent[]; me: LiveSide; opp: LiveSide; rerender: () => void }) {
  const { world, live } = useGame();
  const ctl = live!.ctl!;
  const [tab, setTab] = useState<'lineup' | 'box' | 'shots' | 'staff' | 'scout'>('lineup');
  const [pickOut, setPickOut] = useState<string | null>(null);
  const set = (f: () => void) => { f(); rerender(); };
  const w = world!;
  const team = w.teams[me.id];
  const assistant = team.staffIds.map((id) => w.coaches[id]).filter(Boolean).sort((a, b) => b.skills.inGame - a.skills.inGame)[0];
  const advice = useMemo(() => benchAdvice(v, ctl.side, assistant?.skills.inGame ?? 8, live!.seed), [v, ctl.side, assistant, live]);
  const report = useMemo(() => scoutingReport(w, w.seasonState!, me.id, opp.id, live!.gameId ?? undefined), [w, me.id, opp.id, live]);
  const late = v.period >= 2 && v.clock <= 120;
  const queued = new Set(ctl.pendingSubs.flatMap((s) => [s.out, s.in]));

  return (
    <div className="controls">
      <h2>Your calls</h2>
      <div className="ctl-row">
        <button className="primary small-btn" disabled={me.timeouts === 0 || ctl.timeout} onClick={() => set(() => { ctl.timeout = true; })}>{ctl.timeout ? 'Timeout at next dead ball' : `Call timeout (${me.timeouts} left)`}</button>
      </div>
      <label className="ctl-field">Offense
        <select value={ctl.play} onChange={(e) => set(() => { ctl.play = e.target.value as PlayCall; })}>
          {PLAY_CALLS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <label className="ctl-field">System
        <select value={ctl.offense ?? me.offense} onChange={(e) => set(() => { ctl.offense = e.target.value; })}>
          {OFFENSES.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="ctl-field">Defense
        <select value={ctl.defense ?? me.defense} onChange={(e) => set(() => { ctl.defense = e.target.value; })}>
          {DEFENSES.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="ctl-field">Tempo: {tempoWords(ctl.tempo ?? me.tempo)}
        <input type="range" min={1} max={20} value={ctl.tempo ?? me.tempo} onChange={(e) => set(() => { ctl.tempo = Number(e.target.value); })} />
      </label>
      <label className="ctl-field">Feature
        <select value={ctl.focus ?? ''} onChange={(e) => set(() => { ctl.focus = e.target.value || undefined; })}>
          <option value="">Nobody in particular</option>
          {me.on.map((i) => me.players[i]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="ctl-field">Deny
        <select value={ctl.deny ?? ''} onChange={(e) => set(() => { ctl.deny = e.target.value; })}>
          <option value="">Nobody</option>
          {opp.on.map((i) => opp.players[i]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="ctl-field">Rebounding
        <select value={ctl.glass} onChange={(e) => set(() => { ctl.glass = e.target.value as GlassCall; })}>{GLASS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <label className="ctl-field">Fouling
        <select value={ctl.contact} onChange={(e) => set(() => { ctl.contact = e.target.value as ContactCall; })}>{CONTACT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <label className="ctl-field">Guard against
        <select value={ctl.guard} onChange={(e) => set(() => { ctl.guard = e.target.value as GuardCall; })}>{GUARD.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <div className="ctl-checks">
        <label><input type="checkbox" checked={ctl.autoSubs} onChange={(e) => set(() => { ctl.autoSubs = e.target.checked; })} /> Staff handles subs</label>
        <label><input type="checkbox" checked={ctl.autoTimeouts} onChange={(e) => set(() => { ctl.autoTimeouts = e.target.checked; })} /> Staff calls timeouts</label>
        <label><input type="checkbox" checked={ctl.autoLate} onChange={(e) => set(() => { ctl.autoLate = e.target.checked; })} /> Staff handles late-game fouling</label>
        {late && v.canAdvance && <label><input type="checkbox" checked={ctl.advance} onChange={(e) => set(() => { ctl.advance = e.target.checked; })} /> Move the ball up after a timeout</label>}
      </div>
      <div className="ctl-row">
        {late && me.score < opp.score && <button className={ctl.foulNow ? 'seg on' : 'seg'} onClick={() => set(() => { ctl.foulNow = !ctl.foulNow; })}>{ctl.foulNow ? 'Fouling' : 'Foul now'}</button>}
        {late && me.score > opp.score && <button className={ctl.foulUp3 ? 'seg on' : 'seg'} aria-pressed={ctl.foulUp3} onClick={() => set(() => { ctl.foulUp3 = !ctl.foulUp3; })}>{ctl.foulUp3 ? 'Will foul if up three' : 'Foul if up three'}</button>}
        {late && <button className={ctl.holdForLast ? 'seg on' : 'seg'} onClick={() => set(() => { ctl.holdForLast = !ctl.holdForLast; })}>{ctl.holdForLast ? 'Holding for last shot' : 'Hold for last shot'}</button>}
        <button className="ghost" onClick={() => set(() => { ctl.argue = true; })}>Work the officials</button>{ctl.techs ? <span className="tag">One technical</span> : null}
        {late && <button className="ghost" onClick={() => set(() => { ctl.challenge = true; })}>Challenge the call</button>}
      </div>
      {ctl.messages.length > 0 && <p className="ctl-msg" role="status">{ctl.messages[ctl.messages.length - 1]}</p>}

      <div className="level-tabs" role="tablist">
        {([['lineup', 'Lineup'], ['box', 'Box'], ['shots', 'Shots'], ['staff', 'Bench talk'], ['scout', 'Scouting']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'level-tab on' : 'level-tab'} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'lineup' && (
        <>
          <p className="muted small">{ctl.autoSubs ? 'The staff is subbing. Turn that off to make your own changes.' : pickOut ? 'Now pick who comes in.' : 'Pick a player on the floor, then who replaces him. Subs happen at the next dead ball.'}</p>
          <table className="table compact lineup">
            <tbody>
              {me.players.map((p, i) => ({ p, i })).sort((a, b) => Number(me.on.includes(b.i)) - Number(me.on.includes(a.i))).map(({ p, i }) => {
                const on = me.on.includes(i);
                const words = [energyWords(p.energy), foulWords(p.fouls, v.period), formWords(p)].filter(Boolean).join(', ');
                const canPick = !ctl.autoSubs && !p.out && (on ? true : !!pickOut);
                return (
                  <tr key={p.id} className={`${on ? 'on-floor' : ''} ${pickOut === p.id ? 'picked' : ''} ${queued.has(p.id) ? 'queued' : ''}`}>
                    <td>{p.jersey}</td>
                    <td>
                      {canPick ? (
                        <button className="link-plain" onClick={() => set(() => {
                          if (on) setPickOut(pickOut === p.id ? null : p.id);
                          else if (pickOut) { ctl.pendingSubs.push({ out: pickOut, in: p.id }); setPickOut(null); }
                        })}>{p.name}</button>
                      ) : p.name}
                      <span className="muted small"> {p.position}</span>
                    </td>
                    <td className="small">{p.out ? (p.fouls >= 5 ? 'fouled out' : 'injured') : words}</td>
                    <td className="num small">{p.line.pts} pts</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {tab === 'box' && <LiveBox side={me} />}
      {tab === 'shots' && <LiveShots plays={plays} home={v.home} away={v.away} start={ctl.side} names={(id) => sideName(v, id)} />}
      {tab === 'staff' && (
        <>
          {assistant && <p className="muted small">{assistant.firstName} {assistant.lastName} has your ear on the bench.</p>}
          {advice.length ? <ul className="advice">{advice.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="muted">Nothing from the bench right now.</p>}
          <p className="muted small">They are in {defenseById(opp.defense).name.toLowerCase()} and running {offenseById(opp.offense).name.toLowerCase()}.</p>
        </>
      )}
      {tab === 'scout' && (
        <>
          <ul className="advice">{report.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          <h3>Watch for</h3>
          <ul className="advice">{report.keyPlayers.map((k) => <li key={k.id}>{opp.players.find((p) => p.id === k.id)?.name ?? 'A key player'}: {k.note}.</li>)}</ul>
        </>
      )}
    </div>
  );
}

function LiveBox({ side }: { side: LiveSide }) {
  const rows = side.players.filter((p) => p.line.seconds > 0).sort((a, b) => b.line.pts - a.line.pts);
  return (
    <table className="table compact numeric">
      <thead><tr><th>Player</th><th>Min</th><th>Pts</th><th>FG</th><th>3P</th><th>Reb</th><th>Ast</th><th>PF</th></tr></thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}><td>{p.short}</td><td>{Math.round(p.line.seconds / 60)}</td><td>{p.line.pts}</td><td>{p.line.fgm}-{p.line.fga}</td><td>{p.line.tpm}-{p.line.tpa}</td><td>{p.line.oreb + p.line.dreb}</td><td>{p.line.ast}</td><td>{p.fouls}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

function WatchPanel({ v, plays }: { v: LiveView; plays: PlayEvent[] }) {
  const [tab, setTab] = useState<'away' | 'home' | 'shots'>('away');
  return (
    <div className="controls">
      <h2>Watching</h2>
      <p className="muted small">{v.away.short} coached by {v.away.coach}; {v.home.short} coached by {v.home.coach}. Officials led by {v.crewChief}.</p>
      <div className="level-tabs" role="tablist">
        {(['away', 'home'] as const).map((k) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'level-tab on' : 'level-tab'} onClick={() => setTab(k)}>{v[k].short}</button>)}
        <button role="tab" aria-selected={tab === 'shots'} className={tab === 'shots' ? 'level-tab on' : 'level-tab'} onClick={() => setTab('shots')}>Shots</button>
      </div>
      {tab === 'shots' ? <LiveShots plays={plays} home={v.home} away={v.away} start="away" names={(id) => sideName(v, id)} /> : <LiveBox side={v[tab]} />}
    </div>
  );
}

function Halftime({ v, onContinue, rerender }: { v: LiveView; onContinue: () => void; rerender: () => void }) {
  const { live } = useGame();
  const ctl = live?.ctl;
  const talks = [
    ['calm', 'Stay the course', 'Keep it level. Fix the details.'],
    ['fire', 'Light a fire', 'Raise your voice. Demand more effort.'],
    ['challenge', 'Challenge the leaders', 'Call out your best players by name.'],
    ['praise', 'Praise the effort', 'Tell them what they did right.'],
  ] as const;
  return (
    <div className="halftime" role="dialog" aria-modal="true" aria-label="Halftime">
      <div className="halftime-card">
        <h2>Halftime: {v.away.short} {v.away.score}, {v.home.short} {v.home.score}</h2>
        {ctl ? (
          <>
            <p className="prose">What do you tell them in the locker room?</p>
            <div className="talks">
              {talks.map(([id, label, blurb]) => (
                <button key={id} className={ctl.halftimeTalk === id ? 'talk on' : 'talk'} onClick={() => { ctl.halftimeTalk = id; rerender(); }}>
                  <strong>{label}</strong><span>{blurb}</span>
                </button>
              ))}
            </div>
            <p className="muted small">You can also change your offense, defense, tempo and lineup in the panel before you go back out.</p>
          </>
        ) : <p className="prose">Both teams head to the locker room.</p>}
        <button className="primary" onClick={onContinue}>Start the second half</button>
      </div>
    </div>
  );
}

/** Small "Coach this game" / "Watch" button for any scheduled game. */
export function LiveButton({ gameId, coach, label }: { gameId: number; coach: 'home' | 'away' | null; label: string }) {
  const { startLive, busy, live } = useGame();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button className={coach ? 'primary small-btn' : 'link small'} disabled={!!busy || (!!live && !live.result)} onClick={async () => setErr(await startLive({ gameId, coach }))}>{label}</button>
      {err && <span className="error small"> {err}</span>}
    </>
  );
}

