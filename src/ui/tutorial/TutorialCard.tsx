import { useEffect, useRef, useState } from 'react';
import { baseOf, lessonById, LESSONS, type Look } from '../../tutorial/lessons';
import { usePrefs } from '../prefs';
import { useGame } from '../store';
import { loadLesson } from './load';

/** The coach's voice in the corner during a lesson (14.03). It waits for you to do each thing. */
export function TutorialCard() {
  const { world, route, live, go, setWorld, startLesson } = useGame();
  useGame((s) => s.tick);
  const prefs = usePrefs();
  const w = world!;
  const lesson = lessonById(w.tutorial!)!;
  const [n, setN] = useState(0);
  const [small, setSmall] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [base] = useState(() => baseOf(w));
  const began = useRef(false);

  useEffect(() => {
    if (began.current) return;
    began.current = true;
    if (lesson.live) startLesson(); else go(lesson.start);
  }, [lesson, go, startLesson]);

  const ctl = live?.ctl;
  // Anything you set on the bench counts as a call.
  const orders = ctl ? JSON.stringify({ ...ctl, messages: null, techs: null, ejected: null }) : '';
  const first = useRef<string | null>(null);
  const changed = useRef(0);
  if (ctl && first.current === null) first.current = orders;
  else if (ctl && orders !== first.current) changed.current++;

  const step = lesson.steps[n];
  const look: Look = { w, route, live: live ? { view: live.view, over: !!live.result, calls: changed.current } : null, base };
  const met = !!step?.done?.(look);
  useEffect(() => {
    if (!met) return;
    const t = setTimeout(() => setN((x) => (x === n ? x + 1 : x)), 900);
    return () => clearTimeout(t);
  }, [met, n]);
  const last = n >= lesson.steps.length - 1;
  const finished = n >= lesson.steps.length;
  const complete = () => { if (!prefs.lessons.includes(lesson.id)) prefs.set({ lessons: [...prefs.lessons, lesson.id] }); };
  const following = LESSONS[LESSONS.indexOf(lesson) + 1];

  if (small) return <button className="lesson-pill" onClick={() => setSmall(false)}>Lesson: {lesson.title}, {Math.min(n + 1, lesson.steps.length)} of {lesson.steps.length}</button>;
  return (
    <aside className="lesson" aria-label="Lesson">
      <header>
        <strong>{lesson.title}</strong>
        <button className="link" onClick={() => setSmall(true)}>Hide</button>
      </header>
      {finished ? <p>You finished this one.</p> : <p>{step.text}</p>}
      {met && <p className="ok">Done.</p>}
      {busy ? <p className="muted" role="status">{busy}</p> : (
        <div className="row">
          {n > 0 && !finished && <button className="ghost" onClick={() => setN(n - 1)}>Back</button>}
          {!finished && step.go && <button className="ghost" onClick={() => go(step.go!)}>Show me</button>}
          {!last && !finished && <button className={step.done ? 'ghost' : 'primary small-btn'} onClick={() => setN(n + 1)}>{step.done ? 'Skip this step' : 'Next'}</button>}
          {(last || finished) && <button className="primary small-btn" onClick={() => { complete(); if (following) void loadLesson(following.id, setBusy); else setWorld(null); }}>{following ? `Next lesson: ${following.title}` : 'Finish'}</button>}
          {(last || finished) && following && <button className="ghost" onClick={() => { complete(); setWorld(null); }}>Finish here</button>}
        </div>
      )}
      <footer>
        <span className="muted small">{Math.min(n + 1, lesson.steps.length)} of {lesson.steps.length}. Nothing here is saved.</span>
        <button className="link small" onClick={() => setWorld(null)}>Leave</button>
      </footer>
    </aside>
  );
}
