import { useMemo, useState } from 'react';
import type { FaceParams, Philosophy } from '../../core/types';
import { Rng } from '../../core/rng';
import { FACIAL_HAIR_STYLES, GLASSES_STYLES, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, randomFace } from '../../gen/face';
import { STATES } from '../../gen/geo';
import { BACKGROUNDS, COACH_TRAITS, CULTURES, EMPHASES, RECRUITING_WAYS, difficultyWords, firstContract, schoolFacts, startCareer, suggestedJobs } from '../../career/create';
import { challengeById, startChallenge } from '../../career/feats';
import { PRESETS, presetOf, withPreset } from '../../core/options';
import { priorityWords } from '../../career/dept';
import { DEFENSES, OFFENSES } from '../../sim/systems';
import { describeFanMood } from '../../core/describe';
import { Face } from '../Face';
import { SchoolPicker } from '../SchoolPicker';
import { TeamBadge } from '../bits';
import { dollars } from '../roster/shared';
import { useGame } from '../store';

/** Make your coach, then pick a first job (3.01-3.04, 3.07). */
export function CreatePage() {
  const { world, mutate, go, setWorld, saveName, slot } = useGame();
  const w = world!;
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [bgId, setBg] = useState(BACKGROUNDS[1].id);
  const bg = BACKGROUNDS.find((b) => b.id === bgId)!;
  const [age, setAge] = useState(41);
  const [face, setFace] = useState<FaceParams>(() => randomFace(new Rng(`face:${w.seed}`), { age: 41 }));
  const [city, setCity] = useState('');
  const [state, setState] = useState('OH');
  const [alma, setAlma] = useState('');
  const [traits, setTraits] = useState<string[]>([]);
  const [phil, setPhil] = useState<Philosophy>({ recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' });
  const [style, setStyle] = useState({ tempo: 10, offense: OFFENSES[0].id, defense: DEFENSES[0].id });
  const dare = w.feats?.challenge?.status === 'open' ? challengeById(w.feats.challenge.id) : undefined;
  const [team, setTeam] = useState(dare ? w.feats!.challenge!.teamId : '');
  const ideas = useMemo(() => (step === 2 && alma ? suggestedJobs(w, alma, state, `${w.seed}:${first}:${last}`) : []), [step, w, alma, state, first, last]);
  const pick = (k: Partial<FaceParams>) => setFace({ ...face, ...k });
  const toggle = (id: string) => setTraits((x) => (x.includes(id) ? x.filter((y) => y !== id) : x.length < 2 ? [...x, id] : [x[1], id]));
  const missing = !first.trim() || !last.trim() ? 'Give your coach a name.' : !city.trim() ? 'Add a hometown.' : !alma ? 'Pick the school you went to.' : traits.length < 2 ? 'Pick two personality traits.' : null;

  const start = () => {
    mutate((x) => { startCareer(x, { first, last, age, face: { ...face, age }, hometown: { city: city.trim(), state }, almaMaterId: alma, background: bgId, traits, philosophy: phil, style }, team); if (x.feats?.challenge) startChallenge(x); });
    setWorld(w, saveName, slot);
  };

  return (
    <div className="page">
      <h1 className="page-title">{step === 2 ? (dare ? `Challenge: ${dare.name}` : 'Pick your first job') : 'Create your coach'}</h1>
      {step === 0 && (
        <>
          <p className="lede">You will run a program from the head coach&apos;s chair. Start with who you are.</p>
          <section className="create-grid">
            <div className="create-face">
              <Face face={{ ...face, age }} size={200} jersey="#1C2230" />
              <button className="ghost" onClick={() => setFace(randomFace(new Rng(`face:${Math.random()}`), { age }))}>Try another face</button>
              <Swatches label="Skin" colors={SKIN_TONES} value={face.skin} onPick={(skin) => pick({ skin })} />
              <Swatches label="Hair color" colors={HAIR_COLORS} value={face.hairColor} onPick={(hairColor) => pick({ hairColor })} />
              <Slider label="Hair" max={HAIR_STYLES - 1} value={face.hairStyle} onPick={(hairStyle) => pick({ hairStyle })} />
              <Slider label="Facial hair" max={FACIAL_HAIR_STYLES - 1} value={face.facialHair} onPick={(facialHair) => pick({ facialHair })} />
              <Slider label="Glasses" max={GLASSES_STYLES - 1} value={face.glasses} onPick={(glasses) => pick({ glasses })} />
              {(['shape', 'jaw', 'build', 'nose', 'mouth', 'eyes', 'eyebrows', 'hairline'] as const).map((k) => <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} max={1} step={0.05} value={face[k]} onPick={(v) => pick({ [k]: v })} />)}
            </div>
            <div>
              <div className="row">
                <label className="ctl-field">First name<input value={first} maxLength={20} onChange={(e) => setFirst(e.target.value)} /></label>
                <label className="ctl-field">Last name<input value={last} maxLength={24} onChange={(e) => setLast(e.target.value)} /></label>
              </div>
              <div className="row">
                <label className="ctl-field">Hometown<input value={city} maxLength={30} onChange={(e) => setCity(e.target.value)} /></label>
                <label className="ctl-field">State<select value={state} onChange={(e) => setState(e.target.value)}>{STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</select></label>
              </div>
              <div className="ctl-field picker-narrow">College you went to<SchoolPicker placeholder="Find a school" label="College you went to" initial={alma ? w.schools[alma].short : ''} onPick={setAlma} />{alma && <span className="small">{w.schools[alma].name}. People there will remember you.</span>}</div>
              <h2>How you got here</h2>
              <div className="choice-grid">
                {BACKGROUNDS.map((b) => (
                  <button key={b.id} className={b.id === bgId ? 'choice on' : 'choice'} aria-pressed={b.id === bgId} onClick={() => { setBg(b.id); setAge(Math.min(b.age[1], Math.max(b.age[0], age))); }}>
                    <strong>{b.name}</strong><span>{b.blurb}</span><span><b>For you:</b> {b.good}</span><span><b>Against you:</b> {b.bad}</span>
                  </button>
                ))}
              </div>
              <label className="ctl-field">Age: {age}<input type="range" min={bg.age[0]} max={bg.age[1]} value={age} onChange={(e) => setAge(Number(e.target.value))} /></label>
              <h2>What people say about you</h2>
              <p className="muted">Pick two.</p>
              <div className="choice-grid small-choices">{COACH_TRAITS.map((x) => <button key={x.id} className={traits.includes(x.id) ? 'choice on' : 'choice'} aria-pressed={traits.includes(x.id)} onClick={() => toggle(x.id)}><strong>{x.name}</strong><span>{x.blurb}</span></button>)}</div>
              <p className="row spaced"><button className="primary" disabled={!!missing} onClick={() => setStep(1)}>Next: how you coach</button>{missing && <span className="muted">{missing}</span>}</p>
              <p><button className="link" onClick={() => go({ page: 'office' })}>Skip this and just watch the season</button></p>
            </div>
          </section>
        </>
      )}
      {step === 1 && (
        <>
          <p className="lede">None of this is permanent. You can change your mind later, once a year.</p>
          <PhilosophyPicker value={phil} onChange={setPhil} />
          <h2>On the floor</h2>
          <div className="row">
            <label className="ctl-field">Offense<select value={style.offense} onChange={(e) => setStyle({ ...style, offense: e.target.value })}>{OFFENSES.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="ctl-field">Defense<select value={style.defense} onChange={(e) => setStyle({ ...style, defense: e.target.value })}>{DEFENSES.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label className="ctl-field">Pace<select value={style.tempo} onChange={(e) => setStyle({ ...style, tempo: Number(e.target.value) })}><option value={4}>Slow it down</option><option value={8}>Patient</option><option value={10}>Normal</option><option value={13}>Push it</option><option value={17}>Run every time</option></select></label>
          </div>
          <p className="row spaced"><button className="ghost" onClick={() => setStep(0)}>Go back</button><button className="primary" onClick={() => setStep(2)}>Next: pick a job</button></p>
        </>
      )}
      {step === 2 && (
        <>
          {dare ? <p className="lede">{dare.text} <strong>{dare.goal}</strong></p> : <p className="lede">Any program in the country will hire you, once. The job and the difficulty together decide how hard this is.</p>}
          <h2>Difficulty</h2>
          <div className="choice-grid small-choices">{PRESETS.map((p) => <button key={p.id} className={presetOf(w.options) === p.id ? 'choice on' : 'choice'} aria-pressed={presetOf(w.options) === p.id} onClick={() => mutate((x) => { x.options = withPreset(p.id); })}><strong>{p.name}</strong><span>{p.text}</span></button>)}</div>
          <p className="muted small">{presetOf(w.options) ? 'Every slider behind these is on the Settings page, and you can change them any time.' : 'You have your own mix of settings from the main menu. Picking one of these replaces it.'}</p>
          {!dare && <><h2>Job</h2>
          <div className="choice-grid">
            {ideas.map((x) => { const s = w.schools[x.teamId]; return <button key={x.teamId} className={team === x.teamId ? 'choice on' : 'choice'} aria-pressed={team === x.teamId} onClick={() => setTeam(x.teamId)}><span className="team-cell"><TeamBadge school={s} size={30} /><strong>{s.short}</strong></span><span>{x.why}. {difficultyWords(w, x.teamId).label}.</span></button>; })}
          </div>
          <div className="ctl-field picker-narrow spaced">Or any other school<SchoolPicker placeholder="Find a school" label="Any other school" onPick={setTeam} /></div></>}
          {team && <JobPreview teamId={team} />}
          <p className="row spaced"><button className="ghost" onClick={() => setStep(1)}>Go back</button><button className="primary" disabled={!team} onClick={start}>{team ? `Take the job at ${w.schools[team].short}` : 'Pick a school'}</button></p>
        </>
      )}
    </div>
  );
}

function JobPreview({ teamId }: { teamId: string }) {
  const { world } = useGame();
  const w = world!;
  const t = w.teams[teamId];
  const s = w.schools[t.schoolId];
  const d = difficultyWords(w, teamId);
  const k = firstContract(w, t);
  return (
    <article className="report spaced" style={{ borderTopColor: s.colors.primary }}>
      <h2 className="team-cell"><TeamBadge school={s} size={44} /> {s.short} {s.nickname}: {d.label.toLowerCase()}</h2>
      <p>{d.text}</p>
      <p>{schoolFacts(s)}. {w.conferences[t.conferenceId].name}. {priorityWords(w, t)} {describeFanMood(t)}</p>
      <p>{k.years} seasons at {dollars(k.salary)} a year. {t.playerIds.length} players on the roster.</p>
    </article>
  );
}

export function PhilosophyPicker({ value, onChange }: { value: Philosophy; onChange: (p: Philosophy) => void }) {
  const group = <K extends keyof Philosophy>(title: string, key: K, list: { id: Philosophy[K]; name: string; blurb: string }[]) => (
    <>
      <h2>{title}</h2>
      <div className="choice-grid small-choices">{list.map((x) => <button key={x.id} className={value[key] === x.id ? 'choice on' : 'choice'} aria-pressed={value[key] === x.id} onClick={() => onChange({ ...value, [key]: x.id })}><strong>{x.name}</strong><span>{x.blurb}</span></button>)}</div>
    </>
  );
  return <>{group('Recruiting', 'recruiting', RECRUITING_WAYS)}{group('Culture', 'culture', CULTURES)}{group('Emphasis', 'emphasis', EMPHASES)}</>;
}

function Swatches({ label, colors, value, onPick }: { label: string; colors: string[]; value: number; onPick: (i: number) => void }) {
  return <div className="swatches" role="group" aria-label={label}><span>{label}</span><div>{colors.map((c, i) => <button key={c} aria-label={`${label} ${i + 1}`} aria-pressed={i === value} className={i === value ? 'on' : ''} style={{ background: c }} onClick={() => onPick(i)} />)}</div></div>;
}
function Slider({ label, max, step = 1, value, onPick }: { label: string; max: number; step?: number; value: number; onPick: (n: number) => void }) {
  return <label className="face-slider"><span>{label}</span><input type="range" min={0} max={max} step={step} value={value} onChange={(e) => onPick(Number(e.target.value))} /></label>;
}
