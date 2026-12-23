import { PRESETS, SLIDERS, SLIDER_GROUPS, presetOf, setSlider, stepOf, withPreset, type SliderId } from '../../core/options';
import type { WorldOptionsState } from '../../core/types';
import { CAMERAS } from '../live/cameras';
import { DEFAULT_PREFS, usePrefs, type Prefs } from '../prefs';
import { useGame } from '../store';
import { SPEEDS } from './Live';

/** Settings (14.09) for this browser, then the difficulty and realism sliders for this world (4.22, 14.01, 14.02). */
export function SettingsPage() {
  const { world, mutate } = useGame();
  const p = usePrefs();
  const w = world!;
  const check = (k: { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs], label: string) => <label className="ctl-check"><input type="checkbox" checked={p[k]} onChange={(e) => p.set({ [k]: e.target.checked })} /> {label}</label>;
  return (
    <div className="page">
      <h1 className="page-title">Settings</h1>
      <section className="settings-grid">
        <div>
          <h2>Watching games</h2>
          <label className="ctl-field">Picture<select value={p.view} onChange={(e) => p.set({ view: e.target.value as Prefs['view'] })}><option value="3d">3D arena</option><option value="2d">Flat court</option></select></label>
          <label className="ctl-field">3D detail<select value={p.quality} onChange={(e) => p.set({ quality: e.target.value as Prefs['quality'] })}><option value="low">Low, for older computers</option><option value="medium">Medium</option><option value="high">High</option></select></label>
          <label className="ctl-field">Camera<select value={p.camera} onChange={(e) => p.set({ camera: e.target.value as Prefs['camera'] })}>{CAMERAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
          <label className="ctl-field">Speed when a game starts<select value={p.speed} onChange={(e) => p.set({ speed: Number(e.target.value) })}>{SPEEDS.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}</select></label>
          <div className="ctl-checks">{check('replays', 'Show replays of big plays')}{check('coachCuts', 'Cut to the coach when something happens')}{check('pauseLate', 'Pause when it is close with two minutes left')}{check('pauseTimeouts', 'Pause at every timeout')}</div>
        </div>
        <div>
          <h2>Sound</h2>
          {check('sound', 'Crowd and court sound')}
          <label className="ctl-field">Volume<input type="range" min={0} max={1} step={0.05} value={p.volume} disabled={!p.sound} onChange={(e) => p.set({ volume: Number(e.target.value) })} /></label>
          <h2>What stops the clock</h2>
          <p className="muted small">Your own games, offers with a deadline and anything you jump to always stop it.</p>
          <div className="ctl-checks">{check('stopCalendar', 'Big dates, such as opening night and the portal')}{check('stopInjuries', 'Injuries on your team')}{check('stopCareer', 'Meetings, job news and your boss')}</div>
        </div>
        <div>
          <h2>Display</h2>
          <div className="ctl-checks">{check('teamColors', 'Dress the menus in school colors')}{check('faces', 'Show faces in tables')}</div>
          <label className="ctl-field">Text size<select value={p.textSize} onChange={(e) => p.set({ textSize: e.target.value as Prefs['textSize'] })}><option value="normal">Normal</option><option value="large">Large</option></select></label>
          <button className="ghost" onClick={() => p.set({ ...DEFAULT_PREFS, lessons: p.lessons })}>Put these back to normal</button>
          <p className="muted small">These belong to this browser and apply to every world.</p>
        </div>
      </section>
      <h2>Difficulty in this world</h2>
      <p className="lede">These are saved with the world. You can change them whenever you like.</p>
      <Difficulty options={w.options} onPreset={(o) => mutate((x) => { x.options = o; })} onSlide={(id, i) => mutate((x) => setSlider(x, id, i))} />
    </div>
  );
}

/** Presets on top, sliders below. The main menu uses it too, before the world exists. */
export function Difficulty({ options, onPreset, onSlide }: { options: WorldOptionsState | undefined; onPreset: (o: WorldOptionsState) => void; onSlide: (id: SliderId, step: number) => void }) {
  const now = presetOf(options);
  return (
    <>
      <div className="choice-grid small-choices">{PRESETS.map((x) => <button key={x.id} type="button" className={now === x.id ? 'choice on' : 'choice'} aria-pressed={now === x.id} onClick={() => onPreset(withPreset(x.id))}><strong>{x.name}</strong><span>{x.text}</span></button>)}</div>
      {!now && <p className="muted small">Your own mix.</p>}
      <div className="slider-groups">
        {SLIDER_GROUPS.map((g) => (
          <section key={g.id}>
            <h3>{g.label}</h3>
            <p className="muted small">{g.text}</p>
            {SLIDERS.filter((d) => d.group === g.id).map((d) => {
              const i = stepOf(options, d.id);
              return (
                <label key={d.id} className="slide">
                  <span><strong>{d.label}</strong> <b className={i === d.real ? '' : 'moved'}>{d.steps[i].label}</b></span>
                  <input type="range" min={0} max={d.steps.length - 1} step={1} value={i} aria-valuetext={d.steps[i].label} onChange={(e) => onSlide(d.id, Number(e.target.value))} />
                  <small>{d.steps[i].note}</small>
                </label>
              );
            })}
          </section>
        ))}
      </div>
    </>
  );
}
