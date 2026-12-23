import { useEffect, useRef } from 'react';
import { Face } from '../Face';
import { useGame } from '../store';

/** A conversation, for players and recruits alike (15.08). */
export function TalkBox() {
  const { world, talk, answer, closeTalk } = useGame();
  const card = useRef<HTMLDivElement>(null);
  const open = !!talk;
  useEffect(() => { if (open) card.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTalk(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeTalk]);
  if (!talk) return null;
  const p = world!.players[talk.talk.playerId];
  const colors = p?.teamId ? world!.schools[p.teamId]?.colors.primary : undefined;
  return (
    <div className="halftime">
      <div className="halftime-card talkbox" role="dialog" aria-modal="true" aria-label={talk.talk.title} ref={card} tabIndex={-1}>
        <div className="talk-head">
          {p && <Face face={p.face} size={84} jersey={colors} />}
          <div>
            <h2>{talk.talk.title}</h2>
            <p className="muted">{talk.talk.scene}</p>
          </div>
        </div>
        <p className="prose talk-line">{talk.talk.says}</p>
        {talk.reply ? (
          <>
            <p className="prose talk-reply">{talk.reply}</p>
            <button className="primary" onClick={closeTalk}>Done</button>
          </>
        ) : (
          <>
            <ul className="talk-options">
              {talk.talk.options.map((o) => (
                <li key={o.id}><button className="talk" onClick={() => answer(o.id)}><span>{o.label}</span>{o.tone && <small className="muted">{o.tone}</small>}</button></li>
              ))}
            </ul>
            <button className="link" onClick={closeTalk}>Not now</button>
          </>
        )}
      </div>
    </div>
  );
}
