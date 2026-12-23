import { useEffect, useRef, useState } from 'react';
import { answerPresser, closePresser, currentQuestion, skipPresser } from '../../media/press';
import { reporterWords, STYLE_WORDS } from '../../media/words';
import { personName } from '../../media/state';
import { shortDate } from '../../season/calendar';
import { Face } from '../Face';
import { useGame } from '../store';

/** You, a microphone and a room full of reporters (13.08, 13.10). */
export function PressBox() {
  const presser = useGame((s) => s.presser);
  return presser === null ? null : <Podium key={presser} id={presser} />;
}

function Podium({ id }: { id: number }) {
  const { world, openPresser, mutate } = useGame();
  useGame((s) => s.tick);
  const [reply, setReply] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const p = world?.press?.pressers.find((x) => x.id === id);
  const step = p?.step ?? -1;
  useEffect(() => { card.current?.focus(); }, [step, reply]);
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') openPresser(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p, openPresser]);
  if (!world || !p) return null;
  const q = currentQuestion(world, p);
  const last = p.said[p.said.length - 1];
  const leave = () => { mutate((w) => closePresser(w, p.id)); openPresser(null); };
  return (
    <div className="halftime">
      <div className="halftime-card talkbox pressbox" role="dialog" aria-modal="true" aria-label={p.title} ref={card} tabIndex={-1}>
        <p className="story-tag">{p.title}. {p.place}</p>
        {reply !== null ? (
          <>
            <p className="muted">{last?.q}</p>
            <blockquote className="your-answer">{last?.a}</blockquote>
            <p className="prose talk-reply" role="status">{reply}</p>
            {q ? <button className="primary" onClick={() => setReply(null)}>Next question</button> : <button className="primary" onClick={leave}>Leave the podium</button>}
          </>
        ) : q ? (
          <>
            <div className="talk-head">
              {q.by && <Face face={q.by.face} size={84} />}
              <div>
                {q.by && <p><strong>{personName(q.by)}</strong>, {world.mediaOutlets[q.by.outletId]?.name}<br /><span className="muted small">{STYLE_WORDS[q.by.style] ?? ''}. {reporterWords(world, q.by.id)}.</span></p>}
                <p className="prose talk-line">{q.text}</p>
              </div>
            </div>
            <ul className="talk-options">
              {q.options.map((o) => <li key={o.i}><button className="talk" onClick={() => mutate((w) => setReply(answerPresser(w, p.id, o.i)))}><span>{o.label}</span></button></li>)}
            </ul>
            <p className="row"><span className="muted small">Question {p.step + 1} of {p.qs.length}</span><button className="link" onClick={() => openPresser(null)}>Come back to this later</button></p>
          </>
        ) : <><p className="prose">Nobody has any questions left.</p><button className="primary" onClick={leave}>Leave the podium</button></>}
      </div>
    </div>
  );
}

/** Press conferences, interviews and calls waiting for you. */
export function PressWaiting() {
  const { world, openPresser, act } = useGame();
  useGame((s) => s.tick);
  const list = world!.press?.pressers ?? [];
  if (!list.length || !world!.career?.user) return null;
  return (
    <ul className="plain meetings">
      {list.map((p) => {
        const by = p.qs[0]?.byId ? world!.media[p.qs[0].byId] : null;
        return (
          <li key={p.id} className="row">
            {by && <Face face={by.face} size={40} />}
            <span><strong>{p.title}</strong><br /><span className="muted small">{p.oppId ? `${world!.schools[p.oppId]?.short}. ` : ''}Until {shortDate(p.until)}</span></span>
            <button className="primary small-btn" onClick={() => openPresser(p.id)}>{p.step ? 'Go back in' : 'Take questions'}</button>
            <button className="ghost" onClick={() => act('press', (w) => ({ ok: true, text: skipPresser(w, p.id) }))}>{p.kind === 'podcast' || p.kind === 'one-on-one' ? 'Turn it down' : p.step ? 'Leave' : 'Send an assistant'}</button>
          </li>
        );
      })}
    </ul>
  );
}
