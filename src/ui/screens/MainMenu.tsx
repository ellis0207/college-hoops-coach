import { useEffect, useRef, useState } from 'react';
import { generateWorldInWorker } from '../../worker/generate';
import { autosave, deleteSave, freeSlot, importWorld, listSaves, loadWorld, saveWorld, type SaveMeta } from '../../save/saves';
import { useGame } from '../store';
import type { WorldOptionsState } from '../../core/types';
import { SLIDERS, presetOf, PRESETS } from '../../core/options';
import { CHALLENGES, challengeById } from '../../career/feats';
import { LESSONS } from '../../tutorial/lessons';
import { usePrefs } from '../prefs';
import { loadLesson } from '../tutorial/load';
import { Difficulty } from './Settings';

const DRIFT = [
  { label: 'True to history', value: 6, note: 'Programs start close to their real standing.' },
  { label: 'Some surprises', value: 12, note: 'Most programs look familiar, a few are up or down.' },
  { label: 'Shaken up', value: 22, note: 'Expect blue bloods in a down year and mid-majors loaded with talent.' },
];

export function MainMenu() {
  const setWorld = useGame((s) => s.setWorld);
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2, 8));
  const [drift, setDrift] = useState(1);
  const [options, setOptions] = useState<WorldOptionsState>({ sliders: {} });
  const [tune, setTune] = useState(false);
  const [dare, setDare] = useState('');
  const learned = usePrefs((p) => p.lessons);
  const [busy, setBusy] = useState<{ step: string; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = () => listSaves().then(setSaves).catch((e) => setError(String(e)));
  useEffect(() => { refresh(); }, []);

  async function create() {
    setError(null);
    setBusy({ step: 'Starting', pct: 0 });
    try {
      const world = await generateWorldInWorker(seed, DRIFT[drift].value, (step, pct) => setBusy({ step, pct }), { options, challenge: dare || undefined });
      const name = dare ? `${challengeById(dare)!.name} (${seed})` : `World ${seed}`;
      // Saving can fail where browser storage is blocked; the world still opens.
      let slot: string | null = null;
      try {
        slot = (await freeSlot()) ?? 'slot1';
        await saveWorld(world, slot, name);
        await autosave(world, name);
      } catch {
        slot = null;
      }
      setWorld(world, name, slot);
    } catch (e) {
      setError(`The world could not be built: ${e instanceof Error ? e.message : e}`);
      setBusy(null);
    }
  }

  async function load(slot: string, name: string) {
    const w = await loadWorld(slot);
    if (w) setWorld(w, name, slot === 'autosave' ? null : slot);
  }

  async function onImport(file: File) {
    try {
      const { world, name } = await importWorld(file);
      const slot = await freeSlot();
      if (!slot) { setError('All save slots are full. Delete one, then import again.'); return; }
      await saveWorld(world, slot, name);
      setWorld(world, name, slot);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="menu">
      <header className="menu-head">
        <h1 className="menu-title">College Hoops Coach</h1>
        <p className="menu-sub">Every college program from Division I to junior college, a new world each time.</p>
      </header>

      <section className="menu-panel">
        <h2>New world</h2>
        {busy ? (
          <div className="progress" role="status">
            <div className="progress-bar"><div style={{ width: `${Math.round(busy.pct * 100)}%` }} /></div>
            <p>{busy.step}</p>
          </div>
        ) : (
          <>
            <label className="field">
              <span>World seed</span>
              <input value={seed} onChange={(e) => setSeed(e.target.value)} spellCheck={false} />
              <small>The same seed always builds the same world.</small>
            </label>
            <fieldset className="field">
              <legend>How far programs drift from their history</legend>
              <div className="segmented">
                {DRIFT.map((d, i) => (
                  <button key={d.label} className={i === drift ? 'on' : ''} onClick={() => setDrift(i)} type="button">{d.label}</button>
                ))}
              </div>
              <small>{DRIFT[drift].note}</small>
            </fieldset>
            <label className="field">
              <span>Start with a challenge</span>
              <select value={dare} onChange={(e) => setDare(e.target.value)}><option value="">No, a normal career</option>{CHALLENGES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              {dare && <small>{challengeById(dare)!.text} <strong>{challengeById(dare)!.goal}</strong></small>}
            </label>
            <p className="row">Difficulty: {PRESETS.find((p) => p.id === presetOf(options))?.name ?? 'your own mix'} <button type="button" className="ghost" aria-expanded={tune} onClick={() => setTune(!tune)}>{tune ? 'Close' : 'Change it'}</button></p>
            <button className="primary" onClick={create}>Build world</button>
          </>
        )}
      </section>

      <section className="menu-panel">
        <h2>Continue</h2>
        {saves.length === 0 ? (
          <p className="muted">No saves yet. Build a world to start.</p>
        ) : (
          <ul className="save-list">
            {saves.map((s) => (
              <li key={s.slot}>
                <button className="save-open" onClick={() => load(s.slot, s.name)}>
                  <strong>{s.slot === 'autosave' ? `Autosave: ${s.name}` : s.name}</strong>
                  <span>{s.season}-{String((s.season + 1) % 100).padStart(2, '0')} season, saved {new Date(s.savedAt).toLocaleString()}</span>
                </button>
                <button className="ghost" onClick={async () => { await deleteSave(s.slot); refresh(); }} aria-label={`Delete ${s.name}`}>Delete</button>
              </li>
            ))}
          </ul>
        )}
        <button className="ghost" onClick={() => fileRef.current?.click()}>Import a save file</button>
        <input ref={fileRef} type="file" accept=".hoops,.json,.gz" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
      </section>
      <section className="menu-panel">
        <h2>Learn the game</h2>
        <p className="muted">Short lessons in a real job, at different levels and times of year. Nothing in them is saved. The ones set in spring have to play a season first, so they take a little longer to open.</p>
        <ul className="save-list">
          {LESSONS.map((l) => (
            <li key={l.id}><button className="save-open" disabled={!!busy} onClick={() => loadLesson(l.id, (step, pct) => { if (step === null || pct === undefined) { setBusy(null); setError(step); } else setBusy({ step, pct }); })}>
              <strong>{l.title}{learned.includes(l.id) ? <em> finished</em> : null}</strong><span>{l.text}</span><span>{l.when}, at {l.where}</span>
            </button></li>
          ))}
        </ul>
      </section>

      {tune && !busy && <section className="menu-panel wide"><h2>Difficulty and realism</h2><Difficulty options={options} onPreset={setOptions} onSlide={(id, i) => setOptions((o) => { const sliders = { ...o.sliders }; if (SLIDERS.find((d) => d.id === id)!.real === i) delete sliders[id]; else sliders[id] = i; return { sliders }; })} /></section>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
