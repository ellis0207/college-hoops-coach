import { useEffect, useRef } from 'react';
import { Face } from '../Face';
import { useGame } from '../store';

/** Meetings with people who aren't players (15.08). */
export function SceneBox() {
  const { scene, answerScene, closeScene } = useGame();
  const card = useRef<HTMLDivElement>(null);
  const open = !!scene;
  useEffect(() => { if (open) card.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeScene(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeScene]);
  if (!scene) return null;
  const s = scene.scene;
  return (
    <div className="halftime">
      <div className="halftime-card talkbox" role="dialog" aria-modal="true" aria-label={s.title} ref={card} tabIndex={-1}>
        <div className="talk-head">
          {s.who && <Face face={s.who.face} size={84} />}
          <div>
            <h2>{s.title}</h2>
            <p className="muted">{s.who ? `${s.who.name}, ${s.who.role.toLowerCase()}. ` : ''}{s.place}</p>
          </div>
        </div>
        <p className="prose talk-line">{s.says}</p>
        {scene.reply !== null ? (
          <>
            <p className="prose talk-reply">{scene.reply}</p>
            <button className="primary" onClick={closeScene}>Done</button>
          </>
        ) : (
          <>
            <ul className="talk-options">
              {s.options.map((o) => <li key={o.id}><button className="talk" onClick={() => answerScene(o.id)}><span>{o.label}</span>{o.tone && <small className="muted">{o.tone}</small>}</button></li>)}
            </ul>
            <button className="link" onClick={closeScene}>Not now</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Who wants to see you, for the office and the career page. */
export function Meetings() {
  const { world, openScene } = useGame();
  useGame((s) => s.tick);
  const list = world!.career?.user?.scenes ?? [];
  if (!list.length) return null;
  return (
    <ul className="plain meetings">
      {list.map((p) => {
        const who = p.personId ? world!.admins[p.personId] ?? world!.coaches[p.personId] : null;
        return <li key={p.id} className="row">{who && <Face face={who.face} size={40} />}<strong>{p.title}</strong><button className="primary small-btn" onClick={() => openScene(p)}>{p.kind === 'story' || p.kind === 'x-storm' ? 'Take a look' : p.kind === 'x-series' ? 'Take the call' : p.kind === 'reporter' ? 'Answer' : 'Take the meeting'}</button></li>;
      })}
    </ul>
  );
}
